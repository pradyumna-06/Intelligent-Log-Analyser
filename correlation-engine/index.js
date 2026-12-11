const { Client } = require('@elastic/elasticsearch');
const Redis = require('ioredis');
const config = require('@shared/config');

const esClient = new Client({
  node: config.elasticsearch.node,
  auth: config.elasticsearch.auth,
  requestTimeout: 2000,
  maxRetries: 1
});

const redis = new Redis(config.redis.url, {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  retryStrategy(times) { return Math.min(times * 100, 3000); }
});
redis.on('error', (err) => {
  // Non-blocking connection retry
});

/**
 * Generate an error fingerprint based on service + errorType + normalized message
 */
function generateErrorFingerprint(service, errorType, message) {
  const normalizedMsg = (message || '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<UUID>')
    .replace(/ORD\d+/g, '<ORDER_ID>')
    .replace(/TXN-\d+/g, '<TXN_ID>')
    .replace(/\d+/g, '<NUM>');

  return `${service}:${errorType || 'Unknown'}:${Buffer.from(normalizedMsg.substring(0, 60)).toString('base64')}`;
}

/**
 * Perform deep cross-service correlation when investigating an anomaly
 */
async function correlateAnomalyEvidence(service, detectedAtStr, windowMinutes = 5) {
  const detectedAt = detectedAtStr ? new Date(detectedAtStr) : new Date();
  const startTime = new Date(detectedAt.getTime() - windowMinutes * 60 * 1000).toISOString();
  const endTime = new Date(detectedAt.getTime() + 1 * 60 * 1000).toISOString();

  let logs = [];
  let errorAggregations = [];
  let relatedTraces = [];
  let correlationIds = new Set();
  let affectedEndpoints = [];

  try {
    // 1. Query Elasticsearch for logs in the affected time window
    const searchResponse = await esClient.search({
      index: config.elasticsearch.index,
      size: 100,
      body: {
        query: {
          bool: {
            must: [
              { range: { timestamp: { gte: startTime, lte: endTime } } }
            ]
          }
        },
        sort: [{ timestamp: { order: 'desc' } }],
        aggs: {
          by_service: {
            terms: { field: 'service', size: 10 }
          },
          by_error_type: {
            terms: { field: 'errorType', size: 10 }
          },
          by_status: {
            terms: { field: 'statusCode', size: 10 }
          },
          avg_latency: {
            avg: { field: 'durationMs' }
          }
        }
      }
    });

    const hits = searchResponse.hits.hits || [];
    logs = hits.map(h => h._source);

    // Extract unique traces and correlation IDs
    hits.forEach(h => {
      const src = h._source;
      if (src.correlationId) correlationIds.add(src.correlationId);
      if (src.traceId && !relatedTraces.some(t => t.traceId === src.traceId)) {
        relatedTraces.push({
          traceId: src.traceId,
          correlationId: src.correlationId,
          service: src.service,
          endpoint: src.endpoint,
          statusCode: src.statusCode,
          durationMs: src.durationMs,
          timestamp: src.timestamp
        });
      }
    });

    // 2. Error Clustering & Frequency
    const errorBuckets = searchResponse.aggregations?.by_error_type?.buckets || [];
    errorAggregations = errorBuckets.map(b => ({
      errorType: b.key,
      count: b.doc_count
    }));

  } catch (esErr) {
    console.warn('[CorrelationEngine] ES query error:', esErr.message);
  }

  // 3. Synthesize Supporting Evidence & Possible Causes
  const possibleCauses = [];
  const supportingEvidence = [];
  const verificationSteps = [];

  const serviceLogs = logs.filter(l => l.service === service);
  const errorLogs = logs.filter(l => l.level === 'ERROR' || (l.statusCode && l.statusCode >= 500));
  const timeouts = logs.filter(l => l.errorType?.includes('Timeout') || l.durationMs > 1500);

  if (timeouts.length > 0) {
    possibleCauses.push(`High probability of downstream gateway timeout or network saturation in ${service}.`);
    supportingEvidence.push(`${timeouts.length} requests exceeded 1500ms threshold (P95 latency spike).`);
    verificationSteps.push(`Check network connectivity and response times of downstream 3rd party providers for ${service}.`);
  }

  if (errorLogs.length > 0) {
    const topError = errorAggregations[0]?.errorType || 'InternalServerError';
    possibleCauses.push(`Concentration of ${topError} exceptions observed across active requests.`);
    supportingEvidence.push(`${errorLogs.length} error events recorded during the ${windowMinutes}-minute anomaly window.`);
    verificationSteps.push(`Review application stack traces for '${topError}' and verify recent code deployments.`);
  }

  // Cross-service ripple effect check
  const downstreamServices = [...new Set(logs.filter(l => l.service !== service).map(l => l.service))];
  if (downstreamServices.length > 0) {
    supportingEvidence.push(`Cascade effects detected impacting associated services: ${downstreamServices.join(', ')}.`);
    verificationSteps.push(`Verify upstream client circuit-breakers (e.g. order-service) are preventing cascading thread pool exhaustion.`);
  }

  if (possibleCauses.length === 0) {
    possibleCauses.push(`Transient resource contention or statistical variance on ${service}.`);
    supportingEvidence.push(`Metric deviated beyond Z-Score statistical threshold.`);
    verificationSteps.push(`Continue monitoring metrics and review CPU/Memory utilization graphs.`);
  }

  return {
    service,
    anomalyWindow: { startTime, endTime },
    possibleCauses,
    supportingEvidence,
    verificationSteps,
    relatedTraces: relatedTraces.slice(0, 10),
    affectedCorrelationIds: Array.from(correlationIds).slice(0, 15),
    errorClusters: errorAggregations,
    sampleLogs: serviceLogs.slice(0, 10)
  };
}

