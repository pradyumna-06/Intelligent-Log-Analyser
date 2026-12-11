const mongoose = require('mongoose');

const alertRuleSchema = new mongoose.Schema({
  name: { type: String, required: true },
  service: { type: String, required: true },
  metric: { type: String, required: true, enum: ['error_rate', 'latency', 'request_volume'] },
  condition: { type: String, default: 'Z_SCORE_GT' },
  threshold: { type: Number, required: true, default: 3.0 },
  severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'HIGH' },
  enabled: { type: Boolean, default: true },
  webhookId: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.AlertRule || mongoose.model('AlertRule', alertRuleSchema);
