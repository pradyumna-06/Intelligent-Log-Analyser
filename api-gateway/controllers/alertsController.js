const Redis = require('ioredis');
const { v4: uuidv4 } = require('uuid');
const config = require('@shared/config');
const AlertRule = require('../models/AlertRule');
const Webhook = require('../models/Webhook');

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', () => {});

// ==================== ALERTS ====================

async function getAlerts(req, res) {
  try {
    let rawList = [];
    try {
      rawList = await redis.lrange('alerts_list', 0, 50);
    } catch (e) {
      rawList = [];
    }

    const alerts = (rawList || []).map(str => {
      try { return JSON.parse(str); } catch (e) { return null; }
    }).filter(Boolean);

    res.json({
      total: alerts.length,
      alerts
    });
  } catch (err) {
    res.json({ total: 0, alerts: [] });
  }
}

async function getAlertById(req, res) {
  try {
    const { id } = req.params;
    const raw = await redis.get(`alert:${id}`);
    if (!raw) return res.status(404).json({ error: 'Alert not found' });
    res.json(JSON.parse(raw));
  } catch (err) {
    res.status(500).json({ error: 'Failed to get alert', details: err.message });
  }
}

async function resolveAlert(req, res) {
  try {
    const { id } = req.params;
    const raw = await redis.get(`alert:${id}`);
    if (!raw) return res.status(404).json({ error: 'Alert not found' });

    const alert = JSON.parse(raw);
    alert.status = 'RESOLVED';
    alert.resolvedAt = new Date().toISOString();

    await redis.set(`alert:${id}`, JSON.stringify(alert), 'EX', 604800);
    res.json({ success: true, alert });
  } catch (err) {
    res.status(500).json({ error: 'Failed to resolve alert', details: err.message });
  }
}

// ==================== ALERT RULES ====================

const mongoose = require('mongoose');

// Default presets when MongoDB is not connected
const DEFAULT_RULES = [
  { _id: 'rule-default-1', name: 'Payment Gateway Error Spike', service: 'payment-service', metric: 'error_rate', threshold: 3.0, severity: 'CRITICAL', enabled: true },
  { _id: 'rule-default-2', name: 'High Downstream Latency', service: 'payment-service', metric: 'latency', threshold: 3.0, severity: 'HIGH', enabled: true },
  { _id: 'rule-default-3', name: 'Inventory Stockout Spike', service: 'inventory-service', metric: 'error_rate', threshold: 3.0, severity: 'HIGH', enabled: true }
];

async function getAlertRules(req, res) {
  try {
    if (mongoose.connection.readyState === 1) {
      const rules = await AlertRule.find().sort({ createdAt: -1 });
      return res.json({ rules: rules.length > 0 ? rules : DEFAULT_RULES });
    }
    res.json({ rules: DEFAULT_RULES });
  } catch (err) {
    res.json({ rules: DEFAULT_RULES });
  }
}

async function createAlertRule(req, res) {
  try {
    const { name, service, metric, threshold = 3.0, severity = 'HIGH', webhookId } = req.body;
    const rule = new AlertRule({
      name,
      service,
      metric,
      threshold,
      severity,
      webhookId
    });
    await rule.save();
    res.status(201).json({ success: true, rule });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create alert rule', details: err.message });
  }
}

async function updateAlertRule(req, res) {
  try {
    const { id } = req.params;
    const updated = await AlertRule.findByIdAndUpdate(id, req.body, { new: true });
    res.json({ success: true, rule: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update alert rule', details: err.message });
  }
}

async function deleteAlertRule(req, res) {
  try {
    const { id } = req.params;
    await AlertRule.findByIdAndDelete(id);
    res.json({ success: true, message: 'Rule deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete alert rule', details: err.message });
  }
}

// ==================== WEBHOOKS ====================

async function getWebhooks(req, res) {
  try {
    if (mongoose.connection.readyState === 1) {
      const webhooks = await Webhook.find().sort({ createdAt: -1 });
      if (webhooks.length > 0) return res.json({ webhooks });
    }
    // Fallback: fetch from Redis or default test webhook
    let webhooks = [];
    try {
      const raw = await redis.get('configured_webhooks');
      if (raw) {
        webhooks = JSON.parse(raw).map(({ secret, ...rest }) => ({
          ...rest,
          hasSecret: Boolean(secret)
        }));
      }
    } catch (e) {}

    if (webhooks.length === 0) {
      webhooks = [
        {
          _id: 'wh-default-test',
          name: 'Internal Incident Webhook',
          url: `http://localhost:${config.port}/api/webhooks/test-receiver`,
          service: 'ALL',
          enabled: true
        }
      ];
    }
    res.json({ webhooks });
  } catch (err) {
    res.json({ webhooks: [] });
  }
}

async function createWebhook(req, res) {
  try {
    const { name, url, service = 'ALL', secret } = req.body || {};
    if (!name || !url || !/^https?:\/\/.+/i.test(String(url).trim())) {
      return res.status(400).json({ error: 'Valid webhook name and http(s) URL are required' });
    }
    const webhookSecret = (secret && String(secret).trim()) ? String(secret).trim() : config.webhook.secret;
    const webhook = new Webhook({ name: String(name).trim(), url: String(url).trim(), service, secret: webhookSecret });
    await webhook.save();

    // Sync full config to Redis for dispatcher; API response uses Mongoose toJSON (omits secret)
    const all = await Webhook.find();
    await redis.set('configured_webhooks', JSON.stringify(all.map(w => w.toObject())));

    res.status(201).json({ success: true, webhook });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create webhook', details: err.message });
  }
}

async function deleteWebhook(req, res) {
  try {
    const { id } = req.params;
    await Webhook.findByIdAndDelete(id);
    const all = await Webhook.find();
    await redis.set('configured_webhooks', JSON.stringify(all.map(w => w.toObject())));
    res.json({ success: true, message: 'Webhook removed' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete webhook', details: err.message });
  }
}

// In-memory array for test receiver logs
const testReceivedWebhooks = [];

async function handleTestWebhookReceiver(req, res) {
  const delivery = {
    receivedAt: new Date().toISOString(),
    headers: req.headers,
    body: req.body
  };
  testReceivedWebhooks.unshift(delivery);
  if (testReceivedWebhooks.length > 50) testReceivedWebhooks.pop();

  // console.log(`[WebhookReceiver] Received webhook alert: ${req.body?.alert?.title}`);
  res.status(200).json({ received: true });
}

async function getWebhookDeliveries(req, res) {
  try {
    let rawList = [];
    try {
      rawList = await redis.lrange('webhook_deliveries', 0, 50);
    } catch (e) {
      rawList = [];
    }

    const deliveries = (rawList || []).map(s => {
      try { return JSON.parse(s); } catch (e) { return null; }
    }).filter(Boolean);

    res.json({
      total: deliveries.length,
      deliveries,
      testReceivedWebhooks
    });
  } catch (err) {
    res.json({ total: 0, deliveries: [], testReceivedWebhooks: [] });
  }
}

module.exports = {
  getAlerts,
  getAlertById,
  resolveAlert,
  getAlertRules,
  createAlertRule,
  updateAlertRule,
  deleteAlertRule,
  getWebhooks,
  createWebhook,
  deleteWebhook,
  handleTestWebhookReceiver,
  getWebhookDeliveries
};
