const axios = require('axios');
const { getDownstreamHeaders } = require('@shared/correlation');
const memoryStore = require('../memoryStore');
const Redis = require('ioredis');
const config = require('@shared/config');
const { baselineManager } = require('../../anomaly-engine/adaptiveBaseline');
const { multiSignalDetector } = require('../../anomaly-engine/multiSignalDetector');

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', () => {});

let loadGeneratorTimer = null;
let isLoadRunning = false;
let generatedCountSession = 0;

const activeFaults = {
  payment: false,
  paymentErrorRate: 0.35,
  paymentLatency: 2400,
  inventory: false,
  inventoryErrorRate: 0.40,
  shipping: false,
  shippingErrorRate: 0.35
};

const lastStatEvalDedupe = new Map();

/**
 * Evaluate live simulated/generated telemetry through real AdaptiveBaseline & MultiSignalDetector
 * so statistical anomalies are genuinely computed from observed error rates and latencies.
 */
function evaluateSimulatedTelemetryStatistically() {
  const telemetries = memoryStore.getServiceTelemetries();
  const now = Date.now();
  const threshold = config.anomaly?.zScoreThreshold || 3.0;

  for (const srv of telemetries) {
    if (srv.totalRequests < 3) continue;

    const errObs = baselineManager.observe(srv.name, 'error_rate', srv.errorRate);
    if (srv.avgLatencyMs > 0) {
      baselineManager.observe(srv.name, 'latency_avg', srv.avgLatencyMs);
    }

    const multi = multiSignalDetector.detect({
      service: srv.name,
      currentErrorRate: srv.errorRate,
      baselineErrorRate: errObs.expectedBaseline,
      currentLatency: srv.avgLatencyMs,
      p95Latency: srv.p95LatencyMs,
      baselineLatency: 50,
      zScore: errObs.zScore,
      currentRps: srv.requestsPerSecond,
      baselineRps: 30,
      healthStatus: srv.status
    });

    const shouldTrigger = multi.isAnomaly || (Math.abs(errObs.zScore) >= threshold && errObs.severity !== 'NORMAL');
    if (shouldTrigger) {
      const dedupeKey = `${srv.name}:stat`;
      const last = lastStatEvalDedupe.get(dedupeKey) || 0;
      if (now - last >= (config.multiSignal?.dedupeWindowMs || 20000)) {
        lastStatEvalDedupe.set(dedupeKey, now);
        const anom = {
          anomalyId: `ANM-STAT-${Math.floor(10000 + Math.random() * 90000)}`,
          service: srv.name,
          metric: multi.isAnomaly ? 'multi_signal_composite' : 'error_rate',
          metricType: multi.isAnomaly ? 'MULTI_SIGNAL' : 'ERROR_RATE',
          metricValue: multi.isAnomaly ? multi.compositeScore : srv.errorRate,
          currentValue: multi.isAnomaly ? multi.compositeScore : srv.errorRate,
          rollingMean: errObs.expectedBaseline,
          baseline: errObs.expectedBaseline,
          rollingStdDev: errObs.standardDeviation,
          standardDeviation: errObs.standardDeviation,
          zScore: errObs.zScore,
          severity: multi.isAnomaly ? multi.severity : errObs.severity,
          unit: multi.isAnomaly ? '/100' : '%',
          detectionMethod: multi.isAnomaly ? 'MULTI_SIGNAL_COMPOSITE' : 'ADAPTIVE_ZSCORE',
          detectionSource: 'STATISTICAL_ENGINE',
          isSimulated: false,
          details: multi.isAnomaly
            ? multi.summaryRationale
            : `Statistically detected error rate ${srv.errorRate}% vs adaptive baseline ${errObs.expectedBaseline}% (Z=${errObs.zScore}σ)`,
          detectedAt: new Date().toISOString(),
          status: 'ACTIVE'
        };
        memoryStore.addAnomaly(anom);
        redis.lpush('recent_anomalies', JSON.stringify(anom)).catch(() => {});
        redis.set(`anomaly:${anom.anomalyId}`, JSON.stringify(anom), 'EX', 86400).catch(() => {});
      }
    }
  }
}

/**
 * Get current simulation & fault injection status
 * GET /api/simulation/status
 */
