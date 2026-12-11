const { Client } = require('@elastic/elasticsearch');
const config = require('@shared/config');
const memoryStore = require('../memoryStore');
const esAvailability = require('../utils/esAvailability');

const esClient = new Client({
  node: config.elasticsearch.node,
  auth: config.elasticsearch.auth,
  requestTimeout: 400,
  maxRetries: 0
});

/**
 * Ingest OpenTelemetry SDK spans forwarded by instrumented microservices
 * POST /api/traces/ingest
 */
async function ingestOtelSpans(req, res) {
  try {
    const rawSpans = Array.isArray(req.body) ? req.body : [req.body];
    const count = memoryStore.addOtelSpans(rawSpans);
    res.status(200).json({ success: true, ingestedSpans: count });
  } catch (err) {
    res.status(400).json({ error: 'Span ingestion failed', details: err.message });
  }
}

/**
 * Reconstructs a full distributed trace waterfall from OTel spans & ES/memoryStore logs
 * GET /api/traces/:traceId
 */
async function getTraceDetails(req, res) {
  try {
    const { traceId } = req.params;

    // 1. Check OTel spans + memoryStore first (supports real OpenTelemetry spans)
    const memTrace = memoryStore.getTraceDetails(traceId);

    // 2. Also query Elasticsearch for complete indexed log spans across services
    if (esAvailability.shouldTryEs()) {
      try {
        const esResponse = await esClient.search({
        index: config.elasticsearch.index,
        size: 100,
        body: {
          query: {
            bool: {
              should: [
                { term: { traceId } },
                { term: { otelTraceId: traceId } }
              ],
              minimum_should_match: 1
            }
          },
          sort: [{ timestamp: { order: 'asc' } }]
        }
      });

      const hits = esResponse.hits.hits.map(h => ({ _id: h._id, ...h._source }));
      if (hits.length > 0 && (!memTrace || hits.length > memTrace.spanCount)) {
        const esTrace = memoryStore.getTraceDetails(traceId) || require('../memoryStore');
        const firstTimestamp = new Date(hits[0].timestamp).getTime();
        let totalDurationMs = 0;
        let slowestSpan = null;
        let maxDuration = -1;
        let hasError = false;

        const parentLookup = new Map();
        hits.forEach((h, i) => parentLookup.set(h.spanId || `span-${i}`, h.parentSpanId || null));
        const depthOf = (id) => {
          let d = 0; let c = id; const seen = new Set();
          while (c && parentLookup.get(c) && !seen.has(c) && d < 10) {
            seen.add(c);
            const p = parentLookup.get(c);
            if (parentLookup.has(p)) { d++; c = p; } else break;
          }
          return d;
        };

        const spans = hits.map((item, index) => {
          const itemTime = new Date(item.timestamp).getTime();
          const offsetMs = Math.max(0, itemTime - firstTimestamp);
          const duration = typeof item.durationMs === 'number' ? item.durationMs : 1;
          const isFailed = item.level === 'ERROR' || (item.statusCode && item.statusCode >= 400);
          const id = item.spanId || `span-${index}`;

          if (isFailed) hasError = true;
          if (duration > maxDuration) {
            maxDuration = duration;
            slowestSpan = { service: item.service, durationMs: duration, spanId: id };
          }
          totalDurationMs = Math.max(totalDurationMs, offsetMs + duration);

          return {
            id,
            parentSpanId: item.parentSpanId || null,
            depth: depthOf(id),
            service: item.service,
            operation: item.endpoint || `${item.method || 'HTTP'} ${item.service}`,
            method: item.method,
            statusCode: item.statusCode || 200,
            status: isFailed ? 'ERROR' : 'OK',
            durationMs: duration,
            offsetMs,
            timestamp: item.timestamp,
            errorType: item.errorType,
            message: item.message,
            userId: item.userId,
            orderId: item.orderId,
            source: 'elasticsearch'
          };
        });

        return res.json({
          traceId,
          correlationId: hits[0].correlationId || null,
          serviceCount: new Set(spans.map(s => s.service)).size,
          totalDurationMs: totalDurationMs || maxDuration || 0,
          hasError,
          slowestSpan,
          spanCount: spans.length,
          spans
        });
      }
      esAvailability.markEsUp();
    } catch (esErr) {
      esAvailability.markEsDown();
    }
    }

    if (memTrace) {
      return res.json(memTrace);
    }

    res.status(404).json({ error: 'Trace not found', traceId });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve trace', details: err.message });
  }
}

/**
 * Get trace by correlation ID
 * GET /api/traces/correlation/:correlationId
 */
async function getTraceByCorrelationId(req, res) {
  try {
    const { correlationId } = req.params;

    try {
      const esResponse = await esClient.search({
        index: config.elasticsearch.index,
        size: 1,
        body: { query: { term: { correlationId } } }
      });

      if (esResponse.hits.hits.length > 0) {
        const traceId = esResponse.hits.hits[0]._source.traceId;
        return getTraceDetails({ params: { traceId } }, res);
      }
    } catch (e) {}

    const logs = memoryStore.getLogsByCorrelationId(correlationId);
    if (logs.length > 0 && logs[0].traceId) {
      return getTraceDetails({ params: { traceId: logs[0].traceId } }, res);
    }

    res.status(404).json({ error: 'Trace not found for correlation ID', correlationId });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve trace', details: err.message });
  }
}

module.exports = {
  ingestOtelSpans,
  getTraceDetails,
  getTraceByCorrelationId
};
