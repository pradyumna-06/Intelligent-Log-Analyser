const { Kafka, logLevel } = require('kafkajs');
const Redis = require('ioredis');
const { v4: uuidv4 } = require('uuid');
const config = require('@shared/config');
const { calculateZScore } = require('./zscore');
const { baselineManager } = require('./adaptiveBaseline');
const { multiSignalDetector } = require('./multiSignalDetector');
const { mlDetector } = require('./mlDetector');

console.log('====================================================');
console.log('  Starting Statistical & Multi-Signal Anomaly Engine');
console.log('====================================================');

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', (err) => {
  // Graceful connection retry
});

// Setup Kafka Producer to publish anomaly events
const kafka = new Kafka({
  clientId: 'anomaly-detection-engine',
  brokers: config.kafka.brokers,
  logLevel: logLevel.ERROR,
  retry: { initialRetryTime: 300, retries: 5 }
});

const producer = kafka.producer({ allowAutoTopicCreation: true });
let isProducerConnected = false;

producer.connect()
  .then(() => {
    isProducerConnected = true;
    console.log('[AnomalyEngine] Kafka producer connected to topics:', config.kafka.topics.anomalies);
  })
  .catch(err => {
    console.warn('[AnomalyEngine] Kafka producer pending:', err.message);
  });

// In-memory sliding metric histories per service
// Map: service -> { errorRateHistory: [], latencyHistory: [], rpsHistory: [] }
const metricHistories = new Map();

function getOrCreateHistory(service) {
  if (!metricHistories.has(service)) {
    // Seed initial realistic baseline history so Z-Score has reference
    metricHistories.set(service, {
      errorRateHistory: [1.8, 2.1, 2.4, 2.0, 2.3, 1.9, 2.2, 2.5],
      latencyHistory: [45, 52, 48, 50, 47, 53, 49, 51],
      rpsHistory: [30, 35, 32, 28, 33, 31, 34, 30]
    });
  }
  return metricHistories.get(service);
}

/**
 * Periodically evaluate Z-Score across all registered services
 */