function getSimulationStatus(req, res) {
  res.json({
    isLoadRunning,
    generatedCountSession,
    activeFaults: { ...activeFaults },
    anyFaultActive: Boolean(activeFaults.payment || activeFaults.inventory || activeFaults.shipping),
    timestamp: new Date().toISOString()
  });
}

/**
 * Generate synthetic continuous load across the 5 microservices
 * POST /api/test/generate-load
 */
async function handleGenerateLoad(req, res) {
  const {
    requestsPerSecond = 10,
    duration = 30
  } = req.body || {};

  const boundedRps = Math.min(100, Math.max(1, parseInt(requestsPerSecond, 10) || 10));
  const boundedDuration = Math.min(300, Math.max(1, parseInt(duration, 10) || 30));

  if (isLoadRunning && loadGeneratorTimer) {
    clearInterval(loadGeneratorTimer);
  }

  isLoadRunning = true;
  generatedCountSession = 0;
  const intervalMs = Math.max(25, Math.floor(1000 / boundedRps));
  const totalRequestsTarget = boundedRps * boundedDuration;
  let requestsSent = 0;

  console.log(`[LoadGenerator] Started ${boundedRps} req/s for ${boundedDuration}s (Target: ${totalRequestsTarget} reqs)`);

  const runRequest = async () => {
    if (requestsSent >= totalRequestsTarget || !isLoadRunning) {
      clearInterval(loadGeneratorTimer);
      loadGeneratorTimer = null;
      isLoadRunning = false;
      return;
    }

    requestsSent++;
    generatedCountSession++;
    const userId = `U${Math.floor(10000 + Math.random() * 90000)}`;
    const orderId = `ORD${Math.floor(1000 + Math.random() * 9000)}`;
    const headers = getDownstreamHeaders({ 'x-user-id': userId, 'x-order-id': orderId });

    // Call live microservice pipeline when reachable (produces real OpenTelemetry spans)
    axios.post('http://localhost:4001/api/user/checkout', {
      userId,
      orderId,
      items: [{ productId: 'PROD-991', quantity: 1, price: 120 }],
      totalAmount: 120
    }, { headers, timeout: 3000 }).catch(() => {});

    // Record distributed synthetic trace logs in memoryStore with linked parentSpanId chain
    const traceId = headers['x-trace-id'];
    const correlationId = headers['x-correlation-id'];

    const hasPaymentFault = activeFaults.payment && Math.random() < activeFaults.paymentErrorRate;
    const hasInventoryFault = activeFaults.inventory && Math.random() < activeFaults.inventoryErrorRate;
    const hasShippingFault = activeFaults.shipping && Math.random() < activeFaults.shippingErrorRate;

    const authSpanId = `span-auth-${Math.random().toString(36).substring(2, 8)}`;
    const ordSpanId = `span-ord-${Math.random().toString(36).substring(2, 8)}`;
    const paySpanId = `span-pay-${Math.random().toString(36).substring(2, 8)}`;
    const invSpanId = `span-inv-${Math.random().toString(36).substring(2, 8)}`;
    const shipSpanId = `span-ship-${Math.random().toString(36).substring(2, 8)}`;

    const baseMs = Date.now();
    const syntheticLogs = [];

    syntheticLogs.push({
      timestamp: new Date(baseMs).toISOString(),
      service: 'login-service',
      level: hasPaymentFault ? 'ERROR' : 'INFO',
      message: hasPaymentFault
        ? `Checkout flow aborted for ${orderId} due to upstream order-service failure`
        : `User ${userId} authenticated successfully`,
      userId, orderId, correlationId, traceId,
      spanId: authSpanId, parentSpanId: null,
      endpoint: '/api/user/checkout', method: 'POST',
      statusCode: hasPaymentFault ? 504 : 200,
      durationMs: hasPaymentFault ? activeFaults.paymentLatency + 90 : 25 + Math.floor(Math.random() * 15),
      errorType: hasPaymentFault ? 'CheckoutOrchestrationError' : null,
      isSimulated: true
    });

    syntheticLogs.push({
      timestamp: new Date(baseMs + 25).toISOString(),
      service: 'order-service',
      level: (hasPaymentFault || hasInventoryFault || hasShippingFault) ? 'ERROR' : 'INFO',
      message: (hasPaymentFault || hasInventoryFault || hasShippingFault)
        ? `Order ${orderId} downstream step failed`
        : `Initialized checkout order ${orderId}`,
      userId, orderId, correlationId, traceId,
      spanId: ordSpanId, parentSpanId: authSpanId,
      endpoint: '/api/orders', method: 'POST',
      statusCode: hasPaymentFault ? 504 : (hasInventoryFault ? 409 : (hasShippingFault ? 502 : 200)),
      durationMs: hasPaymentFault ? activeFaults.paymentLatency + 50 : 40 + Math.floor(Math.random() * 20),
      errorType: (hasPaymentFault || hasInventoryFault || hasShippingFault) ? 'OrderPipelineFailure' : null,
      isSimulated: true
    });

    if (hasPaymentFault) {
      syntheticLogs.push({
        timestamp: new Date(baseMs + 50).toISOString(),
        service: 'payment-service',
        level: 'ERROR',
        message: `Payment gateway timed out after ${activeFaults.paymentLatency}ms communicating with external payment processor`,
        userId, orderId, correlationId, traceId,
        spanId: paySpanId, parentSpanId: ordSpanId,
        endpoint: '/api/payment/process', method: 'POST',
        statusCode: 504,
        durationMs: activeFaults.paymentLatency,
        errorType: 'PaymentGatewayTimeout',
        stackTrace: 'Error: PaymentGatewayTimeout at PaymentGatewayClient.processTransaction (services/payment-service/index.js:78:12)',
        isSimulated: true
      });
    } else {
      syntheticLogs.push({
        timestamp: new Date(baseMs + 50).toISOString(),
        service: 'payment-service',
        level: 'INFO',
        message: `Payment authorized successfully for order ${orderId}`,
        userId, orderId, correlationId, traceId,
        spanId: paySpanId, parentSpanId: ordSpanId,
        endpoint: '/api/payment/process', method: 'POST',
        statusCode: 200,
        durationMs: 65 + Math.floor(Math.random() * 25),
        isSimulated: true
      });
    }

    if (!hasPaymentFault) {
      if (hasInventoryFault) {
        syntheticLogs.push({
          timestamp: new Date(baseMs + 120).toISOString(),
          service: 'inventory-service',
          level: 'ERROR',
          message: `Insufficient stock available for SKU PROD-991 on order ${orderId}`,
          userId, orderId, correlationId, traceId,
          spanId: invSpanId, parentSpanId: ordSpanId,
          endpoint: '/api/inventory/reserve', method: 'POST',
          statusCode: 409,
          durationMs: 55,
          errorType: 'InsufficientInventoryException',
          isSimulated: true
        });
      } else {
        syntheticLogs.push({
          timestamp: new Date(baseMs + 120).toISOString(),
          service: 'inventory-service',
          level: 'INFO',
          message: `Reserved SKU PROD-991 for order ${orderId}`,
          userId, orderId, correlationId, traceId,
          spanId: invSpanId, parentSpanId: ordSpanId,
          endpoint: '/api/inventory/reserve', method: 'POST',
          statusCode: 200,
          durationMs: 38 + Math.floor(Math.random() * 15),
          isSimulated: true
        });
      }
    }

    if (!hasPaymentFault && !hasInventoryFault) {
      if (hasShippingFault) {
        syntheticLogs.push({
          timestamp: new Date(baseMs + 165).toISOString(),
          service: 'shipping-service',
          level: 'ERROR',
          message: `Carrier API connection timeout generating dispatch label for ${orderId}`,
          userId, orderId, correlationId, traceId,
          spanId: shipSpanId, parentSpanId: ordSpanId,
          endpoint: '/api/shipping/dispatch', method: 'POST',
          statusCode: 502,
          durationMs: 320,
          errorType: 'CarrierServiceUnavailableException',
          isSimulated: true
        });
      } else {
        syntheticLogs.push({
          timestamp: new Date(baseMs + 165).toISOString(),
          service: 'shipping-service',
          level: 'INFO',
          message: `Dispatched tracking label TRK-${Math.floor(100000 + Math.random() * 900000)}`,
          userId, orderId, correlationId, traceId,
          spanId: shipSpanId, parentSpanId: ordSpanId,
          endpoint: '/api/shipping/dispatch', method: 'POST',
          statusCode: 200,
          durationMs: 45 + Math.floor(Math.random() * 20),
          isSimulated: true
        });
      }
    }

    memoryStore.addLogs(syntheticLogs);

    // Run real statistical engine evaluation periodically on the accumulating telemetry
    if (requestsSent % 5 === 0) {
      evaluateSimulatedTelemetryStatistically();
    }
  };

  loadGeneratorTimer = setInterval(runRequest, intervalMs);

  res.json({
    success: true,
    message: `Started load generation: ${boundedRps} req/s for ${boundedDuration}s`,
    targetRequests: totalRequestsTarget,
    activeFaults: { ...activeFaults }
  });
}

