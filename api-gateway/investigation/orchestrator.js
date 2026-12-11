/**
 * Investigation Orchestrator
 *
 * Responsibilities:
 * - Resolves real anomaly records from memoryStore, Redis, or persisted Investigation records
 *   (NEVER fabricates fake anomalies when missing).
 * - Retrieves time-windowed structured logs, error messages, stack traces, and distributed traces
 *   from Elasticsearch and memoryStore around the incident timestamp.
 * - Aggregates Adaptive Baselines, Multi-Signal scores, heuristic attributions, and
 *   Failure Propagation analysis while explicitly tracking missing evidence.
 * - Persists investigations and multi-turn Q&A conversations in MongoDB with in-memory caching.
 */

const { Client } = require('@elastic/elasticsearch');
const Redis = require('ioredis');
const mongoose = require('mongoose');
const memoryStore = require('../memoryStore');
const Investigation = require('../models/Investigation');
const { computeShapRCA, propagationAnalyzer } = require('../../correlation-engine');
const { baselineManager } = require('../../anomaly-engine/adaptiveBaseline');
const { multiSignalDetector } = require('../../anomaly-engine/multiSignalDetector');
const { createAIProvider } = require('./providers');
const config = require('@shared/config');
const esAvailability = require('../utils/esAvailability');

const esClient = new Client({
  node: config.elasticsearch.node,
  auth: config.elasticsearch.auth,
  requestTimeout: 2500,
  maxRetries: 1
});

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', () => {});

class AnomalyNotFoundError extends Error {
  constructor(message, code = 'ANOMALY_NOT_FOUND') {
    super(message);
    this.name = 'AnomalyNotFoundError';
    this.statusCode = 404;
    this.code = code;
  }
}

class InvestigationOrchestrator {
  constructor(options = {}) {
    this.providerOverride = options.provider || null;
    this.provider = createAIProvider(this.providerOverride);
    // Fast in-memory cache (secondary to MongoDB persistence)
    this.investigations = new Map();
  }

  getActiveProvider() {
    return this.providerOverride ? createAIProvider(this.providerOverride) : createAIProvider();
  }

  async resolveAnomalyRecord(anomalyId, overrideData = {}) {
    if (overrideData.anomaly) {
      return overrideData.anomaly;
    }

    const memAnomalies = memoryStore.getAnomaliesList();
    let redisAnomalies = [];
    try {
      const rawList = await redis.lrange('recent_anomalies', 0, 50);
      redisAnomalies = (rawList || []).map(s => {
        try { return JSON.parse(s); } catch (e) { return null; }
      }).filter(Boolean);
    } catch (e) {}

    if (!anomalyId || anomalyId === 'latest') {
      if (overrideData.service) {
        const bySrv = [...memAnomalies, ...redisAnomalies].find(a => a.service === overrideData.service);
        if (bySrv) return bySrv;
      }
      const latest = memAnomalies[0] || redisAnomalies[0] || null;
      if (!latest) {
        throw new AnomalyNotFoundError(
          'No active or recent anomalies exist to investigate. Generate traffic and trigger an anomaly first.',
          'NO_ANOMALIES_AVAILABLE'
        );
      }
      return latest;
    }

    let anomaly = memoryStore.getAnomalyById(anomalyId);
    if (!anomaly) {
      try {
        const raw = await redis.get(`anomaly:${anomalyId}`);
        if (raw) anomaly = JSON.parse(raw);
      } catch (e) {}
    }
    if (!anomaly) {
      anomaly = redisAnomalies.find(a => a.anomalyId === anomalyId) || null;
    }
    if (!anomaly && mongoose.connection.readyState === 1) {
      const persisted = await Investigation.findOne({ $or: [{ anomalyId }, { investigationId: anomalyId }] }).lean();
      if (persisted?.context?.anomaly) {
        return persisted.context.anomaly;
      }
    }

    if (!anomaly) {
      throw new AnomalyNotFoundError(`Anomaly '${anomalyId}' was not found in active telemetry or history.`);
    }
    return anomaly;
  }

