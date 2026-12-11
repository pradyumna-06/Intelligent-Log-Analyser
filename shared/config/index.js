const path = require('path');
const dotenv = require('dotenv');

// Load .env from root project directory consistently regardless of CWD
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const rawAiProvider = (process.env.AI_PROVIDER || 'gemini').toLowerCase().trim();
const resolvedProvider = ['gemini', 'openai', 'deterministic'].includes(rawAiProvider)
  ? rawAiProvider
  : 'deterministic';

// Support unified AI_API_KEY as canonical key, with optional provider-specific env fallbacks
const resolvedAiApiKey = (
  process.env.AI_API_KEY ||
  (resolvedProvider === 'gemini' ? process.env.GEMINI_API_KEY : '') ||
  (resolvedProvider === 'openai' ? process.env.OPENAI_API_KEY : '') ||
  ''
).trim();

const defaultModelForProvider = resolvedProvider === 'gemini'
  ? 'gemini-2.5-flash'
  : (resolvedProvider === 'openai' ? 'gpt-4o-mini' : 'deterministic-rule-graph');

const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '5000', 10),

  cors: {
    allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:3001,http://127.0.0.1:3001')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
  },

  mongo: {
    uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/log_intelligence',
  },

  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
  },

  kafka: {
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(',').map(b => b.trim()).filter(Boolean),
    clientId: process.env.KAFKA_CLIENT_ID || 'enterprise-log-platform',
    topics: {
      logs: process.env.KAFKA_TOPIC_LOGS || 'application-logs',
      anomalies: process.env.KAFKA_TOPIC_ANOMALIES || 'anomaly-events',
      alerts: process.env.KAFKA_TOPIC_ALERTS || 'alert-events',
    }
  },

  elasticsearch: {
    node: process.env.ELASTICSEARCH_URL || 'http://localhost:9200',
    auth: process.env.ELASTICSEARCH_USERNAME ? {
      username: process.env.ELASTICSEARCH_USERNAME,
      password: process.env.ELASTICSEARCH_PASSWORD || '',
    } : undefined,
    index: process.env.ELASTICSEARCH_INDEX || 'application-logs',
  },

  jwt: {
    secret: process.env.JWT_SECRET || 'dev_ephemeral_jwt_secret_change_before_prod',
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
    requireAuthForMutations: process.env.AUTH_REQUIRED_FOR_MUTATIONS === 'true',
  },

  anomaly: {
    zScoreThreshold: parseFloat(process.env.Z_SCORE_THRESHOLD || '3.0'),
    windowMinutes: parseInt(process.env.ANOMALY_WINDOW_MINUTES || '5', 10),
    minSampleSize: parseInt(process.env.ANOMALY_MIN_SAMPLE_SIZE || '5', 10),
  },

  baseline: {
    windowSize: parseInt(process.env.BASELINE_WINDOW_SIZE || '30', 10),
    minSamples: parseInt(process.env.BASELINE_MIN_SAMPLES || '5', 10),
    adaptationRate: parseFloat(process.env.BASELINE_ADAPTATION_RATE || '0.15'),
    freezeThreshold: parseFloat(process.env.BASELINE_FREEZE_THRESHOLD || '3.0'),
    recoverySamples: parseInt(process.env.BASELINE_RECOVERY_SAMPLES || '3', 10),
    updateIntervalMs: parseInt(process.env.BASELINE_UPDATE_INTERVAL_MS || '3000', 10),
  },

  multiSignal: {
    weights: {
      zScore: parseFloat(process.env.MULTI_SIGNAL_WEIGHT_ZSCORE || '0.35'),
      errorRate: parseFloat(process.env.MULTI_SIGNAL_WEIGHT_ERROR_RATE || '0.25'),
      latency: parseFloat(process.env.MULTI_SIGNAL_WEIGHT_LATENCY || '0.20'),
      rps: parseFloat(process.env.MULTI_SIGNAL_WEIGHT_RPS || '0.10'),
      health: parseFloat(process.env.MULTI_SIGNAL_WEIGHT_HEALTH || '0.10'),
    },
    thresholds: {
      critical: parseFloat(process.env.MULTI_SIGNAL_CRITICAL_THRESHOLD || '85.0'),
      high: parseFloat(process.env.MULTI_SIGNAL_HIGH_THRESHOLD || '70.0'),
      medium: parseFloat(process.env.MULTI_SIGNAL_MEDIUM_THRESHOLD || '50.0'),
      low: parseFloat(process.env.MULTI_SIGNAL_LOW_THRESHOLD || '30.0'),
    },
    dedupeWindowMs: parseInt(process.env.MULTI_SIGNAL_DEDUPE_MS || '20000', 10),
  },

  ml: {
    enabled: process.env.ML_DETECTOR_ENABLED === 'true',
    pythonCommand: process.env.ML_PYTHON_BIN || 'python',
    minTrainingSamples: parseInt(process.env.ML_MIN_TRAINING_SAMPLES || '20', 10),
    contamination: parseFloat(process.env.ML_ISOLATION_CONTAMINATION || '0.08'),
  },

  propagation: {
    maxDepth: parseInt(process.env.PROPAGATION_MAX_DEPTH || '4', 10),
    windowMs: parseInt(process.env.PROPAGATION_TIME_WINDOW_MS || '300000', 10),
  },

  ai: {
    provider: resolvedProvider,
    rawProvider: rawAiProvider,
    apiKey: resolvedAiApiKey,
    model: (process.env.AI_MODEL || defaultModelForProvider).trim(),
    endpoint: (process.env.AI_ENDPOINT || '').trim(),
    timeoutMs: parseInt(process.env.AI_TIMEOUT_MS || '15000', 10),
    maxLogSamples: parseInt(process.env.AI_MAX_LOG_SAMPLES || '15', 10),
  },

  otel: {
    enabled: process.env.OTEL_ENABLED !== 'false',
    otlpEndpoint: (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || '').trim(),
  },

  webhook: {
    maxRetries: parseInt(process.env.WEBHOOK_MAX_RETRIES || '5', 10),
    initialBackoffMs: parseInt(process.env.WEBHOOK_INITIAL_BACKOFF_MS || '1000', 10),
    secret: process.env.WEBHOOK_SECRET || 'dev_webhook_secret_change_before_prod',
  }
};