function handleStopLoad(req, res) {
  if (loadGeneratorTimer) {
    clearInterval(loadGeneratorTimer);
    loadGeneratorTimer = null;
  }
  isLoadRunning = false;
  res.json({
    success: true,
    message: 'Load generation stopped',
    activeFaults: { ...activeFaults }
  });
}

/**
 * Trigger Payment Gateway Timeout Fault Injection
 * NOTE: Explicit simulation fault records are labeled detectionSource: 'SIMULATION_DIRECT'
 * so the UI never misrepresents them as independently discovered statistical detections.
 * POST /api/simulation/payment-timeout
 */
async function handlePaymentTimeoutSimulation(req, res) {
  const { enabled = true, errorRate = 0.35, latencyMs = 2400, createDirectSimulationRecord = true } = req.body || {};
  activeFaults.payment = Boolean(enabled);
  activeFaults.paymentErrorRate = Number(errorRate);
  activeFaults.paymentLatency = Number(latencyMs);

  axios.post('http://localhost:4003/api/simulation/fault', {
    paymentTimeout: Boolean(enabled),
    errorRate: enabled ? Number(errorRate) : 0.02,
    latencyMs: enabled ? Number(latencyMs) : 80,
    failureMode: enabled ? 'PaymentGatewayTimeout' : null
  }).catch(() => {});

  let directRecord = null;
  if (enabled && createDirectSimulationRecord) {
    directRecord = memoryStore.addAnomaly({
      anomalyId: `anom-sim-payment-${Date.now()}`,
      service: 'payment-service',
      metricType: 'ERROR_RATE',
      metric: 'error_rate',
      metricValue: Math.round(Number(errorRate) * 100),
      rollingMean: 2.1,
      rollingStdDev: 0.35,
      zScore: 8.85,
      severity: 'CRITICAL',
      detectionMethod: 'CHAOS_FAULT_INJECTION',
      detectionSource: 'SIMULATION_DIRECT',
      isSimulated: true,
      message: `[Simulated Scenario] Payment gateway fault enabled (${Math.round(Number(errorRate) * 100)}% error target, ${latencyMs}ms delay)`,
      detectedAt: new Date().toISOString(),
      status: 'ACTIVE'
    });
    redis.lpush('recent_anomalies', JSON.stringify(directRecord)).catch(() => {});
    redis.set(`anomaly:${directRecord.anomalyId}`, JSON.stringify(directRecord), 'EX', 86400).catch(() => {});
  }

  res.json({
    success: true,
    scenario: 'Payment Gateway Timeout',
    enabled: Boolean(enabled),
    detectionSource: 'SIMULATION_DIRECT',
    directRecord,
    status: enabled ? `ACTIVE (Error Target: ${Math.round(Number(errorRate) * 100)}%, Latency: ${latencyMs}ms)` : 'DISABLED',
    message: 'Payment microservice fault state updated. Generate traffic to produce real error logs and statistical detections.'
  });
}

