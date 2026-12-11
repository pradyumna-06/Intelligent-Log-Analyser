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
 * Search logs with dynamic filters and pagination
 * GET /api/logs/search
 */
async function searchLogs(req, res) {
  try {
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
      from = 0,
      size = 50,
      startTime,
      endTime
    } = req.query;

    const mustClauses = [];

    if (service) mustClauses.push({ term: { service } });
    if (level) mustClauses.push({ term: { level: level.toUpperCase() } });
    if (traceId) mustClauses.push({ term: { traceId } });
    if (spanId) mustClauses.push({ term: { spanId } });
    if (correlationId) mustClauses.push({ term: { correlationId } });
    if (orderId) mustClauses.push({ term: { orderId } });
    if (userId) mustClauses.push({ term: { userId } });
    if (errorType) mustClauses.push({ term: { errorType } });

    if (q) {
      mustClauses.push({
        multi_match: {
          query: q,
          fields: ['message^2', 'errorType', 'stackTrace', 'endpoint']
        }
      });
    }

    if (startTime || endTime) {
      const range = {};
      if (startTime) range.gte = startTime;
      if (endTime) range.lte = endTime;
      mustClauses.push({ range: { timestamp: range } });
    }

    const query = mustClauses.length > 0 ? { bool: { must: mustClauses } } : { match_all: {} };

    if (esAvailability.shouldTryEs()) {
      const esResponse = await esClient.search({
        index: config.elasticsearch.index,
        from: parseInt(from, 10),
        size: parseInt(size, 10),
        body: {
          query,
          sort: [{ timestamp: { order: 'desc' } }]
        }
      });
      esAvailability.markEsUp();

      const total = typeof esResponse.hits.total === 'object' ? esResponse.hits.total.value : esResponse.hits.total;
      const logs = esResponse.hits.hits.map(hit => ({
        _id: hit._id,
        ...hit._source
      }));

      if (logs.length > 0) {
        return res.json({
          total,
          from: parseInt(from, 10),
          size: parseInt(size, 10),
          logs
        });
      }
    }
  } catch (err) {
    esAvailability.markEsDown();
    // Fallback to memoryStore
  }

  // Resilient fallback to memoryStore
  const memResult = memoryStore.searchLogs(req.query);
  res.json(memResult);
}

/**
 * Get single log by ID
 * GET /api/logs/:id
 */
async function getLogById(req, res) {
  try {
    const { id } = req.params;
    const hit = await esClient.get({
      index: config.elasticsearch.index,
      id
    });

    return res.json({ _id: hit._id, ...hit._source });
  } catch (err) {
    const log = memoryStore.getLogById(req.params.id);
    if (log) return res.json(log);
    res.status(404).json({ error: 'Log document not found', id: req.params.id });
  }
}

/**
 * Get all logs for a given traceId
 * GET /api/logs/trace/:traceId
 */
async function getLogsByTraceId(req, res) {
  try {
    const { traceId } = req.params;
    const esResponse = await esClient.search({
      index: config.elasticsearch.index,
      size: 100,
      body: {
        query: { term: { traceId } },
        sort: [{ timestamp: { order: 'asc' } }]
      }
    });

    const logs = esResponse.hits.hits.map(h => ({ _id: h._id, ...h._source }));
    if (logs.length > 0) {
      return res.json({ traceId, total: logs.length, logs });
    }
  } catch (err) {}

  const memLogs = memoryStore.getLogsByTraceId(req.params.traceId);
  res.json({ traceId: req.params.traceId, total: memLogs.length, logs: memLogs });
}

/**
 * Get all logs for a given correlationId
 * GET /api/logs/correlation/:correlationId
 */
async function getLogsByCorrelationId(req, res) {
  try {
    const { correlationId } = req.params;
    const esResponse = await esClient.search({
      index: config.elasticsearch.index,
      size: 100,
      body: {
        query: { term: { correlationId } },
        sort: [{ timestamp: { order: 'asc' } }]
      }
    });

    const logs = esResponse.hits.hits.map(h => ({ _id: h._id, ...h._source }));
    if (logs.length > 0) {
      return res.json({ correlationId, total: logs.length, logs });
    }
  } catch (err) {}

  const memLogs = memoryStore.getLogsByCorrelationId(req.params.correlationId);
  res.json({ correlationId: req.params.correlationId, total: memLogs.length, logs: memLogs });
}

/**
 * Direct HTTP Ingestion API for external services and load simulation
 * POST /api/logs/ingest
 */
async function ingestLogs(req, res) {
  try {
    const rawData = Array.isArray(req.body) ? req.body : [req.body];
    const { normalizeLog } = require('@shared/schemas');

    const normalizedLogs = rawData.map(item => normalizeLog(item));

    // Save to memory store immediately
    memoryStore.addLogs(normalizedLogs);

    // Asynchronously try Elasticsearch bulk indexing
    try {
      const operations = normalizedLogs.flatMap(doc => [
        { index: { _index: config.elasticsearch.index } },
        doc
      ]);
      esClient.bulk({ refresh: false, operations }).catch(() => {});
    } catch (e) {}

    res.status(200).json({
      success: true,
      ingested: normalizedLogs.length,
      message: `Successfully ingested ${normalizedLogs.length} logs`
    });
  } catch (err) {
    res.status(400).json({ error: 'Ingestion failed', details: err.message });
  }
}

module.exports = {
  searchLogs,
  getLogById,
  getLogsByTraceId,
  getLogsByCorrelationId,
  ingestLogs
};
