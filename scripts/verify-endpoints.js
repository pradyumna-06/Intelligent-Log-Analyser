const axios = require('axios');

const endpoints = [
  '/api/analytics/overview',
  '/api/analytics/traffic?window=1h',
  '/api/analytics/latency',
  '/api/analytics/errors',
  '/api/services',
  '/api/logs/search',
  '/api/anomalies',
  '/api/alerts',
  '/api/alerts/rules',
  '/api/webhooks',
  '/api/webhooks/deliveries',
  '/api/baselines',
  '/api/propagation/graph',
  '/api/propagation/analysis',
  '/api/anomalies/multi-signal',
  '/api/investigation/config'
];

async function verify() {
  console.log('Testing all API Gateway endpoints from React Frontend perspective...\n');
  for (const ep of endpoints) {
    try {
      const res = await axios.get(`http://localhost:5000${ep}`, { timeout: 4000 });
      console.log(`✅ [${res.status}] ${ep}`);
    } catch (err) {
      console.error(`❌ [${err.response ? err.response.status : 'ERR'}] ${ep} - ${err.message}`);
    }
  }
}

verify();
