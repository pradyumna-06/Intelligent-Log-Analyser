const Redis = require('ioredis');
const config = require('@shared/config');
const memoryStore = require('../memoryStore');
const { correlateAnomalyEvidence, computeShapRCA, propagationAnalyzer } = require('../../correlation-engine');
const { multiSignalDetector } = require('../../anomaly-engine/multiSignalDetector');
const { baselineManager } = require('../../anomaly-engine/adaptiveBaseline');
const { mlDetector } = require('../../anomaly-engine/mlDetector');

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', () => {});

/**
 * Get list of detected anomalies enriched with multi-signal score, baseline status & heuristic attribution
 * GET /api/anomalies
 */
async function getAnomalies(req, res) {
  try {
    let rawAnomalies = [];
    try {
      rawAnomalies = await redis.lrange('recent_anomalies', 0, 50);
    } catch (redisErr) {}

    const redisAnomalies = (rawAnomalies || []).map(str => {
      try { return JSON.parse(str); } catch (e) { return null; }
    }).filter(Boolean);

    const memAnomalies = memoryStore.getAnomaliesList();

    const map = new Map();
    memAnomalies.forEach(a => map.set(a.anomalyId, a));
    redisAnomalies.forEach(a => map.set(a.anomalyId, a));

    const telemetries = memoryStore.getServiceTelemetries();

    const all = Array.from(map.values())
      .sort((a, b) => new Date(b.detectedAt) - new Date(a.detectedAt))
      .map(anom => {
        const srvTelem = telemetries.find(s => s.name === anom.service) || {};
        const shap = computeShapRCA(anom, {
          observedFeatures: {
            ...(srvTelem.p95LatencyMs ? { downstream_latency: srvTelem.p95LatencyMs } : {}),
            ...(srvTelem.errorRate !== undefined ? { error_status_5xx_ratio: Math.max(srvTelem.errorRate, Number(anom.metricValue ?? anom.currentValue ?? 0)) } : {}),
            ...(srvTelem.requestsPerSecond !== undefined ? { request_load_surge: srvTelem.requestsPerSecond } : {})
          },
          useSyntheticDefaults: false
        });

        const metricKey = anom.metric || (anom.metricType ? anom.metricType.toLowerCase() : 'error_rate');
        const bl = baselineManager.getBaseline(anom.service, metricKey);

        const multi = multiSignalDetector.detect({
          service: anom.service,
          currentErrorRate: parseFloat(anom.metricValue ?? anom.currentValue ?? srvTelem.errorRate ?? 0),
          baselineErrorRate: bl?.mean ?? anom.baseline ?? 2.1,
          currentLatency: srvTelem.averageLatencyMs || (metricKey === 'latency' ? anom.currentValue : null),
          p95Latency: srvTelem.p95LatencyMs || null,
          baselineLatency: 50,
          zScore: anom.zScore ?? 0,
          currentRps: srvTelem.requestsPerSecond ?? null,
          baselineRps: 30,
          healthStatus: srvTelem.status || 'UNKNOWN'
        });

        return {
          ...anom,
          detectionSource: anom.detectionSource || (anom.isSimulated ? 'SIMULATION_DIRECT' : 'STATISTICAL_ENGINE'),
          multiSignal: {
            compositeScore: multi.compositeScore,
            severity: multi.severity,
            detectionMethod: multi.detectionMethod,
            primaryTriggers: multi.primaryTriggers,
            signals: multi.signals,
            evidenceCoverageRatio: multi.evidenceCoverageRatio
          },
          baselineInfo: bl ? {
            readiness: bl.readiness,
            status: bl.status,
            isFrozen: bl.isFrozen,
            sampleCount: bl.sampleCount
          } : { readiness: 0, status: 'SNAPSHOT', isFrozen: false, sampleCount: 0 },
          shapTopDriver: shap.dominantRootCause ? {
            feature: shap.dominantRootCause.featureName,
            contribution: `${shap.dominantRootCause.percentageContribution}%`,
            shapleyValue: shap.dominantRootCause.shapleyValue,
            impact: shap.dominantRootCause.impact,
            attributionMethod: shap.attributionMethod
          } : null,
          solutionTitle: shap.solution?.title || 'Advisory Remediation Available'
        };
      });

    res.json({
      total: all.length,
      anomalies: all
    });
  } catch (err) {
    res.json({ total: 0, anomalies: memoryStore.getAnomaliesList() });
  }
}

/**
 * Get anomaly details with full time-windowed correlation evidence & heuristic attribution
 * GET /api/anomalies/:id
 */
