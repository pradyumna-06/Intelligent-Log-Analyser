// Resilient In-Memory Observability Store & Cache (zero-dependency fallback when ES/Redis are offline)

const { generateErrorFingerprint } = require('../correlation-engine');

const MAX_LOGS = 2500;
const logs = [];
const tracesMap = new Map();
const otelSpansMap = new Map();
const correlationMap = new Map();
const anomalies = [];
const minuteBuckets = new Map();
const serviceStats = {
  'login-service': { requests: 0, errors: 0, latencies: [] },
  'order-service': { requests: 0, errors: 0, latencies: [] },
  'payment-service': { requests: 0, errors: 0, latencies: [] },
  'inventory-service': { requests: 0, errors: 0, latencies: [] },
  'shipping-service': { requests: 0, errors: 0, latencies: [] }
};

function addLog(log) {
  if (!log) return null;

  const doc = {
    _id: log._id || `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: log.timestamp || new Date().toISOString(),
    service: log.service || 'unknown-service',
    level: (log.level || 'INFO').toUpperCase(),
    message: log.message || '',
    statusCode: log.statusCode ?? (log.level === 'ERROR' ? 500 : 200),
    durationMs: typeof log.durationMs === 'number' ? log.durationMs : null,
    endpoint: log.endpoint || null,
    method: log.method || null,
    traceId: log.traceId || null,
    otelTraceId: log.otelTraceId || null,
    spanId: log.spanId || null,
    parentSpanId: log.parentSpanId || null,
    correlationId: log.correlationId || null,
    userId: log.userId || null,
    orderId: log.orderId || null,
    errorType: log.errorType || (log.level === 'ERROR' ? 'InternalError' : null),
    stackTrace: log.stackTrace || null,
    isSimulated: Boolean(log.isSimulated)
  };

  logs.unshift(doc);
  if (logs.length > MAX_LOGS) logs.pop();

  if (doc.traceId) {
    if (!tracesMap.has(doc.traceId)) tracesMap.set(doc.traceId, []);
    tracesMap.get(doc.traceId).push(doc);
  }
  if (doc.otelTraceId && doc.otelTraceId !== doc.traceId) {
    if (!tracesMap.has(doc.otelTraceId)) tracesMap.set(doc.otelTraceId, []);
    tracesMap.get(doc.otelTraceId).push(doc);
  }

  if (doc.correlationId) {
    if (!correlationMap.has(doc.correlationId)) correlationMap.set(doc.correlationId, []);
    correlationMap.get(doc.correlationId).push(doc);
  }

  const tsMs = new Date(doc.timestamp).getTime();
  const bucketKey = Math.floor((Number.isFinite(tsMs) ? tsMs : Date.now()) / 60000);
  if (!minuteBuckets.has(bucketKey)) {
    const services = ['login-service', 'order-service', 'payment-service', 'inventory-service', 'shipping-service'];
    const byService = {};
    services.forEach(s => {
      byService[s] = 0;
      byService[`${s}_errors`] = 0;
    });

    minuteBuckets.set(bucketKey, {
      time: new Date(bucketKey * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timestamp: new Date(bucketKey * 60000).toISOString(),
      totalRequests: 0,
      errors: 0,
      latencies: [],
      ...byService
    });
  }

  const bucket = minuteBuckets.get(bucketKey);
  bucket.totalRequests++;
  const isErr = doc.statusCode >= 400 || doc.level === 'ERROR' || doc.level === 'FATAL';
  if (isErr) {
    bucket.errors++;
    bucket[`${doc.service}_errors`] = (bucket[`${doc.service}_errors`] || 0) + 1;
  }
  bucket[doc.service] = (bucket[doc.service] || 0) + 1;
  if (typeof doc.durationMs === 'number' && doc.durationMs > 0) {
    bucket.latencies.push(doc.durationMs);
    if (bucket.latencies.length > 500) bucket.latencies.shift();
  }

  if (!serviceStats[doc.service]) {
    serviceStats[doc.service] = { requests: 0, errors: 0, latencies: [] };
  }
  const srv = serviceStats[doc.service];
  srv.requests++;
  if (isErr) srv.errors++;
  if (typeof doc.durationMs === 'number' && doc.durationMs > 0) {
    srv.latencies.push(doc.durationMs);
    if (srv.latencies.length > 200) srv.latencies.shift();
  }

  return doc;
}

function addLogs(logArray) {
  if (!Array.isArray(logArray)) return [];
  return logArray.map(addLog).filter(Boolean);
}

/**
 * Store OpenTelemetry SDK spans indexed by both traceId and otelTraceId
 */
function addOtelSpans(spanArray) {
  if (!Array.isArray(spanArray)) return 0;
  let stored = 0;
  spanArray.forEach(s => {
    if (!s || (!s.traceId && !s.otelTraceId)) return;
    const keys = new Set([s.traceId, s.otelTraceId].filter(Boolean));
    keys.forEach(k => {
      if (!otelSpansMap.has(k)) otelSpansMap.set(k, []);
      const list = otelSpansMap.get(k);
      if (!list.some(existing => existing.spanId === s.spanId && existing.service === s.service)) {
        list.push(s);
      }
    });
    stored++;
  });
  // Keep map bounded
  if (otelSpansMap.size > 1000) {
    const oldestKey = otelSpansMap.keys().next().value;
    otelSpansMap.delete(oldestKey);
  }
  return stored;
}

function searchLogs(filters = {}) {
  let filtered = [...logs];
  const {
    service,
    level,
    traceId,
    spanId,
    correlationId,
    orderId,
    userId,
    errorType,
    q,
    startTime,
    endTime,
    from = 0,
    size = 50
  } = filters;

  if (service) filtered = filtered.filter(l => l.service.toLowerCase() === service.toLowerCase());
  if (level) filtered = filtered.filter(l => l.level.toUpperCase() === level.toUpperCase());
  if (traceId) filtered = filtered.filter(l => l.traceId === traceId || l.otelTraceId === traceId);
  if (spanId) filtered = filtered.filter(l => l.spanId === spanId);
  if (correlationId) filtered = filtered.filter(l => l.correlationId === correlationId);
  if (orderId) filtered = filtered.filter(l => l.orderId === orderId);
  if (userId) filtered = filtered.filter(l => l.userId === userId);
  if (errorType) filtered = filtered.filter(l => l.errorType === errorType);

  if (startTime) {
    const startMs = new Date(startTime).getTime();
    if (Number.isFinite(startMs)) {
      filtered = filtered.filter(l => new Date(l.timestamp).getTime() >= startMs);
    }
  }
  if (endTime) {
    const endMs = new Date(endTime).getTime();
    if (Number.isFinite(endMs)) {
      filtered = filtered.filter(l => new Date(l.timestamp).getTime() <= endMs);
    }
  }

  if (q) {
    const query = q.toLowerCase();
    filtered = filtered.filter(l =>
      (l.message && l.message.toLowerCase().includes(query)) ||
      (l.endpoint && l.endpoint.toLowerCase().includes(query)) ||
      (l.errorType && l.errorType.toLowerCase().includes(query)) ||
      (l.service && l.service.toLowerCase().includes(query))
    );
  }

  const total = filtered.length;
  const start = Math.max(0, parseInt(from, 10) || 0);
  const limit = Math.min(200, Math.max(1, parseInt(size, 10) || 50));
  const sliced = filtered.slice(start, start + limit);

  return { total, from: start, size: limit, logs: sliced };
}

function getLogById(id) {
  return logs.find(l => l._id === id) || null;
}

function getLogsByTraceId(traceId) {
  return tracesMap.get(traceId) || logs.filter(l => l.traceId === traceId || l.otelTraceId === traceId);
}

function getLogsByCorrelationId(correlationId) {
  return correlationMap.get(correlationId) || logs.filter(l => l.correlationId === correlationId);
}

/**
 * Reconstruct parent-child span hierarchy & waterfall timings without fabricating missing spans.
 */
function buildWaterfallFromItems(traceId, rawItems = []) {
  if (!rawItems || rawItems.length === 0) return null;

  const sorted = [...rawItems].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const firstTimestamp = new Date(sorted[0].timestamp).getTime();
  let totalDurationMs = 0;
  let slowestSpan = null;
  let maxDuration = -1;
  let hasError = false;

  // Build lookup map to calculate tree depth via parentSpanId
  const spanParentMap = new Map();
  sorted.forEach((item, idx) => {
    const id = item.spanId || `span-${idx}`;
    spanParentMap.set(id, item.parentSpanId || null);
  });

  const computeDepth = (id) => {
    let depth = 0;
    let curr = id;
    const visited = new Set();
    while (curr && spanParentMap.get(curr) && !visited.has(curr) && depth < 10) {
      visited.add(curr);
      const parentId = spanParentMap.get(curr);
      if (spanParentMap.has(parentId)) {
        depth++;
        curr = parentId;
      } else {
        break;
      }
    }
    return depth;
  };

  const formattedSpans = sorted.map((item, index) => {
    const itemTime = new Date(item.timestamp).getTime();
    const offsetMs = Math.max(0, itemTime - firstTimestamp);
    const duration = typeof item.durationMs === 'number' ? item.durationMs : 1;
    const isFailed = item.level === 'ERROR' || item.status === 'ERROR' || (item.statusCode && item.statusCode >= 400);
    const spanId = item.spanId || `span-${index}`;

    if (isFailed) hasError = true;
    if (duration > maxDuration) {
      maxDuration = duration;
      slowestSpan = { service: item.service, durationMs: duration, spanId };
    }

    totalDurationMs = Math.max(totalDurationMs, offsetMs + duration);

    return {
      id: spanId,
      parentSpanId: item.parentSpanId || null,
      depth: computeDepth(spanId),
      service: item.service,
      operation: item.operation || item.endpoint || `${item.method || 'HTTP'} ${item.service}`,
      method: item.method || null,
      statusCode: item.statusCode || 200,
      status: isFailed ? 'ERROR' : 'OK',
      durationMs: duration,
      offsetMs,
      timestamp: item.timestamp,
      errorType: item.errorType || null,
      message: item.message || null,
      userId: item.userId || null,
      orderId: item.orderId || null,
      source: item.source || 'structured-log',
      otelTraceId: item.otelTraceId || null
    };
  });

  return {
    traceId,
    correlationId: sorted.find(s => s.correlationId)?.correlationId || null,
    serviceCount: new Set(formattedSpans.map(s => s.service)).size,
    totalDurationMs: totalDurationMs || maxDuration || 0,
    hasError,
    slowestSpan,
    spanCount: formattedSpans.length,
    spans: formattedSpans
  };
}

function getTraceDetails(traceId) {
  const otelSpans = otelSpansMap.get(traceId) || [];
  const logSpans = getLogsByTraceId(traceId);

  // Prefer OpenTelemetry SDK spans when available, enriched with error/message fields from logs
  if (otelSpans.length > 0) {
    const enriched = otelSpans.map(span => {
      const matchingLog = logSpans.find(l => l.service === span.service && (l.spanId === span.spanId || l.level === 'ERROR'));
      return {
        ...span,
        errorType: span.errorType || matchingLog?.errorType || null,
        message: span.message || matchingLog?.message || null,
        correlationId: span.correlationId || matchingLog?.correlationId || null
      };
    });
    return buildWaterfallFromItems(traceId, enriched);
  }

  return buildWaterfallFromItems(traceId, logSpans);
}

function addAnomaly(anomaly) {
  if (!anomaly) return null;
  const doc = {
    anomalyId: anomaly.anomalyId || `anom-${Date.now()}`,
    service: anomaly.service || 'unknown-service',
    metricType: anomaly.metricType || anomaly.metric || 'ERROR_RATE',
    metric: anomaly.metric || (anomaly.metricType ? anomaly.metricType.toLowerCase() : 'error_rate'),
    metricValue: anomaly.metricValue ?? anomaly.currentValue ?? 0,
    currentValue: anomaly.currentValue ?? anomaly.metricValue ?? 0,
    rollingMean: anomaly.rollingMean ?? anomaly.baseline ?? 0,
    baseline: anomaly.baseline ?? anomaly.rollingMean ?? 0,
    rollingStdDev: anomaly.rollingStdDev ?? anomaly.standardDeviation ?? 0.1,
    standardDeviation: anomaly.standardDeviation ?? anomaly.rollingStdDev ?? 0.1,
    zScore: anomaly.zScore ?? 0,
    severity: anomaly.severity || 'MEDIUM',
    message: anomaly.message || anomaly.details || `Anomaly recorded on ${anomaly.service}`,
    details: anomaly.details || anomaly.message || '',
    unit: anomaly.unit || '%',
    detectedAt: anomaly.detectedAt || new Date().toISOString(),
    status: anomaly.status || 'ACTIVE',
    detectionMethod: anomaly.detectionMethod || 'ADAPTIVE_ZSCORE',
    detectionSource: anomaly.detectionSource || 'STATISTICAL_ENGINE',
    isSimulated: Boolean(anomaly.isSimulated),
    mlComparison: anomaly.mlComparison || null
  };

  anomalies.unshift(doc);
  if (anomalies.length > 100) anomalies.pop();
  return doc;
}

function getAnomaliesList() {
  return anomalies;
}

function getAnomalyById(id) {
  return anomalies.find(a => a.anomalyId === id) || null;
}

/**
 * Return genuine recorded 1-minute buckets (0 for empty minutes; never random fake traffic)
 */
function getTrafficTimeSeries() {
  const currentMinute = Math.floor(Date.now() / 60000);
  const result = [];

  for (let i = 14; i >= 0; i--) {
    const key = currentMinute - i;
    if (minuteBuckets.has(key)) {
      const b = minuteBuckets.get(key);
      const { latencies, ...publicFields } = b;
      result.push(publicFields);
    } else {
      const t = new Date(key * 60000);
      result.push({
        time: t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timestamp: t.toISOString(),
        totalRequests: 0,
        errors: 0,
        'login-service': 0,
        'login-service_errors': 0,
        'order-service': 0,
        'order-service_errors': 0,
        'payment-service': 0,
        'payment-service_errors': 0,
        'inventory-service': 0,
        'inventory-service_errors': 0,
        'shipping-service': 0,
        'shipping-service_errors': 0
      });
    }
  }

  return result;
}

function getLatencyTimeSeries() {
  const currentMinute = Math.floor(Date.now() / 60000);
  const series = [];

  for (let i = 14; i >= 0; i--) {
    const key = currentMinute - i;
    const bucket = minuteBuckets.get(key);
    const lats = bucket?.latencies?.length ? [...bucket.latencies].sort((a, b) => a - b) : [];
    if (lats.length > 0) {
      const avg = Math.round(lats.reduce((a, b) => a + b, 0) / lats.length);
      const p50 = lats[Math.floor(lats.length * 0.5)] || avg;
      const p95 = lats[Math.floor(lats.length * 0.95)] || p50;
      const p99 = lats[Math.floor(lats.length * 0.99)] || p95;
      series.push({
        time: bucket.time,
        avg,
        p50,
        p95,
        p99
      });
    }
  }

  return series;
}

function getServiceTelemetries() {
  const DEFAULT_SERVICES = [
    { name: 'login-service', port: 4001, type: 'Core Auth' },
    { name: 'order-service', port: 4002, type: 'Order Processing' },
    { name: 'payment-service', port: 4003, type: 'Financial Gateway' },
    { name: 'inventory-service', port: 4004, type: 'Warehouse & Stock' },
    { name: 'shipping-service', port: 4005, type: 'Fulfillment & Logistics' }
  ];

  return DEFAULT_SERVICES.map(srv => {
    const stats = serviceStats[srv.name] || { requests: 0, errors: 0, latencies: [] };
    const reqCount = stats.requests;
    const errCount = stats.errors;
    const errRate = reqCount > 0 ? parseFloat(((errCount / reqCount) * 100).toFixed(2)) : 0.0;

    const latencies = stats.latencies.length > 0 ? [...stats.latencies].sort((a, b) => a - b) : [];
    const avgLatency = latencies.length > 0
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
      : 0;
    const p95 = latencies.length > 0 ? (latencies[Math.floor(latencies.length * 0.95)] || avgLatency) : 0;
    const p99 = latencies.length > 0 ? (latencies[Math.floor(latencies.length * 0.99)] || p95) : 0;

    let status = 'HEALTHY';
    if (errRate > 10.0 || p95 > 1500) status = 'CRITICAL';
    else if (errRate > 4.0 || p95 > 400) status = 'DEGRADED';

    return {
      name: srv.name,
      port: srv.port,
      type: srv.type,
      status,
      totalRequests: reqCount,
      requestsPerSecond: parseFloat((reqCount / 60).toFixed(1)),
      errorCount: errCount,
      errorRate: errRate,
      p95LatencyMs: p95,
      p99LatencyMs: p99,
      avgLatencyMs: avgLatency,
      averageLatencyMs: avgLatency
    };
  });
}

function classifyErrorCategory(errorType = '', statusCode = 500) {
  const lower = String(errorType).toLowerCase();
  if (lower.includes('timeout') || statusCode === 504) return 'TIMEOUT';
  if (lower.includes('inventory') || statusCode === 409) return 'RESOURCE_CONFLICT';
  if (lower.includes('carrier') || statusCode === 502 || statusCode === 503) return 'DEPENDENCY_FAILURE';
  if (statusCode === 401 || statusCode === 403 || lower.includes('auth') || lower.includes('credential')) return 'AUTH_ERROR';
  return 'APPLICATION_ERROR';
}

function getErrorGroups() {
  const map = new Map();

  logs.filter(l => l.statusCode >= 400 || l.level === 'ERROR' || l.level === 'FATAL').forEach(l => {
    const errorType = l.errorType || `HTTP_${l.statusCode || 500}`;
    const fingerprint = generateErrorFingerprint(l.service, errorType, l.message);

    if (!map.has(fingerprint)) {
      const severity = (l.statusCode >= 500 || l.level === 'FATAL') ? 'CRITICAL' : (l.statusCode >= 400 ? 'HIGH' : 'MEDIUM');
      map.set(fingerprint, {
        id: `err-${Buffer.from(fingerprint).toString('base64').replace(/[^a-zA-Z0-9]/g, '').substring(0, 12)}`,
        fingerprint,
        service: l.service,
        errorType,
        category: classifyErrorCategory(errorType, l.statusCode),
        severity,
        count: 0,
        firstSeen: l.timestamp,
        lastSeen: l.timestamp,
        sampleMessage: l.message,
        stackTrace: l.stackTrace || null,
        statusCode: l.statusCode || 500,
        recentLogIds: [],
        source: 'memoryStore'
      });
    }

    const item = map.get(fingerprint);
    item.count++;
    if (new Date(l.timestamp) < new Date(item.firstSeen)) item.firstSeen = l.timestamp;
    if (new Date(l.timestamp) > new Date(item.lastSeen)) item.lastSeen = l.timestamp;
    if (!item.sampleMessage && l.message) item.sampleMessage = l.message;
    if (!item.stackTrace && l.stackTrace) item.stackTrace = l.stackTrace;
    if (l._id && item.recentLogIds.length < 5) item.recentLogIds.push(l._id);
  });

  return Array.from(map.values()).sort((a, b) => b.count - a.count);
}

module.exports = {
  addLog,
  addLogs,
  addOtelSpans,
  searchLogs,
  getLogById,
  getLogsByTraceId,
  getLogsByCorrelationId,
  getTraceDetails,
  addAnomaly,
  getAnomaliesList,
  getAnomalyById,
  getTrafficTimeSeries,
  getLatencyTimeSeries,
  getServiceTelemetries,
  getErrorGroups,
  serviceStats
};
