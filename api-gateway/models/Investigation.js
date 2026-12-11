const mongoose = require('mongoose');

const conversationTurnSchema = new mongoose.Schema({
  id: { type: String, required: true },
  question: { type: String, required: true },
  answer: { type: String, required: true },
  provider: { type: String, required: true },
  model: { type: String, default: '' },
  isFallback: { type: Boolean, default: false },
  fallbackReason: { type: String, default: null },
  evidenceUsed: [{ type: String }],
  relevantLinks: [{
    type: { type: String },
    label: { type: String },
    url: { type: String }
  }],
  timestamp: { type: String, required: true }
}, { _id: false });

const investigationSchema = new mongoose.Schema({
  investigationId: { type: String, required: true, unique: true, index: true },
  anomalyId: { type: String, required: true, index: true },
  service: { type: String, required: true },
  severity: { type: String, required: true },
  status: {
    type: String,
    enum: ['COMPLETED', 'PARTIAL_EVIDENCE', 'FAILED'],
    default: 'COMPLETED'
  },
  provider: { type: String, required: true },
  model: { type: String, default: '' },
  isFallback: { type: Boolean, default: true },
  fallbackReason: { type: String, default: null },
  context: { type: mongoose.Schema.Types.Mixed, default: {} },
  report: { type: mongoose.Schema.Types.Mixed, required: true },
  conversation: { type: [conversationTurnSchema], default: [] },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

investigationSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  next();
});

module.exports = mongoose.models.Investigation || mongoose.model('Investigation', investigationSchema);
