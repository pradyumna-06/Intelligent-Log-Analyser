/**
 * Failure Propagation Analysis Engine
 *
 * Correlates:
 * - Static & dynamically discovered microservice dependency DAG (via parentSpanId -> spanId)
 * - Error & slow-request timestamps across services
 * - Shared traceIds and correlationIds
 * - Latency amplification and active anomaly records
 *
 * Ranks likely origin candidates, separates direct/indirect callers from independent
 * anomalies, and explicitly reports uncertainty when trace or log evidence is incomplete.
 */

const { Client } = require('@elastic/elasticsearch');
const config = require('@shared/config');

const STATIC_TOPOLOGY = [
  { source: 'login-service', target: 'order-service', protocol: 'HTTP', defaultTimeoutMs: 5000 },
  { source: 'order-service', target: 'payment-service', protocol: 'HTTP', defaultTimeoutMs: 5000 },
  { source: 'order-service', target: 'inventory-service', protocol: 'HTTP', defaultTimeoutMs: 4000 },
  { source: 'order-service', target: 'shipping-service', protocol: 'HTTP', defaultTimeoutMs: 4000 }
];

const SERVICE_METADATA = {
  'login-service': { port: 4001, type: 'Core Auth & Gateway', tier: 'frontend' },
  'order-service': { port: 4002, type: 'Order Processing Orchestrator', tier: 'domain' },
  'payment-service': { port: 4003, type: 'Financial Gateway', tier: 'dependency' },
  'inventory-service': { port: 4004, type: 'Warehouse & Stock', tier: 'data' },
  'shipping-service': { port: 4005, type: 'Fulfillment & Logistics', tier: 'dependency' }
};

class PropagationAnalyzer {
  constructor() {
    this.esClient = new Client({
      node: config.elasticsearch.node,
      auth: config.elasticsearch.auth,
      requestTimeout: 2500,
      maxRetries: 1
    });
  }

  /**
   * Build service dependency graph combining static architecture + dynamic span telemetry.
   */
  buildDependencyGraph(logs = [], serviceTelemetries = []) {
    const telemetryMap = new Map();
    serviceTelemetries.forEach(s => telemetryMap.set(s.name, s));

    const nodesMap = new Map();
    for (const [name, meta] of Object.entries(SERVICE_METADATA)) {
      const telem = telemetryMap.get(name) || {};
      nodesMap.set(name, {
        id: name,
        name,
        type: meta.type,
        tier: meta.tier,
        port: meta.port,
        status: telem.status || 'HEALTHY',
        errorRate: telem.errorRate ?? 0.0,
        requestsPerSecond: telem.requestsPerSecond ?? 0.0,
        p95LatencyMs: telem.p95LatencyMs ?? 0,
        anomalyCount: 0,
        impactRole: 'HEALTHY'
      });
    }

    // Register any additional dynamically observed services beyond the 5 defaults
    [...logs.map(l => l.service), ...serviceTelemetries.map(s => s.name)]
      .filter(Boolean)
      .forEach(svc => {
        if (!nodesMap.has(svc)) {
          const telem = telemetryMap.get(svc) || {};
          nodesMap.set(svc, {
            id: svc,
            name: svc,
            type: 'External / Dynamic Service',
            tier: 'domain',
            port: telem.port || null,
            status: telem.status || 'HEALTHY',
            errorRate: telem.errorRate ?? 0.0,
            requestsPerSecond: telem.requestsPerSecond ?? 0.0,
            p95LatencyMs: telem.p95LatencyMs ?? 0,
            anomalyCount: 0,
            impactRole: 'HEALTHY'
          });
        }
      });

    const edgeMetrics = new Map();
    STATIC_TOPOLOGY.forEach(t => {
      edgeMetrics.set(`${t.source}->${t.target}`, {
        source: t.source,
        target: t.target,
        protocol: t.protocol,
        callCount: 0,
        errorCount: 0,
        totalDurationMs: 0,
        avgDurationMs: null,
        isImpacted: false
      });
    });

    if (Array.isArray(logs) && logs.length > 0) {
      const traces = new Map();
      logs.forEach(l => {
        if (!l.traceId) return;
        if (!traces.has(l.traceId)) traces.set(l.traceId, []);
        traces.get(l.traceId).push(l);
      });

      for (const [, spanList] of traces.entries()) {
        const spanIdToService = new Map();
        spanList.forEach(s => {
          if (s.spanId && s.service) spanIdToService.set(s.spanId, s.service);
        });

        spanList.forEach(child => {
          if (child.parentSpanId && spanIdToService.has(child.parentSpanId)) {
            const parentService = spanIdToService.get(child.parentSpanId);
            const childService = child.service;

            if (parentService && childService && parentService !== childService) {
              const edgeKey = `${parentService}->${childService}`;
              if (!edgeMetrics.has(edgeKey)) {
                edgeMetrics.set(edgeKey, {
                  source: parentService,
                  target: childService,
                  protocol: 'HTTP',
                  callCount: 0,
                  errorCount: 0,
                  totalDurationMs: 0,
                  avgDurationMs: null,
                  isImpacted: false
                });
              }

              const edge = edgeMetrics.get(edgeKey);
              edge.callCount++;
              edge.totalDurationMs += (typeof child.durationMs === 'number' ? child.durationMs : 0);
              if (child.statusCode >= 400 || child.level === 'ERROR') {
                edge.errorCount++;
              }
            }
          }
        });
      }
    }

    const edges = Array.from(edgeMetrics.values()).map(e => {
      const avg = e.callCount > 0 ? Math.round(e.totalDurationMs / e.callCount) : null;
      const isImpacted = e.errorCount > 0 || (avg !== null && avg > 500);
      return {
        ...e,
        avgDurationMs: avg !== null ? avg : 0,
        hasLiveLatency: avg !== null,
        isImpacted
      };
    });

    return {
      nodes: Array.from(nodesMap.values()),
      edges
    };
  }