  /**
   * Fetch logs strictly bounded to the anomaly incident time window [detectedAt - window, detectedAt + 2m]
   */
  async fetchWindowedLogsAndTraces(anomaly) {
    const windowMinutes = config.anomaly?.windowMinutes || 5;
    const anchorMs = anomaly.detectedAt ? new Date(anomaly.detectedAt).getTime() : Date.now();
    const startTime = new Date(anchorMs - windowMinutes * 60 * 1000).toISOString();
    const endTime = new Date(anchorMs + 2 * 60 * 1000).toISOString();
    const maxLogs = Math.min(config.ai?.maxLogSamples || 15, 50);

    let esAvailable = false;
    let esLogs = [];

    if (esAvailability.shouldTryEs()) {
      try {
        const esRes = await esClient.search({
          index: config.elasticsearch.index,
          size: maxLogs * 2,
          body: {
            query: {
              bool: {
                must: [{ range: { timestamp: { gte: startTime, lte: endTime } } }],
                should: [
                  { term: { service: anomaly.service } },
                  { term: { level: 'ERROR' } },
                  { range: { statusCode: { gte: 400 } } }
                ],
                minimum_should_match: 1
              }
            },
            sort: [{ timestamp: { order: 'desc' } }]
          }
        });
        esAvailable = true;
        esAvailability.markEsUp();
        esLogs = (esRes.hits?.hits || []).map(h => ({ _id: h._id, ...h._source }));
      } catch (e) {
        esAvailable = false;
        esAvailability.markEsDown();
      }
    }

    // MemoryStore time-windowed query fallback / merge
    const memLogs = memoryStore.searchLogs({
      startTime,
      endTime,
      size: maxLogs * 2
    }).logs || [];

    // Deduplicate by _id or timestamp+service+message, prioritizing incident service & errors
    const mergedMap = new Map();
    [...esLogs, ...memLogs].forEach(l => {
      const key = l._id || `${l.timestamp}:${l.service}:${l.message}`;
      if (!mergedMap.has(key)) mergedMap.set(key, l);
    });

    const allWindowLogs = Array.from(mergedMap.values())
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    // Keep logs relevant to the affected service or error cascades inside the window
    const relevantLogs = allWindowLogs
      .filter(l => l.service === anomaly.service || l.level === 'ERROR' || (l.statusCode && l.statusCode >= 400))
      .slice(0, maxLogs);

    // Reconstruct real trace waterfalls for traceIds seen in window
    const traceIds = Array.from(new Set(relevantLogs.map(l => l.traceId).filter(Boolean))).slice(0, 5);
    const traces = [];
    for (const tid of traceIds) {
      const memTrace = memoryStore.getTraceDetails(tid);
      if (memTrace) {
        traces.push(memTrace);
      } else if (esAvailable) {
        try {
          const tRes = await esClient.search({
            index: config.elasticsearch.index,
            size: 50,
            body: {
              query: { term: { traceId: tid } },
              sort: [{ timestamp: { order: 'asc' } }]
            }
          });
          const spans = (tRes.hits?.hits || []).map(h => h._source);
          if (spans.length > 0) {
            const firstTs = new Date(spans[0].timestamp).getTime();
            let totalDurationMs = 0;
            let slowestSpan = null;
            let maxDur = -1;
            const mapped = spans.map((s, idx) => {
              const dur = s.durationMs || 0;
              if (dur > maxDur) {
                maxDur = dur;
                slowestSpan = { service: s.service, durationMs: dur, spanId: s.spanId };
              }
              const offsetMs = Math.max(0, new Date(s.timestamp).getTime() - firstTs);
              totalDurationMs = Math.max(totalDurationMs, offsetMs + dur);
              return {
                id: s.spanId || `span-${idx}`,
                parentSpanId: s.parentSpanId || null,
                service: s.service,
                operation: s.endpoint || s.service,
                statusCode: s.statusCode || 200,
                status: (s.level === 'ERROR' || s.statusCode >= 400) ? 'ERROR' : 'OK',
                durationMs: dur,
                offsetMs,
                errorType: s.errorType || null
              };
            });
            traces.push({
              traceId: tid,
              correlationId: spans[0].correlationId || null,
              totalDurationMs,
              hasError: mapped.some(m => m.status === 'ERROR'),
              slowestSpan,
              spanCount: mapped.length,
              spans: mapped
            });
          }
        } catch (e) {}
      }
    }

    return {
      startTime,
      endTime,
      esAvailable,
      logs: relevantLogs,
      allWindowLogs,
      traces
    };
  }

