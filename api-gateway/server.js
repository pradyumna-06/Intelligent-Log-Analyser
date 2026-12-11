const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const config = require('@shared/config');

const User = require('./models/User');
const { authenticate, authorize } = require('./middleware/auth');

// Controllers
const logsCtrl = require('./controllers/logsController');
const tracesCtrl = require('./controllers/tracesController');
const servicesCtrl = require('./controllers/servicesController');
const anomaliesCtrl = require('./controllers/anomaliesController');
const alertsCtrl = require('./controllers/alertsController');
const analyticsCtrl = require('./controllers/analyticsController');
const simCtrl = require('./controllers/simulationController');
const baselineCtrl = require('./controllers/baselineController');
const propagationCtrl = require('./controllers/propagationController');
const investigationCtrl = require('./controllers/investigationController');
const settingsCtrl = require('./controllers/settingsController');

const app = express();
const PORT = config.port || 5000;

const configValidation = typeof config.validateConfig === 'function' ? config.validateConfig() : { valid: true, warnings: [], errors: [] };
(configValidation.warnings || []).forEach((w) => console.warn(`[Config Warning] ${w}`));
(configValidation.errors || []).forEach((e) => console.error(`[Config Error] ${e}`));

// Security & Middleware
app.use(helmet({ contentSecurityPolicy: false }));
const allowedOrigins = (config.cors && Array.isArray(config.cors.allowedOrigins)) ? config.cors.allowedOrigins : ['http://localhost:3001'];
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS policy`));
  },
  credentials: true
}));
app.use(express.json({ limit: '5mb' }));

// Rate Limiting (exempt internal OTel span / log ingest & health probes so high load never locks out dashboard)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/traces/ingest' || req.path === '/logs/ingest' || req.path === '/health',
  message: { error: 'Too many requests, please try again later.' }
});
app.use('/api/', apiLimiter);

// Connect to MongoDB
mongoose.connect(config.mongo.uri, {
  serverSelectionTimeoutMS: 3000
}).then(async () => {
  console.log('[API-Gateway] Connected to MongoDB database');
  await seedDefaultAdmin();
  await settingsCtrl.loadPersistedSettingsOnStartup();
}).catch(err => {
  console.warn(`[API-Gateway] MongoDB connection deferred (${err.message}). Using hybrid memory/Redis state.`);
});

async function seedDefaultAdmin() {
  try {
    const count = await User.countDocuments();
    if (count === 0) {
      await User.create({
        username: 'admin',
        email: 'admin@enterprise.io',
        password: 'adminpassword123',
        role: 'ADMIN'
      });
      await User.create({
        username: 'developer',
        email: 'developer@enterprise.io',
        password: 'devpassword123',
        role: 'DEVELOPER'
      });
      console.log('[API-Gateway] Seeded default ADMIN and DEVELOPER accounts');
    }
  } catch (e) {}
}

// ==========================================
// 1. AUTHENTICATION & USERS
// ==========================================
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;
    if (!username || !email || !password || String(password).length < 8) {
      return res.status(400).json({ error: 'Valid username, email, and password (min 8 chars) are required' });
    }
    // Public registration never self-elevates to ADMIN
    const requestedRole = req.body.role === 'VIEWER' ? 'VIEWER' : 'DEVELOPER';
    const user = new User({ username: String(username).trim(), email: String(email).trim(), password, role: requestedRole });
    await user.save();
    
    const token = jwt.sign(
      { id: user._id, username: user.username, role: user.role },
      config.jwt.secret,
      { expiresIn: config.jwt.expiresIn }
    );

    res.status(201).json({
      success: true,
      token,
      user: { id: user._id, username: user.username, email: user.email, role: user.role }
    });
  } catch (err) {
    res.status(400).json({ error: 'Registration failed', details: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const cleanUsername = String(username).trim();

    if (mongoose.connection.readyState === 1) {
      const user = await User.findOne({ $or: [{ username: cleanUsername }, { email: cleanUsername }] });
      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }
      const isMatch = await user.comparePassword(String(password));
      if (!isMatch) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const token = jwt.sign(
        { id: user._id, username: user.username, role: user.role },
        config.jwt.secret,
        { expiresIn: config.jwt.expiresIn }
      );

      return res.json({
        success: true,
        token,
        user: { id: user._id, username: user.username, email: user.email, role: user.role }
      });
    }

    // Offline fallback strictly validates local dev credentials (never blind role grant)
    const devUsers = {
      admin: { id: 'usr-offline-admin', username: 'admin', password: 'adminpassword123', role: 'ADMIN' },
      developer: { id: 'usr-offline-dev', username: 'developer', password: 'devpassword123', role: 'DEVELOPER' }
    };
    const fallbackUser = devUsers[cleanUsername];
    if (!fallbackUser || fallbackUser.password !== String(password)) {
      return res.status(401).json({ error: 'Invalid credentials (MongoDB offline)' });
    }

    const token = jwt.sign(
      { id: fallbackUser.id, username: fallbackUser.username, role: fallbackUser.role },
      config.jwt.secret,
      { expiresIn: config.jwt.expiresIn }
    );

    return res.json({
      success: true,
      token,
      user: { id: fallbackUser.id, username: fallbackUser.username, role: fallbackUser.role }
    });
  } catch (err) {
    res.status(500).json({ error: 'Login failed', details: err.message });
  }
});

app.get('/api/auth/me', authenticate, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      username: req.user.username,
      role: req.user.role
    }
  });
});

// ==========================================
// 2. LOGS APIS
// ==========================================
app.post('/api/logs/ingest', logsCtrl.ingestLogs);
app.get('/api/logs/search', logsCtrl.searchLogs);
app.get('/api/logs/:id', logsCtrl.getLogById);
app.get('/api/logs/trace/:traceId', logsCtrl.getLogsByTraceId);
app.get('/api/logs/correlation/:correlationId', logsCtrl.getLogsByCorrelationId);

// ==========================================
// 3. TRACES APIS
// ==========================================
app.post('/api/traces/ingest', tracesCtrl.ingestOtelSpans);
app.get('/api/traces/:traceId', tracesCtrl.getTraceDetails);
app.get('/api/traces/correlation/:correlationId', tracesCtrl.getTraceByCorrelationId);

// ==========================================
// 4. SERVICES TELEMETRY APIS
// ==========================================
app.get('/api/services', servicesCtrl.getAllServices);
app.get('/api/services/:serviceName', servicesCtrl.getServiceByName);
app.get('/api/services/:serviceName/health', servicesCtrl.getServiceByName);

// ==========================================
// 5. ANOMALIES & SHAP ROOT CAUSE APIS
// ==========================================
app.get('/api/anomalies', anomaliesCtrl.getAnomalies);
app.get('/api/anomalies/multi-signal', anomaliesCtrl.getMultiSignalAnomalies);
app.get('/api/anomalies/:id', anomaliesCtrl.getAnomalyById);
app.get('/api/anomalies/:id/shap', anomaliesCtrl.getAnomalyShapAnalysis);
app.post('/api/anomalies/:id/remediate', authenticate, authorize('ADMIN', 'DEVELOPER'), anomaliesCtrl.remediateAnomaly);

// ==========================================
// 5B. ADAPTIVE BASELINE APIS
// ==========================================
app.get('/api/baselines', baselineCtrl.getAllBaselines);
app.get('/api/baselines/:service', baselineCtrl.getBaselinesByService);
app.get('/api/baselines/:service/:metric', baselineCtrl.getSingleMetricBaseline);

// ==========================================
// 5C. FAILURE PROPAGATION & DEPENDENCY GRAPH APIS
// ==========================================
app.get('/api/propagation/graph', propagationCtrl.getPropagationGraph);
app.get('/api/propagation/analysis', propagationCtrl.getPropagationAnalysis);
app.get('/api/propagation/analysis/:anomalyId', propagationCtrl.getPropagationByAnomalyId);

// ==========================================
// 5D. AI INVESTIGATION ASSISTANT APIS
// ==========================================
app.post('/api/investigation/analyze', investigationCtrl.analyzeIncident);
app.post('/api/investigation/query', investigationCtrl.queryFollowUp);
app.get('/api/investigation/config', investigationCtrl.getProviderConfig);
app.get('/api/investigation/history', investigationCtrl.getHistory);
app.get('/api/investigation/:id', investigationCtrl.getInvestigation);


// ==========================================
// 6. ALERTS & WEBHOOKS APIS
// ==========================================
app.get('/api/alerts', alertsCtrl.getAlerts);
app.get('/api/alerts/rules', alertsCtrl.getAlertRules);
app.post('/api/alerts/rules', authenticate, authorize('ADMIN', 'DEVELOPER'), alertsCtrl.createAlertRule);
app.put('/api/alerts/rules/:id', authenticate, authorize('ADMIN', 'DEVELOPER'), alertsCtrl.updateAlertRule);
app.delete('/api/alerts/rules/:id', authenticate, authorize('ADMIN'), alertsCtrl.deleteAlertRule);
app.get('/api/alerts/:id', alertsCtrl.getAlertById);
app.put('/api/alerts/:id/resolve', authenticate, authorize('ADMIN', 'DEVELOPER'), alertsCtrl.resolveAlert);

app.get('/api/webhooks', alertsCtrl.getWebhooks);
app.post('/api/webhooks', authenticate, authorize('ADMIN', 'DEVELOPER'), alertsCtrl.createWebhook);
app.delete('/api/webhooks/:id', authenticate, authorize('ADMIN'), alertsCtrl.deleteWebhook);
app.post('/api/webhooks/test-receiver', alertsCtrl.handleTestWebhookReceiver);
app.get('/api/webhooks/deliveries', alertsCtrl.getWebhookDeliveries);

// ==========================================
// 7. ANALYTICS APIS
// ==========================================
app.get('/api/analytics/overview', analyticsCtrl.getOverviewAnalytics);
app.get('/api/analytics/traffic', analyticsCtrl.getTrafficAnalytics);
app.get('/api/analytics/latency', analyticsCtrl.getLatencyAnalytics);
app.get('/api/analytics/errors', analyticsCtrl.getErrorAnalytics);

// ==========================================
// 8. SIMULATION & LOAD GENERATION APIS
// ==========================================
app.post('/api/test/generate-load', simCtrl.handleGenerateLoad);
app.post('/api/test/stop-load', simCtrl.handleStopLoad);
app.post('/api/simulation/payment-timeout', simCtrl.handlePaymentTimeoutSimulation);
app.post('/api/simulation/inventory-stockout', simCtrl.handleInventoryStockoutSimulation);
app.post('/api/simulation/carrier-failure', simCtrl.handleCarrierFailureSimulation);
app.post('/api/simulation/reset', simCtrl.handleResetAllFaults);
app.get('/api/simulation/status', simCtrl.getSimulationStatus);

// ==========================================
// 9. PERSISTENT SETTINGS & THRESHOLDS APIS
// ==========================================
app.get('/api/settings', settingsCtrl.getSettings);
app.put('/api/settings', authenticate, authorize('ADMIN', 'DEVELOPER'), settingsCtrl.updateSettings);

// Root health
app.get('/health', (req, res) => {
  res.json({ status: 'UP', service: 'api-gateway', timestamp: new Date().toISOString() });
});
app.get('/api/health', (req, res) => {
  res.json({ status: 'UP', service: 'api-gateway', timestamp: new Date().toISOString() });
});

// Central Error Handler
app.use((err, req, res, next) => {
  console.error('[API-Gateway Exception]', err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: err.message
  });
});

app.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`  API Gateway & REST Server running on port ${PORT}`);
  console.log(`  Ready to accept frontend and observability queries`);
  console.log(`====================================================`);
});