  /**
   * Analyze failure propagation & rank likely root-cause candidates from actual evidence.
   */
  analyzePropagation(options = {}) {
    const {
      service: targetService,
      logs = [],
      anomalies = [],
      serviceTelemetries = []
    } = options;

    const baseGraph = this.buildDependencyGraph(logs, serviceTelemetries);
    const nodes = baseGraph.nodes;
    const edges = baseGraph.edges;

    const downstreamMap = new Map();
    const upstreamMap = new Map();
    nodes.forEach(n => {
      downstreamMap.set(n.id, []);
      upstreamMap.set(n.id, []);
    });
    edges.forEach(e => {
      if (downstreamMap.has(e.source)) downstreamMap.get(e.source).push(e.target);
      if (upstreamMap.has(e.target)) upstreamMap.get(e.target).push(e.source);
    });

    // 1. Aggregate evidence per service from logs + anomalies + degraded telemetries
    const serviceIncidents = new Map();
    const ensureIncident = (svc, ts) => {
      if (!serviceIncidents.has(svc)) {
        serviceIncidents.set(svc, {
          service: svc,
          firstSeen: ts || new Date().toISOString(),
          lastSeen: ts || new Date().toISOString(),
          errorCount: 0,
          slowCount: 0,
          maxDurationMs: 0,
          errorTypes: new Set(),
          sampleLogs: [],
          traceIds: new Set(),
          anomalyCount: 0,
          maxZScore: 0
        });
      }
      return serviceIncidents.get(svc);
    };

    logs.forEach(log => {
      const s = log.service;
      if (!s || !downstreamMap.has(s)) return;
      const isError = log.level === 'ERROR' || log.level === 'FATAL' || (log.statusCode && log.statusCode >= 400);
      const isSlow = typeof log.durationMs === 'number' && log.durationMs > 800;

      if (isError || isSlow) {
        const inc = ensureIncident(s, log.timestamp);
        if (log.timestamp && new Date(log.timestamp) < new Date(inc.firstSeen)) inc.firstSeen = log.timestamp;
        if (log.timestamp && new Date(log.timestamp) > new Date(inc.lastSeen)) inc.lastSeen = log.timestamp;
        if (isError) {
          inc.errorCount++;
          if (log.errorType) inc.errorTypes.add(log.errorType);
        }
        if (isSlow) inc.slowCount++;
        if (typeof log.durationMs === 'number' && log.durationMs > inc.maxDurationMs) {
          inc.maxDurationMs = log.durationMs;
        }
        if (log.traceId) inc.traceIds.add(log.traceId);
        if (inc.sampleLogs.length < 3) inc.sampleLogs.push(log);
      }
    });

    anomalies.forEach(anm => {
      const s = anm.service;
      if (!s || !downstreamMap.has(s)) return;
      const inc = ensureIncident(s, anm.detectedAt || anm.timestamp);
      const ts = anm.detectedAt || anm.timestamp;
      if (ts && new Date(ts) < new Date(inc.firstSeen)) inc.firstSeen = ts;
      inc.anomalyCount++;
      inc.maxZScore = Math.max(inc.maxZScore, Math.abs(Number(anm.zScore) || 0));
      if (anm.metric || anm.metricType) inc.errorTypes.add(anm.metric || anm.metricType);
    });

    const unhealthyServices = Array.from(serviceIncidents.values());

    if (unhealthyServices.length === 0) {
      return {
        hasPropagation: false,
        status: 'NOMINAL',
        confidence: 1.0,
        originDeterminationMethod: 'NO_INCIDENT_TELEMETRY',
        summary: 'All microservices are operating nominally. No failure propagation detected.',
        graph: { nodes, edges },
        propagationChain: [],
        rootCause: null,
        affectedServices: { origin: null, direct: [], indirect: [], independent: [] },
        sharedTracesCount: 0,
        sampleSharedTraces: [],
        evidenceStrength: 'HIGH',
        uncertaintyNotes: 'No unhealthy logs or active anomalies were present in the evaluated window.'
      };
    }

    // 2. Score each unhealthy service as a Root-Cause Candidate using:
    //    - Temporal precedence (earlier failure = higher score)
    //    - Dependency leaf position (failing downstream dependency vs upstream orchestrator)
    //    - Error & latency severity
    //    - Shared trace corroboration
    const earliestTime = Math.min(...unhealthyServices.map(u => new Date(u.firstSeen).getTime()));
    const candidates = unhealthyServices.map(u => {
      let score = 0;
      const timeDeltaMs = Math.max(0, new Date(u.firstSeen).getTime() - earliestTime);
      const meta = SERVICE_METADATA[u.service];
      const downstreamChildren = (downstreamMap.get(u.service) || []).filter(c => serviceIncidents.has(c));

      // Temporal score (0..35)
      if (timeDeltaMs <= 2000) score += 35;
      else if (timeDeltaMs <= 15000) score += 22;
      else if (timeDeltaMs <= 45000) score += 10;

      // Topological leaf score: if its downstream children are ALSO failing, it's likely a consequence, not origin
      if (downstreamChildren.length === 0 && (meta?.tier === 'dependency' || meta?.tier === 'data')) {
        score += 30;
      } else if (downstreamChildren.length === 0) {
        score += 20;
      } else {
        score -= downstreamChildren.length * 10; // likely waiting on failing dependency
      }

      // Error / Z-score evidence (0..25)
      if (u.errorCount > 0) score += Math.min(u.errorCount * 3, 15);
      if (u.maxDurationMs > 1000) score += 10;
      if (u.maxZScore >= 3.0) score += 10;
      if (targetService && u.service === targetService) score += 5; // mild tie-breaker only

      return { incident: u, score, timeDeltaMs, downstreamFailingChildren: downstreamChildren };
    }).sort((a, b) => b.score - a.score);

    const topCandidate = candidates[0];
    const suspectedOrigin = topCandidate.incident.service;
    const originIncident = topCandidate.incident;

    // 3. Classify upstream/downstream propagation around suspectedOrigin
    const directImpact = new Set();
    const indirectImpact = new Set();
    const independentAnomalies = new Set();

    const directCallers = upstreamMap.get(suspectedOrigin) || [];
    directCallers.forEach(caller => {
      if (serviceIncidents.has(caller)) directImpact.add(caller);
    });

    directCallers.forEach(caller => {
      (upstreamMap.get(caller) || []).forEach(indirectCaller => {
        if (indirectCaller !== suspectedOrigin && !directImpact.has(indirectCaller) && serviceIncidents.has(indirectCaller)) {
          indirectImpact.add(indirectCaller);
        }
      });
    });

    const directDownstream = downstreamMap.get(suspectedOrigin) || [];
    directDownstream.forEach(child => {
      if (serviceIncidents.has(child) && !directImpact.has(child)) {
        directImpact.add(child);
      }
    });

    unhealthyServices.forEach(item => {
      if (item.service !== suspectedOrigin && !directImpact.has(item.service) && !indirectImpact.has(item.service)) {
        independentAnomalies.add(item.service);
      }
    });

    // 4. Shared Trace Corroboration
    const sharedTraces = [];
    if (originIncident && originIncident.traceIds.size > 0) {
      for (const traceId of originIncident.traceIds) {
        const traceServices = unhealthyServices.filter(s => s.traceIds.has(traceId)).map(s => s.service);
        if (traceServices.length > 1) {
          sharedTraces.push({ traceId, cascadedServices: traceServices });
        }
      }
    }

    // 5. Evidence-based confidence & uncertainty assessment (no fabricated 0.94 when traces are absent!)
    const hasLogEvidence = unhealthyServices.some(u => u.sampleLogs.length > 0);
    const hasSharedTraces = sharedTraces.length > 0;
    const hasMultipleAffected = directImpact.size > 0 || indirectImpact.size > 0;

    let confidence = 0.42;
    if (hasLogEvidence) confidence += 0.20;
    if (hasSharedTraces) confidence += 0.22;
    if (topCandidate.downstreamFailingChildren.length === 0 && topCandidate.timeDeltaMs <= 2000) confidence += 0.10;
    if (!hasMultipleAffected && unhealthyServices.length === 1 && !hasLogEvidence) confidence = 0.45;
    confidence = parseFloat(Math.min(Math.max(confidence, 0.30), 0.96).toFixed(2));

    const originDeterminationMethod = hasSharedTraces
      ? 'TRACE_SPAN_AND_TOPOLOGY_PRECEDENCE'
      : (hasLogEvidence ? 'TEMPORAL_LOG_AND_DEPENDENCY_RANKING' : 'STATISTICAL_ANOMALY_ONLY_UNCERTAIN');

    const alternativeCauses = candidates
      .slice(1)
      .map(c => `${c.incident.service} also recorded failures (${c.incident.errorCount} errors, first seen ${new Date(c.incident.firstSeen).toLocaleTimeString()})`);

    // 6. Build Chronological Propagation Sequence from observed data only
    const propagationChain = [];
    let hop = 1;

    propagationChain.push({
      hop: hop++,
      service: suspectedOrigin,
      role: 'ROOT_CAUSE_ORIGIN',
      status: 'CRITICAL',
      timestamp: originIncident.firstSeen,
      primaryError: Array.from(originIncident.errorTypes)[0] || 'MetricDeviation',
      durationMs: originIncident.maxDurationMs || null,
      description: originIncident.sampleLogs[0]?.message || `Earliest/primary degradation observed in ${suspectedOrigin} (${originIncident.errorCount} error events).`
    });

    directImpact.forEach(svc => {
      const inc = serviceIncidents.get(svc);
      propagationChain.push({
        hop: hop++,
        service: svc,
        role: 'DIRECT_DOWNSTREAM',
        status: 'DEGRADED',
        timestamp: inc.firstSeen,
        primaryError: Array.from(inc.errorTypes)[0] || 'CorrelatedDegradation',
        durationMs: inc.maxDurationMs || null,
        description: inc.sampleLogs[0]?.message || `Directly connected service ${svc} exhibited failures correlated with ${suspectedOrigin}.`
      });
    });

    indirectImpact.forEach(svc => {
      const inc = serviceIncidents.get(svc);
      propagationChain.push({
        hop: hop++,
        service: svc,
        role: 'INDIRECT_CASCADE',
        status: 'DEGRADED',
        timestamp: inc.firstSeen,
        primaryError: Array.from(inc.errorTypes)[0] || 'CascadingError',
        durationMs: inc.maxDurationMs || null,
        description: inc.sampleLogs[0]?.message || `Indirectly connected boundary ${svc} experienced cascading impact.`
      });
    });

    // 7. Update Graph Nodes & Edges
    nodes.forEach(node => {
      const inc = serviceIncidents.get(node.id);
      if (inc) node.anomalyCount = inc.anomalyCount || inc.errorCount;

      if (node.id === suspectedOrigin) {
        node.impactRole = 'ORIGIN';
        node.status = 'CRITICAL';
        node.isRootCause = true;
      } else if (directImpact.has(node.id)) {
        node.impactRole = 'DIRECT_IMPACT';
        node.status = 'DEGRADED';
        node.isRootCause = false;
      } else if (indirectImpact.has(node.id)) {
        node.impactRole = 'INDIRECT_IMPACT';
        node.status = 'DEGRADED';
        node.isRootCause = false;
      } else if (independentAnomalies.has(node.id)) {
        node.impactRole = 'INDEPENDENT';
        node.status = 'DEGRADED';
        node.isRootCause = false;
      } else {
        node.impactRole = 'HEALTHY';
        node.status = 'HEALTHY';
        node.isRootCause = false;
      }
    });

    edges.forEach(edge => {
      const isOriginToDirect = (edge.target === suspectedOrigin && directImpact.has(edge.source)) ||
                               (edge.source === suspectedOrigin && directImpact.has(edge.target));
      const isDirectToIndirect = (directImpact.has(edge.target) && indirectImpact.has(edge.source)) ||
                                 (directImpact.has(edge.source) && indirectImpact.has(edge.target));
      if (isOriginToDirect || isDirectToIndirect) {
        edge.isImpacted = true;
        edge.propagationDirection = `${suspectedOrigin} -> ${edge.source}`;
      }
    });

    const evidenceStrength = confidence >= 0.80 ? 'HIGH' : (confidence >= 0.60 ? 'MEDIUM' : 'LOW_UNCERTAIN');
    const uncertaintyNotes = !hasSharedTraces
      ? 'Shared trace span correlation is sparse or absent; causal ordering is inferred from timestamps and service topology and remains uncertain.'
      : `Causal chain corroborated by ${sharedTraces.length} shared distributed trace(s).`;

    const summary = hasMultipleAffected
      ? `Likely origin [${suspectedOrigin}] (${Array.from(originIncident.errorTypes)[0] || 'Anomaly'}) with correlated impact in ${[...directImpact, ...indirectImpact].join(', ')}.`
      : `Isolated degradation detected on [${suspectedOrigin}]; no confirmed downstream/upstream propagation in current window.`;

    return {
      hasPropagation: hasMultipleAffected,
      status: hasMultipleAffected ? 'ACTIVE_CASCADE' : 'ISOLATED_INCIDENT',
      confidence,
      originDeterminationMethod,
      summary,
      uncertaintyNotes,
      graph: { nodes, edges },
      rootCause: {
        candidateService: suspectedOrigin,
        status: evidenceStrength === 'LOW_UNCERTAIN' ? 'UNCERTAIN' : 'LIKELY',
        confidence,
        errorTypes: Array.from(originIncident.errorTypes),
        maxLatencyMs: originIncident.maxDurationMs || 0,
        determinationMethod: originDeterminationMethod,
        alternativeExplanations: alternativeCauses
      },
      propagationChain,
      affectedServices: {
        origin: suspectedOrigin,
        direct: Array.from(directImpact),
        indirect: Array.from(indirectImpact),
        independent: Array.from(independentAnomalies)
      },
      sharedTracesCount: sharedTraces.length,
      sampleSharedTraces: sharedTraces.slice(0, 5),
      evidenceStrength
    };
  }
}

const propagationAnalyzer = new PropagationAnalyzer();

module.exports = {
  PropagationAnalyzer,
  propagationAnalyzer,
  STATIC_TOPOLOGY,
  SERVICE_METADATA
};
