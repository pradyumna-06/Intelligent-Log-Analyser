const Redis = require('ioredis');
const { Client } = require('@elastic/elasticsearch');
const config = require('@shared/config');
const memoryStore = require('../memoryStore');
const esAvailability = require('../utils/esAvailability');
const { getErrorGroups: getEsErrorGroups, generateErrorFingerprint } = require('../../correlation-engine');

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
  requestTimeout: 400,
  maxRetries: 0
});

/**
 * Overview KPIs from real ES / Redis / memoryStore telemetry (zero fabricated numbers)
 * GET /api/analytics/overview
 */
async function getOverviewAnalytics(req, res) {
  try {
    const currentMinuteBucket = Math.floor(Date.now() / 60000);
    const services = ['login-service', 'order-service', 'payment-service', 'inventory-service', 'shipping-service'];

    let totalRequestsLastMin = 0;
    let totalErrorsLastMin = 0;

    for (const s of services) {
      try {
        const metricKey = `metrics:${s}:${currentMinuteBucket}`;
        const [reqStr, errStr] = await redis.hmget(metricKey, 'totalRequests', 'errorCount');
        totalRequestsLastMin += parseInt(reqStr || '0', 10);
        totalErrorsLastMin += parseInt(errStr || '0', 10);
      } catch (e) {}
    }

    let totalLogsAllTime = 0;
    if (esAvailability.shouldTryEs()) {
      try {
        const countRes = await esClient.count({ index: config.elasticsearch.index });
        totalLogsAllTime = countRes.count || 0;
        esAvailability.markEsUp();
      } catch (e) {
        esAvailability.markEsDown();
      }
    }

    const memLogsCount = memoryStore.searchLogs({ size: 1 }).total;
    if (memLogsCount > totalLogsAllTime) {
      totalLogsAllTime = memLogsCount;
    }

    const telemetries = memoryStore.getServiceTelemetries();
    const memTotalRequests = telemetries.reduce((acc, s) => acc + s.totalRequests, 0);
    const memTotalErrors = telemetries.reduce((acc, s) => acc + s.errorCount, 0);

    if (totalRequestsLastMin === 0 && memTotalRequests > 0) {
      totalRequestsLastMin = memTotalRequests;
      totalErrorsLastMin = memTotalErrors;
    }

    const activeServices = telemetries.filter(s => s.totalRequests > 0);
    const avgLatency = activeServices.length > 0
      ? activeServices.reduce((acc, s) => acc + s.averageLatencyMs, 0) / activeServices.length
      : 0;
    const p95Latency = activeServices.length > 0
      ? Math.max(...activeServices.map(s => s.p95LatencyMs))
      : 0;

    const errorRate = totalRequestsLastMin > 0
      ? parseFloat(((totalErrorsLastMin / totalRequestsLastMin) * 100).toFixed(2))
      : 0.0;

    const rps = parseFloat((totalRequestsLastMin / 60).toFixed(1));

    let activeAlertsCount = 0;
    try {
      const alertsList = await redis.lrange('alerts_list', 0, 50);
      activeAlertsCount = alertsList.map(s => {
        try { return JSON.parse(s); } catch (e) { return null; }
      }).filter(a => a && a.status === 'ACTIVE').length;
    } catch (e) {}

    const memAnomalies = memoryStore.getAnomaliesList();
    let activeAnomaliesCount = memAnomalies.length;
    try {
      const anomaliesList = await redis.lrange('recent_anomalies', 0, 50);
      activeAnomaliesCount = Math.max(activeAnomaliesCount, anomaliesList.length);
    } catch (e) {}

    res.json({
      totalRequests: totalLogsAllTime || totalRequestsLastMin || 0,
      requestsPerSecond: rps,
      errorRate,
      averageLatencyMs: Math.round(avgLatency),
      p95LatencyMs: Math.round(p95Latency),
      activeAlerts: activeAlertsCount,
      activeAnomalies: activeAnomaliesCount,
      serviceCount: services.length,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.json({
      totalRequests: 0,
      requestsPerSecond: 0,
      errorRate: 0,
      averageLatencyMs: 0,
      p95LatencyMs: 0,
      activeAlerts: 0,
      activeAnomalies: 0,
      serviceCount: 5,
      timestamp: new Date().toISOString()
    });
  }
}

/**
 * Traffic time series aggregation (ES first, honest memoryStore fallback)
 * GET /api/analytics/traffic
 */
async function getTrafficAnalytics(req, res) {
  if (esAvailability.shouldTryEs()) {
    try {
      const timeWindow = req.query.window || '1h';
      const esResponse = await esClient.search({
        index: config.elasticsearch.index,
        size: 0,
        body: {
          query: { range: { timestamp: { gte: `now-${timeWindow}` } } },
          aggs: {
            traffic_over_time: {
              date_histogram: { field: 'timestamp', fixed_interval: '1m' },
              aggs: {
                by_service: { terms: { field: 'service' } },
                error_count: { filter: { range: { statusCode: { gte: 400 } } } }
              }
            }
          }
        }
      });
      esAvailability.markEsUp();

      const buckets = esResponse.aggregations?.traffic_over_time?.buckets || [];
      if (buckets.length > 0) {
        const timeSeries = buckets.map(b => {
          const item = {
            time: new Date(b.key_as_string || b.key).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            timestamp: b.key_as_string || b.key,
            totalRequests: b.doc_count,
            errors: b.error_count?.doc_count || 0
          };
          b.by_service?.buckets?.forEach(sb => { item[sb.key] = sb.doc_count; });
          return item;
        });
        return res.json({ dataSource: 'elasticsearch', timeSeries });
      }
    } catch (err) {
      esAvailability.markEsDown();
    }
  }

  const timeSeries = memoryStore.getTrafficTimeSeries();
  res.json({ dataSource: 'memoryStore', timeSeries });
}

/**
 * Latency trends and percentiles (ES first, real recorded memoryStore series fallback)
 * GET /api/analytics/latency
 */
async function getLatencyAnalytics(req, res) {
  if (esAvailability.shouldTryEs()) {
    try {
      const esResponse = await esClient.search({
        index: config.elasticsearch.index,
        size: 0,
        body: {
          query: { range: { timestamp: { gte: 'now-1h' } } },
          aggs: {
            latency_over_time: {
              date_histogram: { field: 'timestamp', fixed_interval: '2m' },
              aggs: {
                latency_stats: { percentiles: { field: 'durationMs', percents: [50, 95, 99] } },
                avg_latency: { avg: { field: 'durationMs' } }
              }
            }
          }
        }
      });
      esAvailability.markEsUp();

      const buckets = esResponse.aggregations?.latency_over_time?.buckets || [];
      if (buckets.length > 0) {
        const latencySeries = buckets.map(b => ({
          time: new Date(b.key_as_string || b.key).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          avg: Math.round(b.avg_latency?.value || 0),
          p50: Math.round(b.latency_stats?.values?.['50.0'] || 0),
          p95: Math.round(b.latency_stats?.values?.['95.0'] || 0),
          p99: Math.round(b.latency_stats?.values?.['99.0'] || 0)
        }));
        return res.json({ dataSource: 'elasticsearch', latencySeries });
      }
    } catch (err) {
      esAvailability.markEsDown();
    }
  }

  const latencySeries = memoryStore.getLatencyTimeSeries();
  res.json({ dataSource: 'memoryStore', latencySeries });
}

/**
 * Grouped Error Fingerprints (ES indexed logs + memoryStore merged; never fabricated)
 * GET /api/analytics/errors
 */
async function getErrorAnalytics(req, res) {
  try {
    let esGroups = [];
    let esQueried = false;

    if (esAvailability.shouldTryEs()) {
      try {
        const rawEs = await getEsErrorGroups();
        esQueried = true;
        esAvailability.markEsUp();
        esGroups = (rawEs || []).map(g => {
          const fingerprint = generateErrorFingerprint(g.service, g.errorType, g.sampleMessage);
          return {
            ...g,
            fingerprint,
            category: (g.errorType || '').toLowerCase().includes('timeout') ? 'TIMEOUT'
              : ((g.statusCode === 409) ? 'RESOURCE_CONFLICT'
                : ((g.statusCode === 502 || g.statusCode === 503) ? 'DEPENDENCY_FAILURE' : 'APPLICATION_ERROR')),
            severity: g.statusCode >= 500 ? 'CRITICAL' : 'HIGH',
            source: 'elasticsearch'
          };
        });
      } catch (e) {
        esAvailability.markEsDown();
      }
    }

    const memGroups = memoryStore.getErrorGroups();

    // Merge ES and memoryStore groups by fingerprint
    const mergedMap = new Map();
    esGroups.forEach(g => mergedMap.set(g.fingerprint, g));
    memGroups.forEach(g => {
      if (!mergedMap.has(g.fingerprint)) {
        mergedMap.set(g.fingerprint, g);
      } else {
        const existing = mergedMap.get(g.fingerprint);
        if (g.count > existing.count) existing.count = g.count;
        if (new Date(g.lastSeen) > new Date(existing.lastSeen)) existing.lastSeen = g.lastSeen;
        if (!existing.stackTrace && g.stackTrace) existing.stackTrace = g.stackTrace;
        existing.recentLogIds = g.recentLogIds;
        existing.source = 'elasticsearch+memoryStore';
      }
    });

    const groups = Array.from(mergedMap.values()).sort((a, b) => b.count - a.count);
    const dataSource = esGroups.length > 0 && memGroups.length > 0
      ? 'elasticsearch+memoryStore'
      : (esGroups.length > 0 ? 'elasticsearch' : (esQueried ? 'memoryStore' : 'memoryStore'));

    res.json({
      dataSource,
      elasticsearchAvailable: esQueried,
      totalErrors: groups.reduce((acc, g) => acc + g.count, 0),
      errorGroups: groups
    });
  } catch (err) {
    res.json({ dataSource: 'memoryStore', elasticsearchAvailable: false, totalErrors: 0, errorGroups: [] });
  }
}

module.exports = {
  getOverviewAnalytics,
  getTrafficAnalytics,
  getLatencyAnalytics,
  getErrorAnalytics
};
