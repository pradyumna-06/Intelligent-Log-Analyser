const mongoose = require('mongoose');

const webhookSchema = new mongoose.Schema({
  name: { type: String, required: true },
  url: { type: String, required: true },
  service: { type: String, default: 'ALL' },
  secret: { type: String, required: true },
  enabled: { type: Boolean, default: true },
  retryConfig: {
    maxRetries: { type: Number, default: 5 },
    initialBackoffMs: { type: Number, default: 1000 }
  },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

// Protect secret when converted to JSON
webhookSchema.set('toJSON', {
  transform: (doc, ret) => {
    ret.secret = '••••••••••••••••';
    return ret;
  }
});

module.exports = mongoose.models.Webhook || mongoose.model('Webhook', webhookSchema);
