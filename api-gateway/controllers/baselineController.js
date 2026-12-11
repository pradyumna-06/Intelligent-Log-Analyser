/**
 * Baseline Controller
 * Exposes Adaptive Baseline statistics, readiness, and anti-contamination status
 */

const { baselineManager } = require('../../anomaly-engine/adaptiveBaseline');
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
 * Get all adaptive baselines
 * GET /api/baselines
 */
async function getAllBaselines(req, res) {
  try {
    const { service } = req.query;
    
    // Attempt refreshing from Redis if available
    try {
      await baselineManager.loadFromRedis(redis);
    } catch (e) {}

    const baselines = baselineManager.getAllBaselines(service);
    
    // Calculate aggregate readiness and health
    const totalBaselines = baselines.length;
    const readyCount = baselines.filter(b => b.status === 'READY').length;
    const frozenCount = baselines.filter(b => b.isFrozen).length;
    const avgReadiness = totalBaselines > 0 
      ? baselines.reduce((acc, b) => acc + (b.readiness || 0), 0) / totalBaselines 
      : 1.0;

    res.json({
      total: totalBaselines,
      readyCount,
      frozenCount,
      overallReadiness: parseFloat(avgReadiness.toFixed(2)),
      adaptationPolicy: {
        windowSize: config.baseline?.windowSize || 30,
        minSamples: config.baseline?.minSamples || 5,
        adaptationRate: config.baseline?.adaptationRate || 0.15,
        freezeThreshold: config.baseline?.freezeThreshold || 3.0,
        antiContaminationActive: true
      },
      baselines
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve baselines', details: err.message });
  }
}

/**
 * Get baselines for a specific service
 * GET /api/baselines/:service
 */
async function getBaselinesByService(req, res) {
  try {
    const { service } = req.params;
    const baselines = baselineManager.getAllBaselines(service);

    if (!baselines || baselines.length === 0) {
      return res.status(404).json({ error: `No baselines found for service '${service}'` });
    }

    res.json({
      service,
      total: baselines.length,
      baselines
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve service baselines', details: err.message });
  }
}

/**
 * Get single metric baseline for a service
 * GET /api/baselines/:service/:metric
 */
async function getSingleMetricBaseline(req, res) {
  try {
    const { service, metric } = req.params;
    const baseline = baselineManager.getBaseline(service, metric);

    if (!baseline) {
      return res.status(404).json({ error: `Baseline not found for ${service}:${metric}` });
    }

    res.json(baseline);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve metric baseline', details: err.message });
  }
}

module.exports = {
  getAllBaselines,
  getBaselinesByService,
  getSingleMetricBaseline
};
