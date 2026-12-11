/**
 * Investigation Controller
 * Handles AI Investigation Assistant reports, interactive conversational queries,
 * persisted investigation retrieval, provider status, and investigation history.
 */

const { investigationOrchestrator, AnomalyNotFoundError } = require('../investigation/orchestrator');

/**
 * Start or retrieve an AI investigation for an anomaly
 * POST /api/investigation/analyze
 */
async function analyzeIncident(req, res) {
  try {
    const { anomalyId, service, forceRefresh = false } = req.body || {};

    const investigation = await investigationOrchestrator.investigateAnomaly(
      anomalyId || 'latest',
      { service, forceRefresh: Boolean(forceRefresh) }
    );

    res.json({
      success: true,
      ...investigation
    });
  } catch (err) {
    if (err instanceof AnomalyNotFoundError || err.statusCode === 404) {
      return res.status(404).json({
        success: false,
        error: err.message,
        code: err.code || 'ANOMALY_NOT_FOUND'
      });
    }
    res.status(500).json({ error: 'Investigation generation failed', details: err.message });
  }
}

/**
 * Submit an interactive follow-up question to the AI assistant
 * POST /api/investigation/query
 */
async function queryFollowUp(req, res) {
  try {
    const { anomalyId, investigationId, question } = req.body || {};

    if (!question || typeof question !== 'string' || question.trim().length === 0) {
      return res.status(400).json({ error: 'Question text is required' });
    }
    if (question.trim().length > 1500) {
      return res.status(400).json({ error: 'Question exceeds maximum length of 1500 characters' });
    }

    const id = investigationId || anomalyId || 'latest';
    const result = await investigationOrchestrator.askFollowUp(id, question.trim());

    res.json({
      success: true,
      ...result
    });
  } catch (err) {
    if (err instanceof AnomalyNotFoundError || err.statusCode === 404) {
      return res.status(404).json({
        success: false,
        error: err.message,
        code: err.code || 'ANOMALY_NOT_FOUND'
      });
    }
    res.status(500).json({ error: 'Follow-up query processing failed', details: err.message });
  }
}

/**
 * Get persisted/cached investigation by ID
 * GET /api/investigation/:id
 */
async function getInvestigation(req, res) {
  try {
    const { id } = req.params;
    const record = await investigationOrchestrator.getInvestigationById(id);
    if (!record) {
      return res.status(404).json({ error: `Investigation '${id}' not found` });
    }
    res.json({ success: true, ...record });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve investigation', details: err.message });
  }
}

/**
 * Get AI Provider configuration and status (safe, no secrets exposed)
 * GET /api/investigation/config
 */
async function getProviderConfig(req, res) {
  try {
    const status = investigationOrchestrator.getProviderStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve provider configuration', details: err.message });
  }
}

/**
 * Get recent incident investigations
 * GET /api/investigation/history
 */
async function getHistory(req, res) {
  try {
    const history = await investigationOrchestrator.getInvestigationHistory();
    res.json({
      total: history.length,
      history
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve investigation history', details: err.message });
  }
}

module.exports = {
  analyzeIncident,
  queryFollowUp,
  getInvestigation,
  getProviderConfig,
  getHistory
};