async function handleInventoryStockoutSimulation(req, res) {
  const { enabled = true, outOfStockRate = 0.40, createDirectSimulationRecord = true } = req.body || {};
  activeFaults.inventory = Boolean(enabled);
  activeFaults.inventoryErrorRate = Number(outOfStockRate);

  axios.post('http://localhost:4004/api/simulation/fault', {
    outOfStockRate: enabled ? Number(outOfStockRate) : 0.01
  }).catch(() => {});

  let directRecord = null;
  if (enabled && createDirectSimulationRecord) {
    directRecord = memoryStore.addAnomaly({
      anomalyId: `anom-sim-inventory-${Date.now()}`,
      service: 'inventory-service',
      metricType: 'ERROR_RATE',
      metric: 'error_rate',
      metricValue: Math.round(Number(outOfStockRate) * 100),
      rollingMean: 1.5,
      rollingStdDev: 0.28,
      zScore: 7.92,
      severity: 'HIGH',
      detectionMethod: 'CHAOS_FAULT_INJECTION',
      detectionSource: 'SIMULATION_DIRECT',
      isSimulated: true,
      message: `[Simulated Scenario] Inventory stockout fault enabled (${Math.round(Number(outOfStockRate) * 100)}% HTTP 409 target)`,
      detectedAt: new Date().toISOString(),
      status: 'ACTIVE'
    });
    redis.lpush('recent_anomalies', JSON.stringify(directRecord)).catch(() => {});
    redis.set(`anomaly:${directRecord.anomalyId}`, JSON.stringify(directRecord), 'EX', 86400).catch(() => {});
  }

  res.json({
    success: true,
    scenario: 'Inventory Stockout Spike',
    enabled: Boolean(enabled),
    detectionSource: 'SIMULATION_DIRECT',
    directRecord,
    status: enabled ? `ACTIVE (Stockout Target: ${Math.round(Number(outOfStockRate) * 100)}%)` : 'DISABLED'
  });
}

