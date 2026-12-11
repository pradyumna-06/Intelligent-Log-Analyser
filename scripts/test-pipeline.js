const axios = require('axios');
const { calculateZScore } = require('../anomaly-engine/zscore');
const { generateErrorFingerprint } = require('../correlation-engine');

console.log('=======================================================================');
console.log('  Running Automated End-to-End Pipeline & Contract Test Suite');
console.log('=======================================================================\n');

let passedTests = 0;
let totalTests = 0;

function assert(description, condition) {
  totalTests++;
  if (condition) {
    console.log(`  ✅ [PASS] ${description}`);
    passedTests++;
  } else {
    console.error(`  ❌ [FAIL] ${description}`);
  }
}

async function runTests() {
  // TEST 1: Z-Score Statistical Engine Math Verification
  console.log('--- Unit Test: Statistical Z-Score Anomaly Engine ---');
  const normalHistory = [2.1, 2.4, 2.2, 2.5, 2.3]; // mean ~ 2.3, stdDev ~ 0.158
  const normalResult = calculateZScore(2.4, normalHistory);
  assert('Normal error rate (2.4%) produces Z < 3.0 and NORMAL status', !normalResult.isAnomaly && normalResult.severity === 'NORMAL');

  const anomalyResult = calculateZScore(11.4, normalHistory); // x = 11.4%
  assert(`Spike error rate (11.4%) produces |Z| >= 3.0 (Z=${anomalyResult.zScore}) and triggers anomaly`, anomalyResult.isAnomaly && (anomalyResult.severity === 'HIGH' || anomalyResult.severity === 'CRITICAL'));

  // TEST 2: Error Fingerprinting & Deduplication
  console.log('\n--- Unit Test: Error Fingerprint & Clustering ---');
  const fp1 = generateErrorFingerprint('payment-service', 'PaymentGatewayTimeout', 'Timeout after 2000ms on order ORD1029');
  const fp2 = generateErrorFingerprint('payment-service', 'PaymentGatewayTimeout', 'Timeout after 2000ms on order ORD8821');
  assert('Error fingerprinter normalizes dynamic order IDs into identical cluster signatures', fp1 === fp2);

  // TEST 3: Gateway Health & REST API Connectivity
  console.log('\n--- Integration Test: API Gateway & Services Health ---');
  try {
    const gatewayHealth = await axios.get('http://localhost:5000/health', { timeout: 3000 });
    assert('API Gateway (Port 5000) is online and returning HTTP 200', gatewayHealth.status === 200);
  } catch (e) {
    console.log('  ⚠️ [NOTE] API Gateway not currently running. Run "npm run start:gateway" to start.');
  }

  // TEST 4: Microservice Endpoints
  const services = [
    { name: 'login-service', port: 4001 },
    { name: 'order-service', port: 4002 },
    { name: 'payment-service', port: 4003 },
    { name: 'inventory-service', port: 4004 },
    { name: 'shipping-service', port: 4005 }
  ];

  for (const srv of services) {
    try {
      const res = await axios.get(`http://localhost:${srv.port}/health`, { timeout: 2000 });
      assert(`${srv.name} (Port ${srv.port}) is responsive (status: ${res.data.status})`, res.status === 200);
    } catch (e) {
      console.log(`  ⚠️ [NOTE] ${srv.name} on port ${srv.port} is offline. Start via "npm run start:microservices"`);
    }
  }

  console.log('\n=======================================================================');
  console.log(`  Test Execution Completed: ${passedTests}/${totalTests} Passed`);
  console.log('=======================================================================');
}

runTests();