  /**
   * Run or retrieve an end-to-end investigation for a real anomaly
   */
  async investigateAnomaly(anomalyId, overrideData = {}) {
    const isMongoConnected = mongoose.connection.readyState === 1;

    // 1. Check persisted or cached investigation first unless forceRefresh is set
    if (!overrideData.forceRefresh && anomalyId && anomalyId !== 'latest') {
      if (this.investigations.has(anomalyId)) {
        const cached = this.investigations.get(anomalyId);
        if (Date.now() - new Date(cached.createdAt).getTime() < 60000) {
          return cached;
        }
      }
      if (isMongoConnected) {
        const existing = await Investigation.findOne({ $or: [{ anomalyId }, { investigationId: anomalyId }] }).lean();
        if (existing) {
          this.investigations.set(existing.anomalyId, existing);
          this.investigations.set(existing.investigationId, existing);
          return existing;
        }
      }
    }

    // 2. Resolve real anomaly (throws 404 AnomalyNotFoundError if absent)
    const anomaly = await this.resolveAnomalyRecord(anomalyId, overrideData);

    // 3. Collect real time-windowed logs & traces
    const windowData = overrideData.logs
      ? {
          startTime: null,
          endTime: null,
          esAvailable: false,
          logs: overrideData.logs,
          allWindowLogs: overrideData.logs,
          traces: []
        }
      : await this.fetchWindowedLogsAndTraces(anomaly);

    // 4. Service telemetries & Redis liveness check
    const serviceTelemetries = memoryStore.getServiceTelemetries();
    let redisAvailable = false;
    try {
      await redis.ping();
      redisAvailable = true;
    } catch (e) {}

    // 5. Adaptive Baseline
    const metricKey = anomaly.metric || (anomaly.metricType ? anomaly.metricType.toLowerCase() : 'error_rate');
    const baseline = baselineManager.getBaseline(anomaly.service, metricKey) || {
      mean: anomaly.baseline ?? anomaly.rollingMean ?? null,
      stdDev: anomaly.standardDeviation ?? anomaly.rollingStdDev ?? null,
      sampleCount: 0,
      status: anomaly.baseline !== undefined ? 'SNAPSHOT' : 'UNAVAILABLE',
      isFrozen: false,
      readiness: 0
    };

    // 6. Multi-Signal Score (validated)
    const srvTelem = serviceTelemetries.find(s => s.name === anomaly.service) || {};
    const multiSignal = multiSignalDetector.detect({
      service: anomaly.service,
      currentErrorRate: parseFloat(anomaly.metricValue ?? anomaly.currentValue ?? srvTelem.errorRate ?? 0),
      baselineErrorRate: baseline.mean ?? 2.1,
      currentLatency: srvTelem.averageLatencyMs ?? (metricKey === 'latency' ? anomaly.currentValue : null),
      p95Latency: srvTelem.p95LatencyMs ?? null,
      baselineLatency: 50,
      zScore: anomaly.zScore ?? 0,
      currentRps: srvTelem.requestsPerSecond ?? null,
      baselineRps: 30,
      healthStatus: srvTelem.status || 'UNKNOWN'
    });

    // 7. SHAP-inspired heuristic attribution (using real observed context when available)
    const errorLogsInWindow = windowData.logs.filter(l => l.level === 'ERROR' || (l.statusCode && l.statusCode >= 400));
    const observedLatencies = windowData.logs.map(l => l.durationMs).filter(n => typeof n === 'number' && n > 0);
    const maxObservedLatency = observedLatencies.length > 0 ? Math.max(...observedLatencies) : srvTelem.p95LatencyMs;
    const shap = computeShapRCA(anomaly, {
      observedFeatures: {
        ...(maxObservedLatency ? { downstream_latency: maxObservedLatency } : {}),
        ...(srvTelem.errorRate !== undefined ? { error_status_5xx_ratio: Math.max(srvTelem.errorRate, Number(anomaly.metricValue ?? anomaly.currentValue ?? 0)) } : {}),
        ...(srvTelem.requestsPerSecond !== undefined ? { request_load_surge: srvTelem.requestsPerSecond } : {})
      },
      useSyntheticDefaults: false
    });

    // 8. Failure Propagation Analysis
    const allAnomalies = memoryStore.getAnomaliesList();
    const relatedAnomalies = allAnomalies.filter(a => {
      if (a.anomalyId === anomaly.anomalyId) return false;
      const dt = Math.abs(new Date(a.detectedAt).getTime() - new Date(anomaly.detectedAt || Date.now()).getTime());
      return dt <= (config.propagation?.windowMs || 300000);
    });

    const propagation = propagationAnalyzer.analyzePropagation({
      service: anomaly.service,
      detectedAt: anomaly.detectedAt,
      logs: windowData.allWindowLogs,
      anomalies: [anomaly, ...relatedAnomalies],
      serviceTelemetries
    });

    // 9. Assess real evidence coverage (never fabricate missing sources)
    const missingSources = [];
    if (windowData.logs.length === 0) missingSources.push('incident_window_logs');
    if (windowData.traces.length === 0) missingSources.push('distributed_traces');
    if (!windowData.esAvailable) missingSources.push('elasticsearch_live_store');
    if (!redisAvailable) missingSources.push('redis_live_metrics');
    if (baseline.status === 'UNAVAILABLE') missingSources.push('adaptive_baseline');
    if (errorLogsInWindow.length === 0) missingSources.push('error_stack_traces');

    let coverageScore = 0.25; // Anomaly record exists
    if (windowData.logs.length > 0) coverageScore += 0.25;
    if (errorLogsInWindow.length > 0) coverageScore += 0.15;
    if (windowData.traces.length > 0) coverageScore += 0.20;
    if (baseline.status !== 'UNAVAILABLE') coverageScore += 0.15;
    coverageScore = parseFloat(Math.min(coverageScore, 1.0).toFixed(2));

    const evidenceCoverage = {
      hasAnomaly: true,
      hasLogs: windowData.logs.length > 0,
      hasErrorLogs: errorLogsInWindow.length > 0,
      hasTraces: windowData.traces.length > 0,
      esAvailable: windowData.esAvailable,
      redisAvailable,
      windowStart: windowData.startTime,
      windowEnd: windowData.endTime,
      missingSources,
      coverageScore,
      rationale: missingSources.length === 0
        ? 'Complete telemetry coverage across logs, traces, adaptive baseline, and propagation graph.'
        : `Partial telemetry coverage (${(coverageScore * 100).toFixed(0)}%). Unavailable/empty sources: ${missingSources.join(', ')}.`
    };

    const context = {
      anomaly,
      baseline,
      multiSignal,
      shap,
      propagation,
      serviceTelemetries,
      relatedAnomalies,
      logs: windowData.logs,
      traces: windowData.traces,
      evidenceCoverage
    };

    // 10. Generate report via active provider (Gemini -> Fallback)
    const provider = this.getActiveProvider();
    const report = await provider.generateReport(context);

    const record = {
      investigationId: `INV-${anomaly.anomalyId || Date.now()}`,
      anomalyId: anomaly.anomalyId,
      service: anomaly.service,
      severity: anomaly.severity,
      status: missingSources.length > 2 ? 'PARTIAL_EVIDENCE' : 'COMPLETED',
      provider: report.provider,
      model: report.model,
      isFallback: report.isFallback,
      fallbackReason: report.fallbackReason || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      report,
      context,
      conversation: []
    };

    this.investigations.set(anomaly.anomalyId, record);
    this.investigations.set(record.investigationId, record);

    // Persist in MongoDB if connected
    if (isMongoConnected) {
      try {
        await Investigation.findOneAndUpdate(
          { investigationId: record.investigationId },
          record,
          { upsert: true, new: true }
        );
      } catch (e) {
        console.warn('[Orchestrator] MongoDB save deferred:', e.message);
      }
    }

    return record;
  }