async function evaluateAnomalies() {
  try {
    // Sync dynamic thresholds from Redis if updated via API Gateway Settings
    try {
      const cfgRaw = await redis.get('system_config');
      if (cfgRaw) {
        const dyn = JSON.parse(cfgRaw);
        if (dyn.zScoreThreshold) config.anomaly.zScoreThreshold = Number(dyn.zScoreThreshold);
        if (dyn.windowMinutes) config.anomaly.windowMinutes = Number(dyn.windowMinutes);
        if (dyn.multiSignalMediumThreshold) config.multiSignal.thresholds.medium = Number(dyn.multiSignalMediumThreshold);
        if (dyn.mlDetectorEnabled !== undefined) config.ml.enabled = Boolean(dyn.mlDetectorEnabled);
      }
    } catch (e) {}

    const services = await redis.smembers('registered_services');
    const knownServices = services.length > 0 ? services : [
      'login-service', 'order-service', 'payment-service', 'inventory-service', 'shipping-service'
    ];

    const currentMinuteBucket = Math.floor(Date.now() / 60000);
    const threshold = config.anomaly.zScoreThreshold || 3.0;

    for (const service of knownServices) {
      getOrCreateHistory(service);

      // Fetch current minute metrics from Redis
      const metricKey = `metrics:${service}:${currentMinuteBucket}`;
      const [totalRequestsStr, errorCountStr] = await redis.hmget(metricKey, 'totalRequests', 'errorCount');
      const totalRequests = parseInt(totalRequestsStr || '0', 10);
      const errorCount = parseInt(errorCountStr || '0', 10);

      // Skip services with zero observed traffic in the current window so idle periods don't skew baselines
      if (totalRequests === 0) {
        continue;
      }

      // Fetch current latency samples
      const latencySamples = await redis.lrange(`latencies:${service}:${currentMinuteBucket}`, 0, -1);
      const numericLatencies = latencySamples.map(Number).filter(n => !isNaN(n) && n > 0);

      const currentErrorRate = (errorCount / totalRequests) * 100;
      const currentAvgLatency = numericLatencies.length > 0
        ? numericLatencies.reduce((a, b) => a + b, 0) / numericLatencies.length
        : null;
      const p95Latency = numericLatencies.length > 0
        ? [...numericLatencies].sort((a, b) => a - b)[Math.floor(numericLatencies.length * 0.95)] || currentAvgLatency
        : null;
      const currentRps = parseFloat((totalRequests / 60).toFixed(1));

      // Update Adaptive Baselines with real observations only
      const errBaselineObs = baselineManager.observe(service, 'error_rate', currentErrorRate);
      const latBaselineObs = currentAvgLatency !== null
        ? baselineManager.observe(service, 'latency_avg', currentAvgLatency)
        : { expectedBaseline: null, standardDeviation: null, zScore: 0, severity: 'NORMAL', isAnomaly: false };

      const telemPayload = {
        service,
        currentErrorRate,
        baselineErrorRate: errBaselineObs.expectedBaseline,
        currentLatency: currentAvgLatency,
        p95Latency,
        baselineLatency: latBaselineObs.expectedBaseline ?? 50,
        zScore: errBaselineObs.zScore,
        currentRps,
        baselineRps: 30,
        healthStatus: (currentErrorRate > 10.0 || (currentAvgLatency || 0) > 1500)
          ? 'CRITICAL'
          : ((currentErrorRate > 4.0 || (currentAvgLatency || 0) > 400) ? 'DEGRADED' : 'HEALTHY')
      };

      // Run Multi-Signal Detection
      const multiResult = multiSignalDetector.detect(telemPayload);

      // Record real observation for optional ML Isolation Forest & compare side-by-side
      mlDetector.recordObservation(service, telemPayload, multiResult.isAnomaly);
      const mlComparison = mlDetector.isEnabled()
        ? await mlDetector.evaluate(service, telemPayload)
        : null;

      // 1. Trigger Multi-Signal Incident if detected
      if (multiResult.isAnomaly) {
        await triggerAnomaly({
          service,
          metric: 'multi_signal_composite',
          currentValue: multiResult.compositeScore,
          baseline: 20.0,
          standardDeviation: 5.0,
          zScore: errBaselineObs.zScore,
          severity: multiResult.severity,
          unit: '/100',
          detectionMethod: 'MULTI_SIGNAL_COMPOSITE',
          compositeScore: multiResult.compositeScore,
          primaryTriggers: multiResult.primaryTriggers,
          signals: multiResult.signals,
          mlComparison,
          details: multiResult.summaryRationale
        });
      } else if (totalRequests >= 3 || currentErrorRate > 5.0) {
        if (Math.abs(errBaselineObs.zScore) >= threshold && errBaselineObs.severity !== 'NORMAL') {
          await triggerAnomaly({
            service,
            metric: 'error_rate',
            currentValue: parseFloat(currentErrorRate.toFixed(2)),
            baseline: errBaselineObs.expectedBaseline,
            standardDeviation: errBaselineObs.standardDeviation,
            zScore: errBaselineObs.zScore,
            severity: errBaselineObs.severity,
            unit: '%',
            detectionMethod: 'ADAPTIVE_ZSCORE',
            mlComparison,
            details: `Error rate of ${currentErrorRate.toFixed(1)}% deviates significantly from adaptive baseline ${errBaselineObs.expectedBaseline.toFixed(1)}% (Z=${errBaselineObs.zScore})`
          });
        }
      }

      // Latency spike check
      if (numericLatencies.length >= 3 && currentAvgLatency !== null && currentAvgLatency > 150) {
        if (Math.abs(latBaselineObs.zScore) >= threshold && latBaselineObs.severity !== 'NORMAL') {
          await triggerAnomaly({
            service,
            metric: 'latency',
            currentValue: parseFloat(currentAvgLatency.toFixed(2)),
            baseline: latBaselineObs.expectedBaseline,
            standardDeviation: latBaselineObs.standardDeviation,
            zScore: latBaselineObs.zScore,
            severity: latBaselineObs.severity,
            unit: 'ms',
            detectionMethod: 'ADAPTIVE_ZSCORE',
            mlComparison,
            details: `Average latency of ${currentAvgLatency.toFixed(0)}ms exceeds adaptive baseline of ${latBaselineObs.expectedBaseline.toFixed(0)}ms (Z=${latBaselineObs.zScore})`
          });
        }
      }
    }

    // Periodically sync baselines to Redis
    await baselineManager.syncToRedis(redis);

  } catch (err) {
    console.error('[AnomalyEngine] Evaluation cycle error:', err.message);
  }
}