/**
 * Validate startup configuration without leaking any credentials
 * @returns {{ valid: boolean, warnings: string[], errors: string[] }}
 */
function validateConfig() {
  const warnings = [];
  const errors = [];

  if (!['gemini', 'openai', 'deterministic'].includes(rawAiProvider)) {
    warnings.push(`Unsupported AI_PROVIDER="${rawAiProvider}". Falling back to "deterministic".`);
  }

  if ((resolvedProvider === 'gemini' || resolvedProvider === 'openai') && !resolvedAiApiKey) {
    warnings.push(`AI_PROVIDER="${resolvedProvider}" has no AI_API_KEY configured. AI Investigation Assistant will run in Deterministic Fallback mode.`);
  }

  if (resolvedProvider === 'gemini' && /^gemini-1\.5/.test(config.ai.model)) {
    warnings.push(`AI_MODEL="${config.ai.model}" is an older Gemini 1.5 identifier and may return 404 on current Gemini APIs. Recommended: "gemini-2.5-flash".`);
  }

  if (!process.env.JWT_SECRET) {
    warnings.push('JWT_SECRET is not set in environment; using development fallback secret.');
  }

  if (Number.isNaN(config.port) || config.port < 1 || config.port > 65535) {
    errors.push(`Invalid PORT: ${process.env.PORT}`);
  }

  return {
    valid: errors.length === 0,
    warnings,
    errors
  };
}

config.validateConfig = validateConfig;

module.exports = config;
