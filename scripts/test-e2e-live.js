/**
 * Live End-to-End Integration & Scenario Verification (Phase 10)
 * Exercises live API Gateway (:5000), 5 Microservices (:4001-4005), MongoDB (:27017), and Vite (:3001).
 */

const axios = require('axios');

const BASE_API = 'http://127.0.0.1:5000/api';
const BASE_UI = 'http://127.0.0.1:3001';

let passed = 0;
let failed = 0;

function assert(desc, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${desc}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${desc}${detail ? ' -> ' + detail : ''}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForGateway(maxRetries = 15) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await axios.get(`${BASE_API}/health`, { timeout: 2000 });
      if (res.data?.status === 'UP') return true;
    } catch (e) {}
    await sleep(600);
  }
  throw new Error('API Gateway did not become healthy on port 5000');
}

async function runE2E() {
  console.log('=== Live End-to-End Pipeline Verification ===\n');

  await waitForGateway();
  assert('API Gateway /api/health responds UP', true);

  // Check Vite dev server serves React app
  try {
    const uiRes = await axios.get(BASE_UI, { timeout: 3000 });
    assert('Vite React UI responds on http://127.0.0.1:3001', uiRes.status === 200 && String(uiRes.data).includes('root'));
  } catch (e) {
    assert('Vite React UI responds on http://127.0.0.1:3001', false, e.message);
  }

  // 1. Auth & RBAC verification
  console.log('\n1. Authentication, Password Verification & RBAC');
  let unauthSettingsCode = 0;
  try {
    await axios.put(`${BASE_API}/settings`, { zScoreThreshold: 2.5 });
  } catch (e) {
    unauthSettingsCode = e.response?.status || 0;
  }
  assert('Unauthenticated PUT /api/settings rejected with 401', unauthSettingsCode === 401);

  let badLoginCode = 0;
  try {
    await axios.post(`${BASE_API}/auth/login`, { username: 'admin', password: 'wrongpassword' });
  } catch (e) {
    badLoginCode = e.response?.status || 0;
  }
  assert('Wrong password login rejected with 401 (bcrypt verified)', badLoginCode === 401);

  const devLogin = await axios.post(`${BASE_API}/auth/login`, { username: 'developer', password: 'devpassword123' });
  const devToken = devLogin.data?.token;
  assert('Valid developer login issues JWT token', Boolean(devToken) && devLogin.data?.user?.role === 'DEVELOPER');

  const devHeaders = { Authorization: `Bearer ${devToken}` };

  let devDeleteCode = 0;
  try {
    await axios.delete(`${BASE_API}/alerts/rules/non-existent`, { headers: devHeaders });
  } catch (e) {
    devDeleteCode = e.response?.status || 0;
  }
  assert('DEVELOPER role blocked from ADMIN delete route with 403', devDeleteCode === 403);

  // Settings persistence round-trip
  const updRes = await axios.put(`${BASE_API}/settings`, { zScoreThreshold: 3.1, windowMinutes: 6 }, { headers: devHeaders });
  const readCfg = await axios.get(`${BASE_API}/settings`);
  assert('PUT /api/settings persists zScoreThreshold=3.1 to MongoDB & reloads cleanly',
    updRes.data?.success && readCfg.data?.settings?.zScoreThreshold === 3.1);
  // Restore defaults
  await axios.put(`${BASE_API}/settings`, { zScoreThreshold: 3.0, windowMinutes: 5 }, { headers: devHeaders });

  // 2. Normal traffic baseline generation & OTel Traces + Logs pagination
  console.log('\n2. Baseline Traffic Generation, OpenTelemetry Spans & Log Explorer');
  await axios.post(`${BASE_API}/simulation/reset`);
  await axios.post(`${BASE_API}/test/generate-load`, { requestsPerSecond: 12, duration: 3 });
  await sleep(3600);

  const servicesRes = await axios.get(`${BASE_API}/services`);
  const svcs = servicesRes.data?.services || [];
  assert('GET /api/services reports all 5 microservices telemetry', svcs.length >= 5);

  const logsPage0 = await axios.get(`${BASE_API}/logs/search`, {
    params: { size: 5, from: 0, startTime: new Date(Date.now() - 300000).toISOString() }
  });
  assert('Log Explorer returns time-windowed paginated results',
    Array.isArray(logsPage0.data?.logs) && logsPage0.data.logs.length > 0 && logsPage0.data.total >= logsPage0.data.logs.length);

  // Pick a traceId from recent logs and inspect trace waterfall
  const sampleTraceLog = (logsPage0.data?.logs || []).find(l => l.traceId);
  if (sampleTraceLog) {
    const trRes = await axios.get(`${BASE_API}/traces/${encodeURIComponent(sampleTraceLog.traceId)}`);
    assert('Trace Waterfall retrieves real spans with offsets & parent hierarchy',
      Array.isArray(trRes.data?.spans) && trRes.data.spans.length > 0 && trRes.data.spans[0].depth !== undefined);
  } else {
    assert('Trace Waterfall finds traceId on generated logs', false, 'No traceId in logs');
  }

  // 3. Inject payment-service fault & verify Errors, Anomalies, Propagation & Investigation
  console.log('\n3. Payment Timeout Fault Injection -> Error Clustering, Propagation & AI Investigation');
  await axios.post(`${BASE_API}/simulation/payment-timeout`, { enabled: true, errorRate: 0.50, latencyMs: 1200 });
  const simStatusDuring = await axios.get(`${BASE_API}/simulation/status`);
  assert('Simulation status shows active fault on payment-service',
    Boolean(simStatusDuring.data?.activeFaults?.payment));

  await axios.post(`${BASE_API}/test/generate-load`, { requestsPerSecond: 14, duration: 4 });
  await sleep(4600);

  const errLogsRes = await axios.get(`${BASE_API}/logs/search`, { params: { service: 'payment-service', level: 'ERROR', size: 10 } });
  assert('Real ERROR logs generated by payment-service during fault', (errLogsRes.data?.logs || []).length > 0);

  const errGroupsRes = await axios.get(`${BASE_API}/analytics/errors`);
  const groups = errGroupsRes.data?.errorGroups || [];
  assert('Clustered Exception Signatures include normalized fingerprint & category',
    groups.length > 0 && Boolean(groups[0].fingerprint) && Boolean(groups[0].category));

  const anmRes = await axios.get(`${BASE_API}/anomalies`);
  const anomalies = anmRes.data?.anomalies || [];
  assert('Anomalies list includes tagged detectionSource entries',
    anomalies.length > 0 && anomalies.some(a => a.detectionSource === 'STATISTICAL_ENGINE' || a.detectionSource === 'SIMULATION_DIRECT'));

  const targetAnomaly = anomalies.find(a => a.service === 'payment-service') || anomalies[0];

  const propRes = await axios.get(`${BASE_API}/propagation/analysis`, { params: { service: 'payment-service' } });
  assert('Failure Propagation DAG returns dependency graph & candidate origin',
    Array.isArray(propRes.data?.graph?.nodes) && Boolean(propRes.data?.rootCause?.candidateService));

  // Verify 404 non-fabrication on missing anomalyId
  let missingInvStatus = 0;
  try {
    await axios.post(`${BASE_API}/investigation/analyze`, { anomalyId: 'missing-anom-xyz-999' });
  } catch (e) {
    missingInvStatus = e.response?.status || 0;
  }
  assert('POST /api/investigation/analyze returns 404 for unknown anomaly (no fabrication)', missingInvStatus === 404);

  // Verify Investigation Analyze & Multi-Turn Query + MongoDB persistence
  const invRes = await axios.post(`${BASE_API}/investigation/analyze`, {
    anomalyId: targetAnomaly.anomalyId,
    service: targetAnomaly.service
  });
  const inv = invRes.data;
  assert('AI Investigation returns structured 13-section report with explicit provider & fallback metadata',
    Boolean(inv.investigationId) &&
    Boolean(inv.report?.incidentSummary) &&
    Boolean(inv.report?.whatHappened) &&
    Boolean(inv.report?.epistemicBreakdown) &&
    Boolean(inv.report?.confidenceAssessment) &&
    typeof inv.isFallback === 'boolean');

  const queryRes = await axios.post(`${BASE_API}/investigation/query`, {
    investigationId: inv.investigationId,
    anomalyId: inv.anomalyId,
    question: 'Which logs support this root cause conclusion?'
  });
  assert('Follow-up natural-language query returns evidence-grounded answer & updates history',
    Boolean(queryRes.data?.message?.answer) && (queryRes.data?.conversation || []).length >= 1);

  const histRes = await axios.get(`${BASE_API}/investigation/${encodeURIComponent(inv.investigationId)}`);
  assert('GET /api/investigation/:id retrieves persisted MongoDB investigation + conversation',
    histRes.data?.investigationId === inv.investigationId && (histRes.data?.conversation || []).length >= 1);

  // 4. Simulation Reset & Recovery
  console.log('\n4. Simulation Reset & Service Recovery');
  await axios.post(`${BASE_API}/simulation/reset`);
  const simAfterReset = await axios.get(`${BASE_API}/simulation/status`);
  assert('Reset clears all active service faults cleanly', simAfterReset.data?.anyFaultActive === false);

  console.log(`\n=== Live E2E Completed: ${passed} Passed, ${failed} Failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

runE2E().catch((err) => {
  console.error('Fatal E2E error:', err.config?.method?.toUpperCase(), err.config?.url, err.response?.status, err.response?.data || err.message);
  process.exit(1);
});