// Throttle deduplication: service+metric within 20 seconds
const recentAnomalyDedupe = new Map();

async function triggerAnomaly(anomalyData) {
  const dedupeKey = `${anomalyData.service}:${anomalyData.metric}`;
  const dedupeMs = config.multiSignal?.dedupeWindowMs || 20000;
  const lastFired = recentAnomalyDedupe.get(dedupeKey) || 0;
  if (Date.now() - lastFired < dedupeMs) {
    return; // suppress duplicate triggers in configured cooldown window
  }
  recentAnomalyDedupe.set(dedupeKey, Date.now());

  const anomalyEvent = {
    anomalyId: `ANM-${Math.floor(10000 + Math.random() * 90000)}`,
    service: anomalyData.service,
    metric: anomalyData.metric,
    currentValue: anomalyData.currentValue,
    baseline: anomalyData.baseline,
    standardDeviation: anomalyData.standardDeviation,
    zScore: anomalyData.zScore,
    severity: anomalyData.severity,
    window: `${config.anomaly?.windowMinutes || 5}m`,
    detectedAt: new Date().toISOString(),
    details: anomalyData.details,
    unit: anomalyData.unit || '',
    detectionMethod: anomalyData.detectionMethod || 'ADAPTIVE_ZSCORE',
    compositeScore: anomalyData.compositeScore || null,
    primaryTriggers: anomalyData.primaryTriggers || null,
    signals: anomalyData.signals || null,
    mlComparison: anomalyData.mlComparison || null
  };

  console.log(`\n🚨 [ANOMALY DETECTED] [${anomalyEvent.severity}] [${anomalyEvent.detectionMethod}] ${anomalyEvent.service}: ${anomalyEvent.metric} = ${anomalyEvent.currentValue}${anomalyEvent.unit} (Baseline: ${anomalyEvent.baseline}, Z-Score: ${anomalyEvent.zScore})`);

  // 1. Save in Redis for immediate UI access
  try {
    await redis.lpush('recent_anomalies', JSON.stringify(anomalyEvent));
    await redis.ltrim('recent_anomalies', 0, 99); // Keep latest 100
    await redis.set(`anomaly:${anomalyEvent.anomalyId}`, JSON.stringify(anomalyEvent), 'EX', 86400);
  } catch (e) {}

  // 2. Publish to Kafka Topic `anomaly-events`
  if (isProducerConnected) {
    try {
      await producer.send({
        topic: config.kafka.topics.anomalies,
        messages: [{
          key: anomalyEvent.service,
          value: JSON.stringify(anomalyEvent)
        }]
      });
    } catch (e) {
      console.warn('[AnomalyEngine] Failed to publish anomaly to Kafka:', e.message);
    }
  }
}

// Run anomaly evaluation every configured interval when launched as worker
if (require.main === module) {
  setInterval(evaluateAnomalies, config.baseline?.updateIntervalMs || 3000);
}

module.exports = {
  evaluateAnomalies,
  triggerAnomaly
};