async function getAnomalyById(req, res) {
  try {
    const { id } = req.params;
    let anomaly = memoryStore.getAnomalyById(id);

    if (!anomaly) {
      try {
        const raw = await redis.get(`anomaly:${id}`);
        if (raw) anomaly = JSON.parse(raw);
      } catch (e) {}
    }

    if (!anomaly) {
      try {
        const list = await redis.lrange('recent_anomalies', 0, 99);
        for (const item of list) {
          try {
            const parsed = JSON.parse(item);
            if (parsed.anomalyId === id) {
              anomaly = parsed;
              break;
            }
          } catch (e) {}
        }
      } catch (e) {}
    }

    if (!anomaly) {
      return res.status(404).json({ error: 'Anomaly not found', anomalyId: id });
    }

    const telemetries = memoryStore.getServiceTelemetries();
    const srvTelem = telemetries.find(s => s.name === anomaly.service) || {};

    const shapAnalysis = computeShapRCA(anomaly, {
      observedFeatures: {
        ...(srvTelem.p95LatencyMs ? { downstream_latency: srvTelem.p95LatencyMs } : {}),
        ...(srvTelem.errorRate !== undefined ? { error_status_5xx_ratio: Math.max(srvTelem.errorRate, Number(anomaly.metricValue ?? anomaly.currentValue ?? 0)) } : {}),
        ...(srvTelem.requestsPerSecond !== undefined ? { request_load_surge: srvTelem.requestsPerSecond } : {})
      },
      useSyntheticDefaults: false
    });

    let evidence = null;
    try {
      evidence = await correlateAnomalyEvidence(anomaly.service, anomaly.detectedAt, config.anomaly?.windowMinutes || 5);
    } catch (e) {}

    if (!evidence || (!evidence.sampleLogs?.length && !evidence.relatedTraces?.length)) {
      const anchor = anomaly.detectedAt ? new Date(anomaly.detectedAt).getTime() : Date.now();
      const startTime = new Date(anchor - (config.anomaly?.windowMinutes || 5) * 60000).toISOString();
      const endTime = new Date(anchor + 120000).toISOString();
      const memWindowLogs = memoryStore.searchLogs({ startTime, endTime, size: 30 }).logs
        .filter(l => l.service === anomaly.service || l.level === 'ERROR' || (l.statusCode && l.statusCode >= 400));

      const uniqueTraceIds = Array.from(new Set(memWindowLogs.map(l => l.traceId).filter(Boolean))).slice(0, 6);
      const relatedTraces = uniqueTraceIds.map(tid => memoryStore.getTraceDetails(tid)).filter(Boolean);

      evidence = {
        hypothesis: `Telemetry deviation observed on ${anomaly.service} (${anomaly.metric || anomaly.metricType} = ${anomaly.metricValue ?? anomaly.currentValue}).`,
        supportingEvidence: [
          `Baseline mean is ${anomaly.rollingMean ?? anomaly.baseline ?? 'N/A'} with Z-Score ${anomaly.zScore}σ.`,
          `${memWindowLogs.length} matching log records found in the incident window.`
        ],
        verificationSteps: shapAnalysis.solution?.recommendedActions?.map(a => a.description) || [
          `Inspect ${anomaly.service} logs in Log Explorer around ${anomaly.detectedAt}.`
        ],
        relatedTraces,
        sampleLogs: memWindowLogs.slice(0, 10)
      };
    }

    const metricKey = anomaly.metric || (anomaly.metricType ? anomaly.metricType.toLowerCase() : 'error_rate');
    const bl = baselineManager.getBaseline(anomaly.service, metricKey);

    const multiSignal = multiSignalDetector.detect({
      service: anomaly.service,
      currentErrorRate: parseFloat(anomaly.metricValue ?? anomaly.currentValue ?? srvTelem.errorRate ?? 0),
      baselineErrorRate: bl?.mean ?? anomaly.baseline ?? 2.1,
      currentLatency: srvTelem.averageLatencyMs || (metricKey === 'latency' ? anomaly.currentValue : null),
      p95Latency: srvTelem.p95LatencyMs || null,
      baselineLatency: 50,
      zScore: anomaly.zScore ?? 0,
      currentRps: srvTelem.requestsPerSecond ?? null,
      baselineRps: 30,
      healthStatus: srvTelem.status || 'UNKNOWN'
    });

    const anchorMs = anomaly.detectedAt ? new Date(anomaly.detectedAt).getTime() : Date.now();
    const windowLogs = memoryStore.searchLogs({
      startTime: new Date(anchorMs - 300000).toISOString(),
      endTime: new Date(anchorMs + 120000).toISOString(),
      size: 100
    }).logs;

    const propagation = propagationAnalyzer.analyzePropagation({
      service: anomaly.service,
      detectedAt: anomaly.detectedAt,
      logs: windowLogs,
      anomalies: memoryStore.getAnomaliesList(),
      serviceTelemetries: telemetries
    });

    res.json({
      ...anomaly,
      multiSignal,
      propagation,
      baselineInfo: bl || {
        mean: anomaly.baseline ?? anomaly.rollingMean ?? null,
        stdDev: anomaly.standardDeviation ?? anomaly.rollingStdDev ?? null,
        status: 'SNAPSHOT',
        readiness: 0,
        isFrozen: false
      },
      investigation: evidence,
      shap: shapAnalysis,
      solution: shapAnalysis.solution
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to correlate anomaly evidence', details: err.message });
  }
}

/**
 * Dedicated heuristic attribution endpoint (returns 404 when missing, never fabricates)
 * GET /api/anomalies/:id/shap
 */
async function getAnomalyShapAnalysis(req, res) {
  try {
    const { id } = req.params;
    let anomaly = memoryStore.getAnomalyById(id);

    if (!anomaly) {
      try {
        const raw = await redis.get(`anomaly:${id}`);
        if (raw) anomaly = JSON.parse(raw);
      } catch (e) {}
    }

    if (!anomaly) {
      return res.status(404).json({ error: 'Anomaly not found', anomalyId: id });
    }

    const shapResult = computeShapRCA(anomaly, { useSyntheticDefaults: false });
    res.json({
      anomalyId: id,
      service: anomaly.service,
      zScore: anomaly.zScore,
      severity: anomaly.severity,
      ...shapResult
    });
  } catch (err) {
    res.status(500).json({ error: 'Attribution calculation failed', details: err.message });
  }
}

/**
 * Multi-Signal Telemetry Evaluation (+ Optional Isolation Forest comparison)
 * GET /api/anomalies/multi-signal
 */
async function getMultiSignalAnomalies(req, res) {
  try {
    const telemetries = memoryStore.getServiceTelemetries();
    const results = [];

    for (const srv of telemetries) {
      const bl = baselineManager.getBaseline(srv.name, 'error_rate');
      const z = bl && srv.totalRequests > 0 ? (srv.errorRate - bl.mean) / Math.max(bl.stdDev, 0.0001) : null;
      const telemInput = {
        service: srv.name,
        currentErrorRate: srv.totalRequests > 0 ? srv.errorRate : null,
        baselineErrorRate: bl?.mean ?? 2.1,
        currentLatency: srv.averageLatencyMs > 0 ? srv.averageLatencyMs : null,
        p95Latency: srv.p95LatencyMs > 0 ? srv.p95LatencyMs : null,
        baselineLatency: 50,
        zScore: z,
        currentRps: srv.totalRequests > 0 ? srv.requestsPerSecond : null,
        baselineRps: 30,
        healthStatus: srv.totalRequests > 0 ? srv.status : 'UNKNOWN'
      };

      const multi = multiSignalDetector.detect(telemInput);
      let mlComparison = null;
      if (mlDetector.isEnabled() && srv.totalRequests > 0) {
        mlDetector.recordObservation(srv.name, telemInput, multi.isAnomaly);
        mlComparison = await mlDetector.evaluate(srv.name, telemInput);
      }

      results.push({ ...multi, mlComparison });
    }

    res.json({
      total: results.length,
      anomalousCount: results.filter(r => r.isAnomaly).length,
      mlDetectorEnabled: mlDetector.isEnabled(),
      evaluations: results
    });
  } catch (err) {
    res.status(500).json({ error: 'Multi-signal evaluation failed', details: err.message });
  }
}

/**
 * Execute remediation action for an anomaly
 * POST /api/anomalies/:id/remediate
 */
async function remediateAnomaly(req, res) {
  try {
    const { id } = req.params;
    const { actionKey, actionTitle } = req.body || {};

    let anomaly = memoryStore.getAnomalyById(id);
    if (anomaly) {
      anomaly.status = 'MITIGATED';
      anomaly.mitigatedAt = new Date().toISOString();
      anomaly.remediationApplied = actionTitle || actionKey || 'Manual/Advisory Mitigation Executed';
    }

    const { handleResetAllFaults } = require('./simulationController');
    try {
      await handleResetAllFaults(req, { json: () => {} });
    } catch (e) {}

    res.json({
      success: true,
      anomalyId: id,
      status: 'MITIGATED',
      actionApplied: actionTitle || actionKey || 'Manual/Advisory Mitigation Executed',
      timestamp: new Date().toISOString(),
      message: `Mitigation applied: ${actionTitle || actionKey || 'Service reset'}. Fault injections cleared.`
    });
  } catch (err) {
    res.status(500).json({ error: 'Remediation execution failed', details: err.message });
  }
}

module.exports = {
  getAnomalies,
  getAnomalyById,
  getAnomalyShapAnalysis,
  getMultiSignalAnomalies,
  remediateAnomaly
};