  /**
   * Handle an interactive follow-up question while persisting conversation turns
   */
  async askFollowUp(anomalyOrInvestigationId, question) {
    let record = this.investigations.get(anomalyOrInvestigationId);

    if (!record && mongoose.connection.readyState === 1) {
      record = await Investigation.findOne({
        $or: [{ investigationId: anomalyOrInvestigationId }, { anomalyId: anomalyOrInvestigationId }]
      }).lean();
      if (record) {
        this.investigations.set(record.anomalyId, record);
        this.investigations.set(record.investigationId, record);
      }
    }

    if (!record) {
      record = await this.investigateAnomaly(anomalyOrInvestigationId);
    }

    const provider = this.getActiveProvider();
    const followUpResult = await provider.askFollowUp(record.context, question, record.conversation || []);

    const turn = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      question,
      answer: followUpResult.answer,
      provider: followUpResult.provider,
      model: followUpResult.model || '',
      isFallback: Boolean(followUpResult.isFallback),
      fallbackReason: followUpResult.fallbackReason || null,
      evidenceUsed: followUpResult.evidenceUsed || [],
      timestamp: followUpResult.timestamp,
      relevantLinks: followUpResult.relevantLinks || []
    };

    const updatedConversation = [...(record.conversation || []), turn].slice(-20);
    record.conversation = updatedConversation;
    record.updatedAt = new Date().toISOString();

    this.investigations.set(record.anomalyId, record);
    this.investigations.set(record.investigationId, record);

