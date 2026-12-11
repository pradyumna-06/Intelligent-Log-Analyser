const { Kafka, logLevel } = require('kafkajs');
const { Client } = require('@elastic/elasticsearch');
const Redis = require('ioredis');
const config = require('@shared/config');
const { validateLog, normalizeLog } = require('@shared/schemas');

console.log('====================================================');
console.log('  Starting Log Collector & Elasticsearch Ingestion');
console.log('====================================================');

// Connect to Elasticsearch
const esClient = new Client({
  node: config.elasticsearch.node,
  auth: config.elasticsearch.auth
});

// Connect to Redis
const redis = new Redis(config.redis.url, {
  retryStrategy(times) {
    return Math.min(times * 100, 3000);
  }
});

redis.on('connect', () => console.log('[Redis] Connected to Redis server'));
redis.on('error', (err) => console.warn('[Redis] Connection error:', err.message));

// Log Batch Queue for Elasticsearch Bulk indexing
let logBatch = [];
const BATCH_SIZE = 50;
const FLUSH_INTERVAL_MS = 500;

// Setup Kafka Consumer
const kafka = new Kafka({
  clientId: 'log-collector-service',
  brokers: config.kafka.brokers,
  logLevel: logLevel.ERROR,
  retry: {
    initialRetryTime: 300,
    retries: 10
  }
});

const consumer = kafka.consumer({ groupId: 'log-collector-group' });

async function processLogBatch() {
  if (logBatch.length === 0) return;

  const currentBatch = [...logBatch];
  logBatch = [];

  try {
    // Elasticsearch Bulk Body format: [{ index: { _index: 'application-logs' } }, doc, ...]
    const operations = currentBatch.flatMap(doc => [
      { index: { _index: config.elasticsearch.index } },
      doc
    ]);

    const bulkResponse = await esClient.bulk({ refresh: true, operations });

    if (bulkResponse.errors) {
      const erroredDocuments = [];
      bulkResponse.items.forEach((action, i) => {
        const operation = Object.keys(action)[0];
        if (action[operation].error) {
          erroredDocuments.push({
            status: action[operation].status,
            error: action[operation].error,
            doc: currentBatch[i]
          });
        }
      });
      console.warn(`[LogCollector] Bulk indexed ${currentBatch.length} docs with ${erroredDocuments.length} errors.`);
    } else {
      console.log(`[LogCollector] Successfully bulk-indexed ${currentBatch.length} logs to Elasticsearch index '${config.elasticsearch.index}'.`);
    }
  } catch (err) {
    console.error(`[LogCollector] Elasticsearch bulk insert failed: ${err.message}`);
    // Re-queue up to 100 to avoid catastrophic data loss
    logBatch = [...currentBatch.slice(-50), ...logBatch].slice(-200);
  }
}

// Flush batch timer
setInterval(processLogBatch, FLUSH_INTERVAL_MS).unref();

/**
 * Update Redis Real-Time metrics for the service (Section 10)
 */
async function updateRedisMetrics(log) {
  try {
    const service = log.service || 'unknown-service';
    const now = Date.now();
    const minuteBucket = Math.floor(now / 60000); // 1-minute window bucket
    const isError = log.level === 'ERROR' || log.level === 'FATAL' || (log.statusCode && log.statusCode >= 500);

    const pipeline = redis.pipeline();

    // 1. Total & error counters
    pipeline.hincrby(`metrics:${service}:${minuteBucket}`, 'totalRequests', 1);
    if (isError) {
      pipeline.hincrby(`metrics:${service}:${minuteBucket}`, 'errorCount', 1);
      pipeline.hincrby(`errors:${service}`, log.errorType || 'UnknownError', 1);
    }

    // Set expiry on 1-minute bucket (keep 60 minutes)
    pipeline.expire(`metrics:${service}:${minuteBucket}`, 3600);

    // 2. Latency metrics if available
    if (log.durationMs !== null && log.durationMs !== undefined) {
      pipeline.rpush(`latencies:${service}:${minuteBucket}`, log.durationMs);
      pipeline.ltrim(`latencies:${service}:${minuteBucket}`, -500, -1); // keep last 500 per minute
      pipeline.expire(`latencies:${service}:${minuteBucket}`, 3600);
    }

    // 3. Global service registry
    pipeline.sadd('registered_services', service);
    pipeline.hset(`service_health:${service}`, {
      lastSeen: new Date().toISOString(),
      status: isError ? 'DEGRADED' : 'HEALTHY'
    });

    await pipeline.exec();
  } catch (e) {
    // Non-blocking Redis metric update error
  }
}

async function start() {
  try {
    await consumer.connect();
    console.log(`[LogCollector] Connected to Kafka brokers: ${config.kafka.brokers.join(',')}`);

    await consumer.subscribe({
      topic: config.kafka.topics.logs,
      fromBeginning: false
    });

    console.log(`[LogCollector] Subscribed to topic '${config.kafka.topics.logs}'. Waiting for messages...`);

    await consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        try {
          const rawString = message.value.toString();
          let parsed;
          try {
            parsed = JSON.parse(rawString);
          } catch (e) {
            console.warn(`[LogCollector] Dropping malformed non-JSON log: ${rawString.substring(0, 100)}`);
            return;
          }

          const validation = validateLog(parsed);
          if (!validation.isValid) {
            console.warn(`[LogCollector] Log validation warnings: ${validation.errors.join(', ')}`);
          }

          const normalized = normalizeLog(parsed);
          normalized.receivedAt = new Date().toISOString();

          // Push to Elasticsearch bulk batch
          logBatch.push(normalized);
          if (logBatch.length >= BATCH_SIZE) {
            await processLogBatch();
          }

          // Update Redis live stats
          await updateRedisMetrics(normalized);

        } catch (err) {
          console.error('[LogCollector] Error processing message:', err.message);
        }
      }
    });

  } catch (err) {
    console.error('[LogCollector] Kafka consumer failure:', err.message);
    setTimeout(start, 5000);
  }
}

start();

process.on('SIGINT', async () => {
  console.log('\n[LogCollector] Shutting down...');
  await processLogBatch();
  await consumer.disconnect();
  redis.disconnect();
  process.exit(0);
});