/**
 * Aggregate error groups across the entire system
 */
async function getErrorGroups() {
  try {
    const res = await esClient.search({
      index: config.elasticsearch.index,
      size: 0,
      body: {
        query: {
          bool: {
            must: [
              { range: { statusCode: { gte: 400 } } }
            ]
          }
        },
        aggs: {
          by_service: {
            terms: { field: 'service', size: 20 },
            aggs: {
              by_error_type: {
                terms: { field: 'errorType', size: 10 },
                aggs: {
                  first_seen: { min: { field: 'timestamp' } },
                  last_seen: { max: { field: 'timestamp' } },
                  sample_log: {
                    top_hits: { size: 1, sort: [{ timestamp: { order: 'desc' } }] }
                  }
                }
              }
            }
          }
        }
      }
    });

    const groups = [];
    const serviceBuckets = res.aggregations?.by_service?.buckets || [];

    serviceBuckets.forEach(sBucket => {
      const errorBuckets = sBucket.by_error_type?.buckets || [];
      errorBuckets.forEach(eBucket => {
        const sample = eBucket.sample_log?.hits?.hits?.[0]?._source || {};
        groups.push({
          id: `err-${Buffer.from(`${sBucket.key}-${eBucket.key}`).toString('base64').substring(0, 12)}`,
          service: sBucket.key,
          errorType: eBucket.key,
          count: eBucket.doc_count,
          firstSeen: eBucket.first_seen?.value_as_string || new Date().toISOString(),
          lastSeen: eBucket.last_seen?.value_as_string || new Date().toISOString(),
          sampleMessage: sample.message || 'No message available',
          stackTrace: sample.stackTrace || null,
          statusCode: sample.statusCode || 500
        });
      });
    });

    return groups;
  } catch (err) {
    return [];
  }
}

const { computeShapRCA } = require('./shapExplainer');
const {
  PropagationAnalyzer,
  propagationAnalyzer,
  STATIC_TOPOLOGY,
  SERVICE_METADATA
} = require('./propagationAnalyzer');

module.exports = {
  correlateAnomalyEvidence,
  getErrorGroups,
  generateErrorFingerprint,
  computeShapRCA,
  PropagationAnalyzer,
  propagationAnalyzer,
  STATIC_TOPOLOGY,
  SERVICE_METADATA
};

