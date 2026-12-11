const Redis = require('ioredis');
const { Client } = require('@elastic/elasticsearch');
const config = require('@shared/config');
const memoryStore = require('../memoryStore');

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', () => {});

const esClient = new Client({
  node: config.elasticsearch.node,
  auth: config.elasticsearch.auth,
  requestTimeout: 2000,
  maxRetries: 1
});

const DEFAULT_SERVICES = [
  { name: 'login-service', port: 4001, type: 'Core Auth' },
  { name: 'order-service', port: 4002, type: 'Order Processing' },
  { name: 'payment-service', port: 4003, type: 'Financial Gateway' },
  { name: 'inventory-service', port: 4004, type: 'Warehouse & Stock' },
  { name: 'shipping-service', port: 4005, type: 'Fulfillment & Logistics' }
];

/**
 * Get all services and their real-time telemetry
 * GET /api/services
 */
async function getAllServices(req, res) {
  try {
    const currentMinuteBucket = Math.floor(Date.now() / 60000);
    const servicesData = [];
    const memServices = memoryStore.getServiceTelemetries();

    for (const srv of DEFAULT_SERVICES) {
      let totalRequests = 0;
      let errorCount = 0;
      let numericLatencies = [];

      try {
        const metricKey = `metrics:${srv.name}:${currentMinuteBucket}`;
        const [totalRequestsStr, errorCountStr] = await redis.hmget(metricKey, 'totalRequests', 'errorCount');
        totalRequests = parseInt(totalRequestsStr || '0', 10);
        errorCount = parseInt(errorCountStr || '0', 10);

        const latencySamples = await redis.lrange(`latencies:${srv.name}:${currentMinuteBucket}`, 0, -1);
        numericLatencies = latencySamples.map(Number).filter(n => !isNaN(n) && n > 0).sort((a, b) => a - b);
      } catch (e) {}

      const memSrv = memServices.find(s => s.name === srv.name);
      if (memSrv && memSrv.totalRequests > totalRequests) {
        totalRequests = memSrv.totalRequests;
        errorCount = memSrv.errorCount;
      }

      const errorRate = totalRequests > 0 ? (errorCount / totalRequests) * 100 : (memSrv ? memSrv.errorRate : 0.0);
      
      const avgLatency = numericLatencies.length > 0 
        ? numericLatencies.reduce((a, b) => a + b, 0) / numericLatencies.length 
        : (memSrv ? memSrv.averageLatencyMs : 45);
      
      const p95Latency = numericLatencies.length > 0 
        ? numericLatencies[Math.floor(numericLatencies.length * 0.95)] || avgLatency 
        : (memSrv ? memSrv.p95LatencyMs : avgLatency * 1.3);

      const p99Latency = numericLatencies.length > 0 
        ? numericLatencies[Math.floor(numericLatencies.length * 0.99)] || p95Latency 
        : (memSrv ? memSrv.p99LatencyMs : avgLatency * 1.8);

      let status = 'HEALTHY';
      if (errorRate > 10.0 || p95Latency > 1500) {
        status = 'CRITICAL';
      } else if (errorRate > 4.0 || p95Latency > 500) {
        status = 'DEGRADED';
      }

      servicesData.push({
        name: srv.name,
        port: srv.port,
        type: srv.type,
        status,
        totalRequests,
        requestsPerSecond: parseFloat((totalRequests / 60).toFixed(1)),
        errorCount,
        errorRate: parseFloat(errorRate.toFixed(2)),
        avgLatencyMs: Math.round(avgLatency),
        p95LatencyMs: Math.round(p95Latency),
        p99LatencyMs: Math.round(p99Latency),
        lastSeen: new Date().toISOString()
      });
    }

    res.json({ services: servicesData });
  } catch (err) {
    res.json({ services: memoryStore.getServiceTelemetries() });
  }
}

/**
 * Get single service details
 * GET /api/services/:serviceName
 */
async function getServiceByName(req, res) {
  try {
    const { serviceName } = req.params;
    const memServices = memoryStore.getServiceTelemetries();
    const memSrv = memServices.find(s => s.name === serviceName);

    let topErrors = [];
    try {
      const topErrorsRaw = await redis.hgetall(`errors:${serviceName}`);
      topErrors = Object.entries(topErrorsRaw || {}).map(([errorType, count]) => ({
        errorType,
        count: parseInt(count, 10)
      })).sort((a, b) => b.count - a.count).slice(0, 5);
    } catch (e) {}

    if (topErrors.length === 0) {
      const allErrGroups = memoryStore.getErrorGroups();
      topErrors = allErrGroups
        .filter(g => g.service === serviceName)
        .map(g => ({ errorType: g.errorType, count: g.count }));
    }

    res.json({
      serviceName,
      status: (memSrv && memSrv.errorRate > 5.0) ? 'DEGRADED' : 'HEALTHY',
      totalRequests: memSrv ? memSrv.totalRequests : 0,
      errorCount: memSrv ? memSrv.errorCount : 0,
      errorRate: memSrv ? memSrv.errorRate : 0.0,
      topErrors
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch service details', details: err.message });
  }
}

module.exports = {
  getAllServices,
  getServiceByName
};
