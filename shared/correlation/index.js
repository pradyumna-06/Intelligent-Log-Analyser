const { AsyncLocalStorage } = require('async_hooks');
const { v4: uuidv4 } = require('uuid');
const otel = require('@shared/otel');

const correlationStorage = new AsyncLocalStorage();

function generateCorrelationId() {
  return `req-${uuidv4().substring(0, 8)}`;
}

function generateTraceId() {
  return `trace-${uuidv4().replace(/-/g, '').substring(0, 16)}`;
}

function generateSpanId() {
  return `span-${uuidv4().replace(/-/g, '').substring(0, 12)}`;
}

/**
 * Extract 32-char traceId from W3C traceparent header (`00-<traceId>-<spanId>-<flags>`)
 */
function parseTraceparent(header) {
  if (!header || typeof header !== 'string') return null;
  const parts = header.trim().split('-');
  if (parts.length === 4 && parts[1].length === 32) {
    return { otelTraceId: parts[1], parentOtelSpanId: parts[2] };
  }
  return null;
}

/**
 * Express middleware capturing W3C OpenTelemetry traceparent + app correlation IDs
 */
function correlationMiddleware(req, res, next) {
  const otelCtx = otel.getActiveOtelSpanContext();
  const parsedTp = parseTraceparent(req.headers['traceparent']);

  const correlationId = req.headers['x-correlation-id'] || generateCorrelationId();
  const otelTraceId = otelCtx?.otelTraceId || parsedTp?.otelTraceId || null;
  const traceId = req.headers['x-trace-id'] || otelTraceId || generateTraceId();
  const parentSpanId = req.headers['x-span-id'] || parsedTp?.parentOtelSpanId || null;
  const spanId = otelCtx?.otelSpanId || generateSpanId();

  // Annotate active OpenTelemetry span so exported spans preserve correlationId & traceId
  otel.annotateActiveSpan({
    'app.correlation_id': correlationId,
    'app.trace_id': traceId,
    'app.user_id': req.headers['x-user-id'] || req.body?.userId || undefined,
    'app.order_id': req.headers['x-order-id'] || req.body?.orderId || undefined
  });

  res.setHeader('x-correlation-id', correlationId);
  res.setHeader('x-trace-id', traceId);
  res.setHeader('x-span-id', spanId);
  if (otelTraceId) {
    res.setHeader('x-otel-trace-id', otelTraceId);
  }

  const context = {
    correlationId,
    traceId,
    otelTraceId,
    spanId,
    parentSpanId,
    userId: req.headers['x-user-id'] || req.query.userId || (req.body && req.body.userId) || null,
    orderId: req.headers['x-order-id'] || req.query.orderId || (req.body && req.body.orderId) || null,
    startTime: Date.now()
  };

  req.correlationContext = context;

  correlationStorage.run(context, () => {
    next();
  });
}

function getCorrelationContext() {
  return correlationStorage.getStore() || {};
}

function getDownstreamHeaders(extraHeaders = {}) {
  const context = getCorrelationContext();
  return {
    'x-correlation-id': context.correlationId || generateCorrelationId(),
    'x-trace-id': context.traceId || generateTraceId(),
    'x-span-id': context.spanId || generateSpanId(),
    'x-parent-span-id': context.spanId || null,
    'x-user-id': context.userId || '',
    'x-order-id': context.orderId || '',
    ...extraHeaders
  };
}

module.exports = {
  correlationMiddleware,
  getCorrelationContext,
  getDownstreamHeaders,
  generateCorrelationId,
  generateTraceId,
  generateSpanId,
  parseTraceparent,
  correlationStorage
};
