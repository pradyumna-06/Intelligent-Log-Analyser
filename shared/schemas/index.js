/**
 * Validate and normalize log schema
 */
function validateLog(log) {
  const errors = [];
  
  if (!log.timestamp) {
    errors.push('Missing timestamp');
  }
  if (!log.service) {
    errors.push('Missing service name');
  }
  if (!log.level) {
    errors.push('Missing log level');
  }
  if (!log.message) {
    errors.push('Missing message');
  }

  const validLevels = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'];
  if (log.level && !validLevels.includes(log.level.toUpperCase())) {
    errors.push(`Invalid log level: ${log.level}`);
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Normalizes log object ensuring all expected Elasticsearch fields exist
 */
function normalizeLog(rawLog) {
  const now = new Date().toISOString();
  return {
    timestamp: rawLog.timestamp || now,
    receivedAt: rawLog.receivedAt || now,
    level: (rawLog.level || 'INFO').toUpperCase(),
    service: rawLog.service || 'unknown-service',
    environment: rawLog.environment || 'development',
    message: String(rawLog.message || ''),
    userId: rawLog.userId || null,
    orderId: rawLog.orderId || null,
    correlationId: rawLog.correlationId || null,
    traceId: rawLog.traceId || null,
    spanId: rawLog.spanId || null,
    parentSpanId: rawLog.parentSpanId || null,
    endpoint: rawLog.endpoint || null,
    method: rawLog.method || null,
    statusCode: typeof rawLog.statusCode === 'number' ? rawLog.statusCode : null,
    errorType: rawLog.errorType || null,
    stackTrace: rawLog.stackTrace || null,
    durationMs: typeof rawLog.durationMs === 'number' ? Math.round(rawLog.durationMs) : null,
    metadata: rawLog.metadata || {}
  };
}

module.exports = {
  validateLog,
  normalizeLog
};
