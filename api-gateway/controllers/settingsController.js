/**
 * Settings Controller
 * Persists statistical detection, adaptive baseline, multi-signal, and ML configuration
 * to MongoDB SystemConfig + Redis system_config + runtime @shared/config.
 */

const mongoose = require('mongoose');
const Redis = require('ioredis');
const config = require('@shared/config');
const SystemConfig = require('../models/SystemConfig');

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', () => {});

function applyRuntimeSettings(doc) {
  if (!doc) return;
  if (doc.zScoreThreshold !== undefined) config.anomaly.zScoreThreshold = Number(doc.zScoreThreshold);
  if (doc.windowMinutes !== undefined) config.anomaly.windowMinutes = Number(doc.windowMinutes);
  if (doc.minSampleSize !== undefined) config.anomaly.minSampleSize = Number(doc.minSampleSize);
  if (doc.baselineWindowSize !== undefined) config.baseline.windowSize = Number(doc.baselineWindowSize);
  if (doc.baselineAdaptationRate !== undefined) config.baseline.adaptationRate = Number(doc.baselineAdaptationRate);
  if (doc.baselineFreezeThreshold !== undefined) config.baseline.freezeThreshold = Number(doc.baselineFreezeThreshold);
  if (doc.baselineRecoverySamples !== undefined) config.baseline.recoverySamples = Number(doc.baselineRecoverySamples);
  if (doc.multiSignalCriticalThreshold !== undefined) config.multiSignal.thresholds.critical = Number(doc.multiSignalCriticalThreshold);
  if (doc.multiSignalHighThreshold !== undefined) config.multiSignal.thresholds.high = Number(doc.multiSignalHighThreshold);
  if (doc.multiSignalMediumThreshold !== undefined) config.multiSignal.thresholds.medium = Number(doc.multiSignalMediumThreshold);
  if (doc.mlDetectorEnabled !== undefined) config.ml.enabled = Boolean(doc.mlDetectorEnabled);
}

async function loadPersistedSettingsOnStartup() {
  try {
    if (mongoose.connection.readyState === 1) {
      const doc = await SystemConfig.findOne({ key: 'global_settings' }).lean();
      if (doc) {
        applyRuntimeSettings(doc);
        redis.set('system_config', JSON.stringify(doc)).catch(() => {});
        return doc;
      }
    }
    const raw = await redis.get('system_config');
    if (raw) {
      const parsed = JSON.parse(raw);
      applyRuntimeSettings(parsed);
      return parsed;
    }
  } catch (e) {}
  return null;
}

/**
 * GET /api/settings
 */
async function getSettings(req, res) {
  try {
    await loadPersistedSettingsOnStartup();
    res.json({
      success: true,
      persistedInMongo: mongoose.connection.readyState === 1,
      settings: {
        zScoreThreshold: config.anomaly.zScoreThreshold,
        windowMinutes: config.anomaly.windowMinutes,
        minSampleSize: config.anomaly.minSampleSize,
        baselineWindowSize: config.baseline.windowSize,
        baselineAdaptationRate: config.baseline.adaptationRate,
        baselineFreezeThreshold: config.baseline.freezeThreshold,
        baselineRecoverySamples: config.baseline.recoverySamples,
        multiSignalCriticalThreshold: config.multiSignal.thresholds.critical,
        multiSignalHighThreshold: config.multiSignal.thresholds.high,
        multiSignalMediumThreshold: config.multiSignal.thresholds.medium,
        mlDetectorEnabled: config.ml.enabled
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve settings', details: err.message });
  }
}

/**
 * PUT /api/settings
 */
async function updateSettings(req, res) {
  try {
    const body = req.body || {};
    const updates = {};

    const validateNumber = (key, min, max) => {
      if (body[key] === undefined) return;
      const num = Number(body[key]);
      if (!Number.isFinite(num) || num < min || num > max) {
        throw new Error(`Invalid ${key}: must be a number between ${min} and ${max}`);
      }
      updates[key] = num;
    };

    validateNumber('zScoreThreshold', 1.0, 15.0);
    validateNumber('windowMinutes', 1, 120);
    validateNumber('minSampleSize', 2, 100);
    validateNumber('baselineWindowSize', 5, 500);
    validateNumber('baselineAdaptationRate', 0.01, 0.95);
    validateNumber('baselineFreezeThreshold', 1.5, 15.0);
    validateNumber('baselineRecoverySamples', 1, 50);
    validateNumber('multiSignalCriticalThreshold', 50, 100);
    validateNumber('multiSignalHighThreshold', 30, 95);
    validateNumber('multiSignalMediumThreshold', 15, 85);

    if (body.mlDetectorEnabled !== undefined) {
      updates.mlDetectorEnabled = Boolean(body.mlDetectorEnabled);
    }

    updates.updatedBy = req.user?.username || 'operator';
    updates.updatedAt = new Date();

    applyRuntimeSettings(updates);

    let persistedInMongo = false;
    if (mongoose.connection.readyState === 1) {
      await SystemConfig.findOneAndUpdate(
        { key: 'global_settings' },
        { $set: updates },
        { upsert: true, new: true }
      );
      persistedInMongo = true;
    }

    const fullSnapshot = {
      zScoreThreshold: config.anomaly.zScoreThreshold,
      windowMinutes: config.anomaly.windowMinutes,
      minSampleSize: config.anomaly.minSampleSize,
      baselineWindowSize: config.baseline.windowSize,
      baselineAdaptationRate: config.baseline.adaptationRate,
      baselineFreezeThreshold: config.baseline.freezeThreshold,
      baselineRecoverySamples: config.baseline.recoverySamples,
      multiSignalCriticalThreshold: config.multiSignal.thresholds.critical,
      multiSignalHighThreshold: config.multiSignal.thresholds.high,
      multiSignalMediumThreshold: config.multiSignal.thresholds.medium,
      mlDetectorEnabled: config.ml.enabled
    };

    redis.set('system_config', JSON.stringify(fullSnapshot)).catch(() => {});

    res.json({
      success: true,
      persistedInMongo,
      message: persistedInMongo
        ? 'Configuration validated and persisted to MongoDB & live detection pipeline.'
        : 'Configuration validated and applied to live runtime & Redis.',
      settings: fullSnapshot
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Invalid settings payload' });
  }
}

module.exports = {
  getSettings,
  updateSettings,
  loadPersistedSettingsOnStartup
};