    if (mongoose.connection.readyState === 1) {
      try {
        await Investigation.findOneAndUpdate(
          { investigationId: record.investigationId },
          { conversation: updatedConversation, updatedAt: new Date() }
        );
      } catch (e) {}
    }

    return {
      investigationId: record.investigationId,
      anomalyId: record.anomalyId,
      message: turn,
      conversation: updatedConversation
    };
  }

  /**
   * Retrieve a persisted or cached investigation by ID
   */
  async getInvestigationById(id) {
    if (this.investigations.has(id)) {
      return this.investigations.get(id);
    }
    if (mongoose.connection.readyState === 1) {
      const doc = await Investigation.findOne({
        $or: [{ investigationId: id }, { anomalyId: id }]
      }).lean();
      if (doc) {
        this.investigations.set(doc.anomalyId, doc);
        this.investigations.set(doc.investigationId, doc);
        return doc;
      }
    }
    return null;
  }

  /**
   * List recent investigations (MongoDB + cache)
   */
  async getInvestigationHistory() {
    const seen = new Set();
    const list = [];

    if (mongoose.connection.readyState === 1) {
      try {
        const docs = await Investigation.find().sort({ createdAt: -1 }).limit(30).lean();
        docs.forEach(doc => {
          seen.add(doc.investigationId);
          list.push({
            investigationId: doc.investigationId,
            anomalyId: doc.anomalyId,
            service: doc.service,
            severity: doc.severity,
            status: doc.status,
            createdAt: doc.createdAt,
            provider: doc.provider || doc.report?.provider || 'Deterministic Evidence Engine',
            model: doc.model || doc.report?.model || '',
            isFallback: Boolean(doc.isFallback),
            summary: doc.report?.incidentSummary || 'Incident investigation',
            turnsCount: (doc.conversation || []).length
          });
        });
      } catch (e) {}
    }

    for (const record of this.investigations.values()) {
      if (!seen.has(record.investigationId)) {
        seen.add(record.investigationId);
        list.push({
          investigationId: record.investigationId,
          anomalyId: record.anomalyId,
          service: record.service,
          severity: record.severity,
          status: record.status || 'COMPLETED',
          createdAt: record.createdAt,
          provider: record.provider || record.report?.provider || 'Deterministic Evidence Engine',
          model: record.model || record.report?.model || '',
          isFallback: Boolean(record.isFallback),
          summary: record.report?.incidentSummary || 'Incident investigation',
          turnsCount: (record.conversation || []).length
        });
      }
    }

    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  /**
   * Return safe AI Provider status (zero secrets exposed)
   */
  getProviderStatus() {
    const configuredProvider = config.ai?.provider || 'deterministic';
    const hasKey = Boolean(config.ai?.apiKey && config.ai.apiKey.trim().length > 0);
    const isLLM = (configuredProvider === 'gemini' || configuredProvider === 'openai') && hasKey;

    const displayMap = {
      gemini: 'Google Gemini',
      openai: 'OpenAI',
      deterministic: 'Deterministic Evidence Engine (Offline Fallback)'
    };

    return {
      configuredProvider,
      activeProvider: isLLM ? configuredProvider : 'deterministic',
      displayName: isLLM ? displayMap[configuredProvider] : displayMap.deterministic,
      model: isLLM ? config.ai.model : 'rule-graph-v2',
      configuredModel: config.ai.model,
      isConfigured: isLLM,
      isFallback: !isLLM,
      persistedInMongo: mongoose.connection.readyState === 1,
      featuresEnabled: [
        'Time-Windowed Evidence Retrieval (ES + MemoryStore)',
        '13-Section Grounded Incident Reports',
        'SHAP-Inspired Heuristic Feature Attribution',
        'Service Dependency Graph Propagation',
        isLLM ? `Multi-Turn ${displayMap[configuredProvider]} Follow-Up Q&A` : 'Deterministic Rule-Based Follow-Up Q&A'
      ],
      notice: !isLLM
        ? `Running in Deterministic Fallback mode (${configuredProvider === 'deterministic' ? 'AI_PROVIDER=deterministic' : `AI_API_KEY not set for ${configuredProvider}`}). Set AI_PROVIDER=gemini, AI_MODEL=gemini-2.5-flash, and AI_API_KEY in .env to enable live LLM reasoning.`
        : `Live LLM reasoning enabled via ${displayMap[configuredProvider]} (${config.ai.model}).`
    };
  }
}

const investigationOrchestrator = new InvestigationOrchestrator();

module.exports = {
  InvestigationOrchestrator,
  investigationOrchestrator,
  AnomalyNotFoundError
};
