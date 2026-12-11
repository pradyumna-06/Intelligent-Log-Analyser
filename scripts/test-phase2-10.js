/**
 * Verification Suite for Phases 2-10:
 * - Gemini primary / OpenAI optional / Deterministic fallback & error handling
 * - InvestigationOrchestrator non-fabrication (404 missing anomaly) & MongoDB persistence
 * - Epistemic separation & 13-section report validation
 * - Multi-signal missing telemetry safety & ML Isolation Forest (Python sklearn)
 * - Failure propagation uncertainty handling & SHAP-inspired heuristic accuracy
 * - OpenTelemetry span tree hierarchy & time-windowed log filtering
 * - Auth (bcrypt + JWT authenticate/authorize) & SystemConfig persistence
 */

const mongoose = require('mongoose');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const config = require('../shared/config');
const {
  createAIProvider,
  GeminiProvider,
  OpenAIProvider,
  DeterministicFallbackProvider,
  normalizeAndValidateReport
} = require('../api-gateway/investigation/providers');
const { InvestigationOrchestrator, AnomalyNotFoundError } = require('../api-gateway/investigation/orchestrator');
const { MultiSignalDetector } = require('../anomaly-engine/multiSignalDetector');
const { IsolationForestDetector } = require('../anomaly-engine/mlDetector');
const { PropagationAnalyzer } = require('../correlation-engine/propagationAnalyzer');
const { computeShapRCA } = require('../correlation-engine/shapExplainer');
const memoryStore = require('../api-gateway/memoryStore');
const InvestigationModel = require('../api-gateway/models/Investigation');
const SystemConfigModel = require('../api-gateway/models/SystemConfig');
const UserModel = require('../api-gateway/models/User');
const { authenticate, authorize } = require('../api-gateway/middleware/auth');

let passed = 0;
let failed = 0;

