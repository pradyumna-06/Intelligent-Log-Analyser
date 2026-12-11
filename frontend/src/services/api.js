import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Attach JWT token when user is signed in
api.interceptors.request.use((cfg) => {
  const token = typeof window !== 'undefined' ? window.localStorage.getItem('ila_token') : null;
  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }
  return cfg;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 && typeof window !== 'undefined') {
      const reqUrl = String(error.config?.url || '');
      if (!reqUrl.includes('/auth/login')) {
        window.dispatchEvent(new CustomEvent('ila-auth-required', {
          detail: { message: error.response?.data?.error || 'Authentication required for this action' }
        }));
      }
    }
    return Promise.reject(error);
  }
);

// Auth helpers & API
export const getStoredUser = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('ila_user');
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
};
export const setAuthSession = (token, user) => {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem('ila_token', token);
  if (user) window.localStorage.setItem('ila_user', JSON.stringify(user));
  window.dispatchEvent(new CustomEvent('ila-auth-changed', { detail: { user } }));
};
export const clearAuthSession = () => {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem('ila_token');
  window.localStorage.removeItem('ila_user');
  window.dispatchEvent(new CustomEvent('ila-auth-changed', { detail: { user: null } }));
};
export const loginUser = (credentials) => api.post('/auth/login', credentials);
export const registerUser = (payload) => api.post('/auth/register', payload);
export const fetchCurrentUser = () => api.get('/auth/me');

// Logs API
export const fetchLogs = (params) => api.get('/logs/search', { params });
export const fetchLogById = (id) => api.get(`/logs/${id}`);
export const fetchLogsByTraceId = (traceId) => api.get(`/logs/trace/${traceId}`);
export const fetchLogsByCorrelationId = (correlationId) => api.get(`/logs/correlation/${correlationId}`);

// Traces API
export const fetchTrace = (traceId) => api.get(`/traces/${traceId}`);
export const fetchTraceByCorrelation = (correlationId) => api.get(`/traces/correlation/${correlationId}`);
export const ingestOtelSpans = (data) => api.post('/traces/ingest', data);

// Services API
export const fetchServices = () => api.get('/services');
export const fetchServiceHealth = (serviceName) => api.get(`/services/${serviceName}/health`);

// Analytics API
export const fetchOverviewAnalytics = () => api.get('/analytics/overview');
export const fetchTrafficAnalytics = (window) => api.get('/analytics/traffic', { params: { window } });
export const fetchLatencyAnalytics = () => api.get('/analytics/latency');
export const fetchErrorAnalytics = () => api.get('/analytics/errors');

// Anomalies & SHAP RCA API
export const fetchAnomalies = () => api.get('/anomalies');
export const fetchMultiSignalAnomalies = () => api.get('/anomalies/multi-signal');
export const fetchAnomalyEvidence = (id) => api.get(`/anomalies/${id}`);
export const fetchAnomalyShap = (id) => api.get(`/anomalies/${id}/shap`);
export const remediateAnomaly = (id, data) => api.post(`/anomalies/${id}/remediate`, data);

// Adaptive Baselines API
export const fetchBaselines = (params) => api.get('/baselines', { params });
export const fetchServiceBaselines = (service) => api.get(`/baselines/${service}`);
export const fetchMetricBaseline = (service, metric) => api.get(`/baselines/${service}/${metric}`);

// Failure Propagation API
export const fetchPropagationGraph = () => api.get('/propagation/graph');
export const fetchPropagationAnalysis = (params) => api.get('/propagation/analysis', { params });
export const fetchPropagationByAnomalyId = (anomalyId) => api.get(`/propagation/analysis/${anomalyId}`);

// AI Investigation Assistant API (allow extended timeout for live LLM calls)
export const analyzeInvestigation = (data) => api.post('/investigation/analyze', data, { timeout: 30000 });
export const queryInvestigation = (data) => api.post('/investigation/query', data, { timeout: 30000 });
export const fetchInvestigationConfig = () => api.get('/investigation/config');
export const fetchInvestigationHistory = () => api.get('/investigation/history');
export const fetchInvestigationById = (id) => api.get(`/investigation/${id}`);

// Alerts API
export const fetchAlerts = () => api.get('/alerts');
export const resolveAlert = (id) => api.put(`/alerts/${id}/resolve`);
export const fetchAlertRules = () => api.get('/alerts/rules');
export const createAlertRule = (data) => api.post('/alerts/rules', data);
export const deleteAlertRule = (id) => api.delete(`/alerts/rules/${id}`);

// Webhooks API
export const fetchWebhooks = () => api.get('/webhooks');
export const createWebhook = (data) => api.post('/webhooks', data);
export const deleteWebhook = (id) => api.delete(`/webhooks/${id}`);
export const fetchWebhookDeliveries = () => api.get('/webhooks/deliveries');

// Simulation & Load Generator API
export const generateLoad = (params) => api.post('/test/generate-load', params);
export const stopLoad = () => api.post('/test/stop-load');
export const triggerPaymentTimeoutSimulation = (data) => api.post('/simulation/payment-timeout', data);
export const triggerInventoryStockoutSimulation = (data) => api.post('/simulation/inventory-stockout', data);
export const triggerCarrierFailureSimulation = (data) => api.post('/simulation/carrier-failure', data);
export const resetAllSimulations = () => api.post('/simulation/reset');
export const fetchSimulationStatus = () => api.get('/simulation/status');

// Persistent Settings API
export const fetchSettings = () => api.get('/settings');
export const updateSettings = (data) => api.put('/settings', data);

export default api;
