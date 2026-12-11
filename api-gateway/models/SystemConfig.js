const mongoose = require('mongoose');

const systemConfigSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'global_settings' },
  zScoreThreshold: { type: Number, default: 3.0 },
  windowMinutes: { type: Number, default: 5 },
  minSampleSize: { type: Number, default: 5 },
  baselineWindowSize: { type: Number, default: 30 },
  baselineAdaptationRate: { type: Number, default: 0.15 },
  baselineFreezeThreshold: { type: Number, default: 3.0 },
  baselineRecoverySamples: { type: Number, default: 3 },
  multiSignalCriticalThreshold: { type: Number, default: 85.0 },
  multiSignalHighThreshold: { type: Number, default: 70.0 },
  multiSignalMediumThreshold: { type: Number, default: 50.0 },
  mlDetectorEnabled: { type: Boolean, default: false },
  updatedBy: { type: String, default: 'system' },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.SystemConfig || mongoose.model('SystemConfig', systemConfigSchema);
