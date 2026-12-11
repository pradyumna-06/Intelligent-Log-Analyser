/**
 * Propagation Controller
 * Exposes Service Dependency Graph and Failure Propagation Analysis
 */

const { propagationAnalyzer } = require('../../correlation-engine');
const memoryStore = require('../memoryStore');
const Redis = require('ioredis');
const config = require('@shared/config');

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', () => {});

/**
 * Get Service Dependency Graph
 * GET /api/propagation/graph
 */
async function getPropagationGraph(req, res) {
  try {
    const logs = memoryStore.searchLogs({ size: 100 }).logs;
    const serviceTelemetries = memoryStore.getServiceTelemetries();

    const graph = propagationAnalyzer.buildDependencyGraph(logs, serviceTelemetries);

    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...graph
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to construct dependency graph', details: err.message });
  }
}

/**
 * Get Failure Propagation Analysis for active incidents or time window
 * GET /api/propagation/analysis
 */
async function getPropagationAnalysis(req, res) {
  try {
    const { service, anomalyId } = req.query;
    const logs = memoryStore.searchLogs({ size: 150 }).logs;
    const serviceTelemetries = memoryStore.getServiceTelemetries();
    const anomalies = memoryStore.getAnomaliesList();

    let targetAnomaly = null;
    if (anomalyId) {
      targetAnomaly = memoryStore.getAnomalyById(anomalyId);
    } else if (anomalies.length > 0) {
      targetAnomaly = anomalies[0];
    }

    const analysis = propagationAnalyzer.analyzePropagation({
      service: service || targetAnomaly?.service,
      detectedAt: targetAnomaly?.detectedAt,
      logs,
      anomalies,
      serviceTelemetries
    });

    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      ...analysis
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to execute propagation analysis', details: err.message });
  }
}

/**
 * Analyze Failure Propagation for a specific Anomaly ID
 * GET /api/propagation/analysis/:anomalyId
 */
async function getPropagationByAnomalyId(req, res) {
  try {
    const { anomalyId } = req.params;
    let anomaly = memoryStore.getAnomalyById(anomalyId);

    if (!anomaly) {
      try {
        const raw = await redis.get(`anomaly:${anomalyId}`);
        if (raw) anomaly = JSON.parse(raw);
      } catch (e) {}
    }

    const logs = memoryStore.searchLogs({ size: 150 }).logs;
    const serviceTelemetries = memoryStore.getServiceTelemetries();
    const anomalies = memoryStore.getAnomaliesList();

    const analysis = propagationAnalyzer.analyzePropagation({
      service: anomaly?.service,
      detectedAt: anomaly?.detectedAt,
      logs,
      anomalies: anomaly ? [anomaly, ...anomalies] : anomalies,
      serviceTelemetries
    });

    res.json({
      anomalyId,
      ...analysis
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to analyze propagation for anomaly', details: err.message });
  }
}

module.exports = {
  getPropagationGraph,
  getPropagationAnalysis,
  getPropagationByAnomalyId
};