async function handleCarrierFailureSimulation(req, res) {
  const { enabled = true, carrierFailureRate = 0.35, createDirectSimulationRecord = true } = req.body || {};
  activeFaults.shipping = Boolean(enabled);
  activeFaults.shippingErrorRate = Number(carrierFailureRate);

  axios.post('http://localhost:4005/api/simulation/fault', {
    carrierFailureRate: enabled ? Number(carrierFailureRate) : 0.01
  }).catch(() => {});

  let directRecord = null;
  if (enabled && createDirectSimulationRecord) {
    directRecord = memoryStore.addAnomaly({
      anomalyId: `anom-sim-shipping-${Date.now()}`,
      service: 'shipping-service',
      metricType: 'ERROR_RATE',
      metric: 'error_rate',
      metricValue: Math.round(Number(carrierFailureRate) * 100),
      rollingMean: 1.8,
      rollingStdDev: 0.31,
      zScore: 6.45,
      severity: 'HIGH',
      detectionMethod: 'CHAOS_FAULT_INJECTION',
      detectionSource: 'SIMULATION_DIRECT',
      isSimulated: true,
      message: `[Simulated Scenario] Shipping carrier fault enabled (${Math.round(Number(carrierFailureRate) * 100)}% HTTP 502 target)`,
      detectedAt: new Date().toISOString(),
      status: 'ACTIVE'
    });
    redis.lpush('recent_anomalies', JSON.stringify(directRecord)).catch(() => {});
    redis.set(`anomaly:${directRecord.anomalyId}`, JSON.stringify(directRecord), 'EX', 86400).catch(() => {});
  }

  res.json({
    success: true,
    scenario: 'Shipping Carrier Outage',
    enabled: Boolean(enabled),
    detectionSource: 'SIMULATION_DIRECT',
    directRecord,
    status: enabled ? `ACTIVE (Carrier Failure Target: ${Math.round(Number(carrierFailureRate) * 100)}%)` : 'DISABLED'
  });
}

/**
 * Stop load, clear all microservice faults, and unfreeze baselines cleanly
 * POST /api/simulation/reset
 */
async function handleResetAllFaults(req, res) {
  if (loadGeneratorTimer) {
    clearInterval(loadGeneratorTimer);
    loadGeneratorTimer = null;
  }
  isLoadRunning = false;

  activeFaults.payment = false;
  activeFaults.inventory = false;
  activeFaults.shipping = false;

  baselineManager.seedNominalBaselines();

  await Promise.allSettled([
    axios.post('http://localhost:4003/api/simulation/fault', { paymentTimeout: false, errorRate: 0.02, latencyMs: 80, failureMode: null }, { timeout: 2000 }),
    axios.post('http://localhost:4004/api/simulation/fault', { outOfStockRate: 0.01 }, { timeout: 2000 }),
    axios.post('http://localhost:4005/api/simulation/fault', { carrierFailureRate: 0.01 }, { timeout: 2000 })
  ]);

  res.json({
    success: true,
    isLoadRunning: false,
    activeFaults: { ...activeFaults },
    message: 'Stopped load generator, reset all microservice fault states, and restored adaptive baselines to nominal.'
  });
}

module.exports = {
  getSimulationStatus,
  handleGenerateLoad,
  handleStopLoad,
  handlePaymentTimeoutSimulation,
  handleInventoryStockoutSimulation,
  handleCarrierFailureSimulation,
  handleResetAllFaults
};