function assert(desc, cond) {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${desc}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${desc}`);
  }
}

async function runTests() {
  console.log('=== Running Phase 2-10 Verification Suite ===\n');

  // 1. AI Providers & Error Classification
  console.log('1. AI Provider Initialization, Timeout & Fallback Tests');
  const provMissingKey = createAIProvider('gemini', { apiKey: '', model: 'gemini-2.5-flash' });
  const missingKeyReport = await provMissingKey.generateReport({
    anomaly: { anomalyId: 'anm-missing-key', service: 'payment-service', metric: 'error_rate', severity: 'HIGH' },
    evidenceCoverage: { hasLogs: false, hasTraces: false, coverageScore: 0.3, missingSources: ['error logs', 'traces'] }
  });
  assert('Missing Gemini key instantiates GeminiProvider and safely falls back to Deterministic Engine', provMissingKey instanceof GeminiProvider && missingKeyReport.isFallback === true && missingKeyReport.isLLM === false);
  assert('Default Gemini model uses gemini-2.5-flash (not deprecated 1.5)', config.ai.model === 'gemini-2.5-flash');

  // Simulate Gemini HTTP 401 (Invalid key), 429 (Rate limit), ECONNABORTED (Timeout)
  const originalPost = axios.post;
  try {
    const gem = new GeminiProvider('fake-test-key', 'gemini-2.5-flash');

    axios.post = async () => {
      const err = new Error('Unauthorized');
      err.response = { status: 401, data: { error: { message: 'API key not valid' } } };
      throw err;
    };
    const r401 = await gem.generateReport({ anomaly: { anomalyId: 'a-401', service: 'payment-service' }, evidenceCoverage: { missingSources: [], coverageScore: 0.4 } });
    assert('Gemini 401 triggers fallback and classifies authentication failed / invalid API key', r401.isFallback === true && /authentication failed|invalid or unauthorized API key/i.test(r401.fallbackReason || ''));

    axios.post = async () => {
      const err = new Error('Too Many Requests');
      err.response = { status: 429, data: { error: { message: 'Quota exceeded' } } };
      throw err;
    };
    const r429 = await gem.generateReport({ anomaly: { anomalyId: 'a-429', service: 'payment-service' }, evidenceCoverage: { missingSources: [], coverageScore: 0.4 } });
    assert('Gemini 429 triggers fallback and classifies rate limit / quota exceeded', r429.isFallback === true && /rate limit/i.test(r429.fallbackReason || ''));

    axios.post = async () => {
      const err = new Error('timeout of 2000ms exceeded');
      err.code = 'ECONNABORTED';
      throw err;
    };
    const rTimeout = await gem.generateReport({ anomaly: { anomalyId: 'a-timeout', service: 'payment-service' }, evidenceCoverage: { missingSources: [], coverageScore: 0.4 } });
    assert('Gemini timeout triggers fallback and classifies timed out cleanly', rTimeout.isFallback === true && /timed out/i.test(rTimeout.fallbackReason || ''));

    // Verify Gemini success JSON parsing with x-goog-api-key header (never query param)
    let capturedUrl = '';
    let capturedHeaders = {};
    axios.post = async (url, body, opts) => {
      capturedUrl = url;
      capturedHeaders = opts.headers || {};
      return {
        data: {
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  incidentSummary: 'Verified Gemini summary from payment telemetry',
                  whatHappened: 'Latency rose to 2400ms',
                  whyItHappened: 'Gateway timeout observed in logs',
                  mostLikelyRootCause: { service: 'payment-service', status: 'LIKELY', hypothesis: 'Gateway timeout', reason: 'Observed logs' },
                  confidence: 0.85,
                  confidenceAssessment: { level: 'HIGH', coverageScore: 0.85, missingEvidence: [], rationale: 'Supported by error logs and z-score 5.2' },
                  operationalImpact: 'Checkout degradation',
                  affectedServices: { origin: 'payment-service', direct: ['order-service'], indirect: [] },
                  rootCauseCandidates: [{ rank: 1, candidateService: 'payment-service', hypothesis: 'Gateway timeout', confidence: 0.85, primaryEvidence: 'Log err', supportingData: [] }],
                  contributingFactors: ['Timeout threshold 2400ms'],
                  alternativeExplanations: ['Network jitter'],
                  failurePropagationAnalysis: 'payment-service -> order-service',
                  recommendedResolution: ['Add circuit breaker'],
                  preventiveMeasures: ['Enable timeouts'],
                  suggestedNextSteps: ['Inspect gateway health'],
                  epistemicBreakdown: { observedFacts: ['2400ms latency'], calculatedStats: ['Z=5.2'], aiHypotheses: ['Gateway timeout'], recommendedActions: ['Check circuit breaker'] }
                })
              }]
            }
          }]
        }
      };
    };
    const llmReport = await gem.generateReport({ anomaly: { anomalyId: 'anm-1', service: 'payment-service' }, evidenceCoverage: { missingSources: [], coverageScore: 0.8 } });
    assert('Gemini passes API key via x-goog-api-key header instead of URL query string', capturedHeaders['x-goog-api-key'] === 'fake-test-key' && !capturedUrl.includes('key='));
    assert('Gemini parsed response sets isLLM=true and structured 13-section fields', llmReport.isLLM === true && llmReport.incidentSummary.includes('payment telemetry') && typeof llmReport.whatHappened === 'string' && typeof llmReport.whyItHappened === 'string');

    // OpenAI instantiation check
    const openai = new OpenAIProvider('sk-test-123', 'gpt-4o-mini');
    assert('OpenAIProvider remains instantiable with model config', openai.model === 'gpt-4o-mini');
  } finally {
    axios.post = originalPost;
  }

  // Deterministic report validation with sparse evidence
  const det = new DeterministicFallbackProvider();
  const detReport = await det.generateReport({
    anomaly: { anomalyId: 'anm-sparse', service: 'order-service', metric: 'error_rate', metricValue: 22, rollingMean: 1.5, zScore: 4.1, severity: 'HIGH' },
    logs: [],
    traces: [],
    propagation: { confidence: 0.3, summary: 'Trace linkage sparse' },
    evidenceCoverage: { hasLogs: false, hasTraces: false, coverageScore: 0.3, missingSources: ['error logs in window', 'distributed trace spans'] }
  });
  assert('Deterministic report marks LOW evidence quality and lists missing evidence', detReport.confidenceAssessment?.level === 'LOW' && detReport.confidenceAssessment?.missingEvidence.length >= 2);
  assert('Deterministic report enforces strict epistemic separation arrays', Array.isArray(detReport.epistemicBreakdown.observedFacts) && Array.isArray(detReport.epistemicBreakdown.aiHypotheses));

  // 2. Multi-Signal Validation & Missing Signals
  console.log('\n2. Multi-Signal Validation, Dedupe & ML Isolation Forest Tests');
  const msd = new MultiSignalDetector({ dedupeWindowMs: 5000 });
  const partialEval = msd.detect({
    service: 'inventory-service',
    zScore: 2.8,
    currentErrorRate: null, // missing signal
    currentLatency: NaN, // invalid numeric
    currentRps: 45,
    baselineRps: 30,
    healthStatus: 'DEGRADED'
  });
  assert('MultiSignal tracks missing signals instead of failing or injecting 0s blindly', partialEval.missingSignals.includes('errorRate') && partialEval.missingSignals.includes('latency'));
  assert('MultiSignal computes bounded 0-100 score using available signals', partialEval.compositeScore > 0 && partialEval.compositeScore <= 100);

  // ML Isolation Forest test
  const ml = new IsolationForestDetector({ minTrainingSamples: 20, contamination: 0.1 });
  const beforeTrain = await ml.evaluate('payment-service', { currentRps: 20, currentErrorRate: 1, currentLatency: 50, p95Latency: 75, zScore: 0.2 }, { forceEvaluate: true });
  assert('ML detector reports INSUFFICIENT_DATA before 20 real observations', beforeTrain.status === 'INSUFFICIENT_DATA' && beforeTrain.isAnomaly === false);

  for (let i = 0; i < 22; i++) {
    ml.recordObservation('payment-service', {
      currentRps: 20 + (i % 3),
      currentErrorRate: 1.0 + (i % 2) * 0.4,
      currentLatency: 45 + (i % 5) * 2,
      p95Latency: 70 + (i % 5) * 3,
      zScore: 0.2
    });
  }
  const mlOutlier = await ml.evaluate('payment-service', {
    currentRps: 22,
    currentErrorRate: 55.0,
    currentLatency: 2500,
    p95Latency: 3100,
    zScore: 6.5
  }, { forceEvaluate: true, timeoutMs: 15000 });
  if (!(mlOutlier.status === 'READY' && mlOutlier.isAnomaly === true)) {
    console.log('  [DEBUG mlOutlier]', mlOutlier);
  }
  assert('ML IsolationForest detects extreme anomaly once >= 20 real baseline vectors exist', mlOutlier.status === 'READY' && mlOutlier.isAnomaly === true);

  // 3. Failure Propagation & SHAP-Inspired Heuristic Accuracy
  console.log('\n3. Propagation Uncertainty & SHAP-Inspired Heuristic Tests');
  const prop = new PropagationAnalyzer();
  const sparseProp = prop.analyzePropagation({
    targetService: 'payment-service',
    anomalies: [{ anomalyId: 'a1', service: 'payment-service', severity: 'HIGH', detectedAt: new Date().toISOString() }],
    logs: [],
    traces: []
  });
  assert('Propagation marks LOW_UNCERTAIN and uncertaintyNotes when trace evidence is empty', sparseProp.evidenceStrength === 'LOW_UNCERTAIN' && typeof sparseProp.uncertaintyNotes === 'string' && sparseProp.uncertaintyNotes.length > 0);

  const shapClean = computeShapRCA({ anomalyId: 'a-clean', service: 'order-service', metricValue: 180, rollingMean: 50, zScore: 3.4 }, { useSyntheticDefaults: false });
  assert('SHAP explainer explicitly identifies itself as SHAP_INSPIRED_HEURISTIC (not exact Shapley)', shapClean.attributionMethod === 'SHAP_INSPIRED_HEURISTIC' && shapClean.isExactShapley === false);

  // 4. OpenTelemetry Span Tree & Time-Window Log Search in MemoryStore
  console.log('\n4. OpenTelemetry Trace Waterfall & Log Time Filtering Tests');
  memoryStore.clearAll && null;
  memoryStore.addOtelSpans([
    { traceId: 'otel-tr-1', spanId: 'sp-root', parentSpanId: null, service: 'order-service', operation: 'POST /orders', startTimeMs: 1000, durationMs: 250, status: 'OK' },
    { traceId: 'otel-tr-1', spanId: 'sp-child', parentSpanId: 'sp-root', service: 'payment-service', operation: 'POST /charge', startTimeMs: 1030, durationMs: 180, status: 'ERROR' }
  ]);
  const traceDetail = memoryStore.getTraceDetails('otel-tr-1');
  assert('Trace waterfall reconstructs OTel spans with depth hierarchy (0 -> 1)', traceDetail && traceDetail.spans.length === 2 && traceDetail.spans[0].depth === 0 && traceDetail.spans[1].depth === 1);

  const nowMs = Date.now();
  memoryStore.addLogs([
    { _id: 'log-old', service: 'payment-service', level: 'ERROR', message: 'old error', timestamp: new Date(nowMs - 7200 * 1000).toISOString() },
    { _id: 'log-new', service: 'payment-service', level: 'ERROR', message: 'recent error', timestamp: new Date(nowMs - 30 * 1000).toISOString() }
  ]);
  const windowed = memoryStore.searchLogs({ service: 'payment-service', startTime: new Date(nowMs - 600 * 1000).toISOString() });
  assert('MemoryStore searchLogs filters cleanly by startTime window', windowed.logs.some(l => l._id === 'log-new') && !windowed.logs.some(l => l._id === 'log-old'));

  // 5. Auth & RBAC Middleware + MongoDB Persistence (404 missing anomaly, Investigation, SystemConfig)
  console.log('\n5. Auth Middleware, Orchestrator 404 Non-Fabrication & MongoDB Persistence Tests');
  let mockStatus = 0;
  authenticate({ headers: {} }, { status: (s) => { mockStatus = s; return { json: () => {} }; } }, () => {});
  assert('authenticate middleware rejects missing Bearer token with 401', mockStatus === 401);

  let nextCalled = false;
  let forbiddenStatus = 0;
  const devToken = jwt.sign({ id: 'u1', username: 'developer', role: 'DEVELOPER' }, config.jwt.secret, { expiresIn: '1h' });
  authenticate({ headers: { authorization: `Bearer ${devToken}` } }, { status: () => ({ json: () => {} }) }, () => { nextCalled = true; });
  authorize('ADMIN')({ user: { role: 'DEVELOPER' } }, { status: (s) => { forbiddenStatus = s; return { json: () => {} }; } }, () => {});
  assert('JWT authenticate passes valid token and authorize("ADMIN") blocks DEVELOPER with 403', nextCalled && forbiddenStatus === 403);

  // Connect to local MongoDB if available for real persistence tests
  let mongoOk = false;
  try {
    await mongoose.connect(config.mongo.uri, { serverSelectionTimeoutMS: 2500 });
    mongoOk = true;
    console.log('  [INFO] Connected to local MongoDB for persistence verification.');
  } catch (e) {
    console.warn(`  [WARN] MongoDB unavailable (${e.message}); skipping live DB persistence assertions.`);
  }

  const orchestrator = new InvestigationOrchestrator();

  let missingErr = null;
  try {
    await orchestrator.investigateAnomaly('does-not-exist-999');
  } catch (e) {
    missingErr = e;
  }
  assert('Orchestrator throws 404 AnomalyNotFoundError instead of fabricating fake anomaly', missingErr instanceof AnomalyNotFoundError && missingErr.statusCode === 404);

  if (mongoOk) {
    const testAnomId = `anm-test-${Date.now()}`;
    memoryStore.addAnomaly({
      anomalyId: testAnomId,
      service: 'payment-service',
      metric: 'error_rate',
      metricValue: 38.5,
      rollingMean: 1.5,
      zScore: 5.4,
      severity: 'CRITICAL',
      detectedAt: new Date().toISOString(),
      detectionSource: 'STATISTICAL_ENGINE'
    });

    const inv = await orchestrator.investigateAnomaly(testAnomId);
    assert('Orchestrator returns structured report for existing real anomaly', Boolean(inv.investigationId) && inv.anomalyId === testAnomId);

    const savedInDb = await InvestigationModel.findOne({ investigationId: inv.investigationId }).lean();
    assert('Investigation record persisted in MongoDB Investigations collection', Boolean(savedInDb) && savedInDb.anomalyId === testAnomId);

    const followUp = await orchestrator.askFollowUp(inv.investigationId, 'What changed compared with the baseline?');
    assert('Follow-up query returns grounded answer and updates MongoDB conversation', Boolean(followUp.message?.answer) && followUp.conversation.length === 1);

    const reloaded = await orchestrator.getInvestigationById(inv.investigationId);
    assert('Orchestrator reloads persisted conversation from MongoDB', reloaded && reloaded.conversation.length === 1);

    // Cleanup test investigation
    await InvestigationModel.deleteOne({ investigationId: inv.investigationId });

    // SystemConfig save & verify
    await SystemConfigModel.findOneAndUpdate(
      { key: 'global_settings_test' },
      { zScoreThreshold: 3.5, mlDetectorEnabled: true },
      { upsert: true, new: true }
    );
    const loadedCfg = await SystemConfigModel.findOne({ key: 'global_settings_test' }).lean();
    assert('SystemConfig persists settings cleanly to MongoDB', loadedCfg && loadedCfg.zScoreThreshold === 3.5 && loadedCfg.mlDetectorEnabled === true);
    await SystemConfigModel.deleteOne({ key: 'global_settings_test' });

    // User bcrypt comparePassword verify
    const adminUser = await UserModel.findOne({ username: 'admin' });
    if (adminUser) {
      const okPass = await adminUser.comparePassword('adminpassword123');
      const badPass = await adminUser.comparePassword('wrongpassword');
      assert('MongoDB User.comparePassword validates bcrypt hashes accurately', okPass === true && badPass === false);
    }

    await mongoose.disconnect();
  }

  console.log(`\n=== Suite Finished: ${passed} Passed, ${failed} Failed ===`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
