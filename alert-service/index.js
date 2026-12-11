const { Kafka, logLevel } = require('kafkajs');
const Redis = require('ioredis');
const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const config = require('@shared/config');
const { dispatchWebhook } = require('./webhookDispatcher');

console.log('====================================================');
console.log('  Starting Enterprise Alert & Webhook Service       ');
console.log('====================================================');

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', (err) => {
  // Graceful connection retry
});

// Setup Kafka Consumer for anomaly events
const kafka = new Kafka({
  clientId: 'alert-service-consumer',
  brokers: config.kafka.brokers,
  logLevel: logLevel.ERROR,
  retry: { initialRetryTime: 300, retries: 5 }
});

const consumer = kafka.consumer({ groupId: 'alert-service-group' });

// In-memory active alerts cache
const activeAlerts = [];

async function handleAnomalyEvent(anomaly) {
  try {
    const alertId = `ALT-${uuidv4().substring(0, 8).toUpperCase()}`;
    const alert = {
      alertId,
      anomalyId: anomaly.anomalyId,
      service: anomaly.service,
      metric: anomaly.metric,
      severity: anomaly.severity || 'HIGH',
      status: 'ACTIVE', // ACTIVE, ACKNOWLEDGED, RESOLVED
      currentValue: anomaly.currentValue,
      baseline: anomaly.baseline,
      zScore: anomaly.zScore,
      detectionMethod: anomaly.detectionMethod || 'ADAPTIVE_ZSCORE',
      compositeScore: anomaly.compositeScore || null,
      primaryTriggers: anomaly.primaryTriggers || null,
      title: anomaly.detectionMethod === 'MULTI_SIGNAL_COMPOSITE'
        ? `[Multi-Signal] ${anomaly.service} Incident: Score ${anomaly.compositeScore}/100 (${anomaly.severity})`
        : `${anomaly.service} Anomaly: ${anomaly.metric} spiked to ${anomaly.currentValue}${anomaly.unit || ''}`,
      description: anomaly.details || `Z-Score of ${anomaly.zScore} detected above threshold.`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      webhookDelivery: null
    };

    console.log(`⚡ [ALERT CREATED] [${alert.severity}] ${alert.title} (ID: ${alert.alertId})`);

    // Store in Redis
    await redis.lpush('alerts_list', JSON.stringify(alert));
    await redis.ltrim('alerts_list', 0, 99);
    await redis.set(`alert:${alert.alertId}`, JSON.stringify(alert), 'EX', 604800); // 7 days

    // Fetch registered webhooks from Redis / Memory
    const registeredWebhooksJson = await redis.get('configured_webhooks');
    let webhooks = [];
    if (registeredWebhooksJson) {
      try { webhooks = JSON.parse(registeredWebhooksJson); } catch (e) {}
    }

    // Default test webhook receiver endpoint on our API Gateway
    if (webhooks.length === 0) {
      webhooks.push({
        id: 'wh-default-test',
        name: 'Internal Webhook Receiver',
        url: `http://localhost:${config.port}/api/webhooks/test-receiver`,
        enabled: true
      });
    }

    // Dispatch to enabled webhooks
    for (const wh of webhooks.filter(w => w.enabled)) {
      const deliveryResult = await dispatchWebhook(wh, {
        eventType: 'anomaly.alert',
        alert,
        anomaly
      });

      alert.webhookDelivery = {
        webhookId: wh.id,
        webhookUrl: wh.url,
        ...deliveryResult
      };

      // Update alert record with webhook delivery status
      await redis.set(`alert:${alert.alertId}`, JSON.stringify(alert), 'EX', 604800);
      await redis.lpush('webhook_deliveries', JSON.stringify({
        alertId: alert.alertId,
        service: alert.service,
        ...alert.webhookDelivery
      }));
      await redis.ltrim('webhook_deliveries', 0, 99);
    }

  } catch (err) {
    console.error('[AlertService] Error handling anomaly:', err.message);
  }
}

async function start() {
  try {
    await consumer.connect();
    await consumer.subscribe({ topic: config.kafka.topics.anomalies, fromBeginning: false });
    console.log(`[AlertService] Subscribed to topic '${config.kafka.topics.anomalies}'`);

    await consumer.run({
      eachMessage: async ({ message }) => {
        try {
          const anomaly = JSON.parse(message.value.toString());
          await handleAnomalyEvent(anomaly);
        } catch (e) {
          console.error('[AlertService] Failed parsing anomaly message:', e.message);
        }
      }
    });
  } catch (err) {
    console.warn(`[AlertService] Kafka consumer initialization deferred (${err.message}). Listening via Redis bridge.`);
    
    // Redis fallback polling for anomaly triggers
    let lastChecked = Date.now();
    setInterval(async () => {
      try {
        const raw = await redis.lrange('recent_anomalies', 0, 0);
        if (raw && raw.length > 0) {
          const anomaly = JSON.parse(raw[0]);
          const detectedTime = new Date(anomaly.detectedAt).getTime();
          if (detectedTime > lastChecked) {
            lastChecked = detectedTime;
            await handleAnomalyEvent(anomaly);
          }
        }
      } catch (e) {}
    }, 2000);
  }
}

start();

process.on('SIGINT', async () => {
  console.log('\n[AlertService] Shutting down...');
  try { await consumer.disconnect(); } catch (e) {}
  redis.disconnect();
  process.exit(0);
});
