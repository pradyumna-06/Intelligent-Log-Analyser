const { Client } = require('@elastic/elasticsearch');
const config = require('../shared/config');

async function initElasticsearch() {
  const client = new Client({
    node: config.elasticsearch.node,
    auth: config.elasticsearch.auth
  });

  const indexName = config.elasticsearch.index;

  console.log(`[ES-Init] Connecting to Elasticsearch at ${config.elasticsearch.node}...`);

  try {
    const exists = await client.indices.exists({ index: indexName });
    if (exists) {
      console.log(`[ES-Init] Index '${indexName}' already exists.`);
      return;
    }

    console.log(`[ES-Init] Creating index '${indexName}' with schema mappings...`);
    await client.indices.create({
      index: indexName,
      body: {
        settings: {
          number_of_shards: 1,
          number_of_replicas: 0,
          refresh_interval: '1s'
        },
        mappings: {
          properties: {
            timestamp: { type: 'date' },
            receivedAt: { type: 'date' },
            service: { type: 'keyword' },
            level: { type: 'keyword' },
            message: { 
              type: 'text',
              fields: {
                keyword: { type: 'keyword', ignore_above: 256 }
              }
            },
            traceId: { type: 'keyword' },
            spanId: { type: 'keyword' },
            parentSpanId: { type: 'keyword' },
            correlationId: { type: 'keyword' },
            userId: { type: 'keyword' },
            orderId: { type: 'keyword' },
            endpoint: { type: 'keyword' },
            method: { type: 'keyword' },
            statusCode: { type: 'integer' },
            durationMs: { type: 'integer' },
            errorType: { type: 'keyword' },
            stackTrace: { type: 'text' },
            environment: { type: 'keyword' },
            metadata: { type: 'object', dynamic: true }
          }
        }
      }
    });

    console.log(`[ES-Init] Successfully created index '${indexName}'!`);
  } catch (err) {
    console.error(`[ES-Init] Failed to initialize index: ${err.message}`);
  }
}

if (require.main === module) {
  initElasticsearch();
}

module.exports = { initElasticsearch };
