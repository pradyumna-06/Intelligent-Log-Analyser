import React, { useState, useEffect } from 'react';
import { Bell, Plus, CheckCircle2, AlertTriangle, Send, RefreshCw, Trash2, Check, ShieldCheck } from 'lucide-react';
import Header from '../components/Header';
import {
  fetchAlerts,
  resolveAlert,
  fetchAlertRules,
  createAlertRule,
  deleteAlertRule,
  fetchWebhooks,
  createWebhook,
  deleteWebhook,
  fetchWebhookDeliveries
} from '../services/api';

const SERVICES = ['ALL', 'login-service', 'order-service', 'payment-service', 'inventory-service', 'shipping-service'];

export default function Alerts() {
  const [alerts, setAlerts] = useState([]);
  const [rules, setRules] = useState([]);
  const [webhooks, setWebhooks] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [activeTab, setActiveTab] = useState('alerts'); // 'alerts', 'rules', 'webhooks'
  const [loading, setLoading] = useState(true);

  // New Rule Modal state
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [ruleService, setRuleService] = useState('payment-service');
  const [ruleMetric, setRuleMetric] = useState('error_rate');
  const [ruleThreshold, setRuleThreshold] = useState(3.0);
  const [ruleSeverity, setRuleSeverity] = useState('HIGH');

  // New Webhook Modal state
  const [showWebhookModal, setShowWebhookModal] = useState(false);
  const [webhookName, setWebhookName] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  const loadData = async () => {
    try {
      const [alertsRes, rulesRes, webhooksRes, deliveriesRes] = await Promise.allSettled([
        fetchAlerts(),
        fetchAlertRules(),
        fetchWebhooks(),
        fetchWebhookDeliveries()
      ]);

      if (alertsRes.status === 'fulfilled') setAlerts(alertsRes.value.data.alerts || []);
      if (rulesRes.status === 'fulfilled') setRules(rulesRes.value.data.rules || []);
      if (webhooksRes.status === 'fulfilled') setWebhooks(webhooksRes.value.data.webhooks || []);
      if (deliveriesRes.status === 'fulfilled') setDeliveries(deliveriesRes.value.data.deliveries || []);
    } catch (e) {
      console.error('Failed to load alert data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 4000);
    return () => clearInterval(interval);
  }, []);

  const handleResolveAlert = async (id) => {
    try {
      await resolveAlert(id);
      loadData();
    } catch (e) {}
  };

  const handleCreateRule = async (e) => {
    e.preventDefault();
    try {
      await createAlertRule({
        name: ruleName,
        service: ruleService,
        metric: ruleMetric,
        threshold: parseFloat(ruleThreshold),
        severity: ruleSeverity
      });
      setShowRuleModal(false);
      setRuleName('');
      loadData();
    } catch (e) {}
  };

  const handleDeleteRule = async (id) => {
    try {
      await deleteAlertRule(id);
      loadData();
    } catch (e) {}
  };

  const handleCreateWebhook = async (e) => {
    e.preventDefault();
    try {
      await createWebhook({
        name: webhookName,
        url: webhookUrl
      });
      setShowWebhookModal(false);
      setWebhookName('');
      setWebhookUrl('');
      loadData();
    } catch (e) {}
  };

  const handleDeleteWebhook = async (id) => {
    try {
      await deleteWebhook(id);
      loadData();
    } catch (e) {}
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="Alerting & Webhook Engine"
        subtitle="Manage statistical alert rules, active incidents, and automated webhook dispatchers"
        onRefresh={loadData}
        isRefreshing={loading}
      />

      <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
        
        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('alerts')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'alerts'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-400 hover:text-slate-200 bg-slate-900'
              }`}
            >
              Active Alerts ({alerts.filter(a => a.status === 'ACTIVE').length})
            </button>
            <button
              onClick={() => setActiveTab('rules')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'rules'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-400 hover:text-slate-200 bg-slate-900'
              }`}
            >
              Alert Rules ({rules.length})
            </button>
            <button
              onClick={() => setActiveTab('webhooks')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all ${
                activeTab === 'webhooks'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-400 hover:text-slate-200 bg-slate-900'
              }`}
            >
              Webhooks & Deliveries ({deliveries.length})
            </button>
          </div>

          <div>
            {activeTab === 'rules' && (
              <button
                onClick={() => setShowRuleModal(true)}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>New Rule</span>
              </button>
            )}
            {activeTab === 'webhooks' && (
              <button
                onClick={() => setShowWebhookModal(true)}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Add Webhook</span>
              </button>
            )}
          </div>
        </div>

        {/* ================= TAB 1: ALERTS ================= */}
        {activeTab === 'alerts' && (
          <div className="space-y-4">
            {alerts.length === 0 ? (
              <div className="p-12 bg-[#111827] rounded-xl border border-slate-800 text-center text-slate-500 text-xs">
                <Bell className="w-10 h-10 mx-auto mb-2 text-slate-600" />
                <p className="font-semibold text-slate-300">No Incidents Triggered</p>
                <p className="text-slate-500 mt-1">When an anomaly occurs, alert incidents are automatically published here.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {alerts.map((alt) => {
                  const isActive = alt.status === 'ACTIVE';

                  return (
                    <div
                      key={alt.alertId}
                      className={`p-5 rounded-xl border transition-all ${
                        isActive
                          ? 'bg-[#111827] border-rose-500/40 shadow-lg shadow-rose-950/20'
                          : 'bg-slate-900/50 border-slate-800 opacity-70'
                      }`}
                    >
                      <div className="flex items-start justify-between pb-3 border-b border-slate-800">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                              isActive ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' : 'bg-slate-800 text-slate-400'
                            }`}>
                              {alt.status}
                            </span>
                            <span className="text-sm font-bold text-white tracking-tight">{alt.service}</span>
                          </div>
                          <p className="text-[11px] text-slate-400 font-mono mt-1">
                            Alert ID: {alt.alertId} • Metric: {alt.metric}
                          </p>
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono">
                          {alt.createdAt ? new Date(alt.createdAt).toLocaleTimeString() : '-'}
                        </span>
                      </div>

                      <div className="my-3 text-xs text-slate-300 font-mono bg-slate-950 p-3 rounded-lg border border-slate-800/80">
                        <div className="flex justify-between mb-1">
                          <span className="text-slate-500">Current Value:</span>
                          <span className="text-rose-400 font-bold">{alt.currentValue}</span>
                        </div>
                        <div className="flex justify-between mb-1">
                          <span className="text-slate-500">Baseline Mean:</span>
                          <span className="text-slate-200">{alt.baseline}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Z-Score:</span>
                          <span className="text-amber-400 font-bold">{alt.zScore}</span>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                        <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                          <span className={`w-2 h-2 rounded-full ${
                            alt.webhookDelivery?.success ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}></span>
                          <span>Webhook: {alt.webhookDelivery?.success ? 'Delivered' : 'Queued/Simulated'}</span>
                        </div>

                        {isActive && (
                          <button
                            onClick={() => handleResolveAlert(alt.alertId)}
                            className="px-3 py-1 rounded bg-slate-800 hover:bg-emerald-600 text-slate-200 hover:text-white text-xs font-semibold transition-colors flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Resolve</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: RULES ================= */}
        {activeTab === 'rules' && (
          <div className="bg-[#111827] rounded-xl border border-slate-800 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-800 bg-slate-900/50 flex items-center justify-between text-xs text-slate-400 font-mono">
              <span>Configured Anomaly & Alert Rules</span>
              <span>MongoDB Rules Store</span>
            </div>

            {rules.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                No custom alert rules configured yet. Click 'New Rule' to define threshold boundaries.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900/80 text-[10px] font-mono uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4">Rule Name</th>
                    <th className="py-2.5 px-3">Service</th>
                    <th className="py-2.5 px-3">Metric</th>
                    <th className="py-2.5 px-3">Condition</th>
                    <th className="py-2.5 px-3">Severity</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 font-mono text-[11px]">
                  {rules.map((rule) => (
                    <tr key={rule._id} className="hover:bg-slate-800/40">
                      <td className="py-3 px-4 text-white font-sans font-semibold">{rule.name}</td>
                      <td className="py-3 px-3 text-indigo-400">{rule.service}</td>
                      <td className="py-3 px-3 text-slate-300">{rule.metric}</td>
                      <td className="py-3 px-3 text-amber-400">|Z-Score| &gt; {rule.threshold}</td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          {rule.severity}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          onClick={() => handleDeleteRule(rule._id)}
                          className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* ================= TAB 3: WEBHOOKS ================= */}
        {activeTab === 'webhooks' && (
          <div className="space-y-6">
            
            {/* Configured Endpoints */}
            <div className="bg-[#111827] rounded-xl border border-slate-800 p-5">
              <h3 className="text-sm font-bold text-white mb-3">Configured Webhook Targets</h3>
              <div className="space-y-2 font-mono text-xs">
                {webhooks.length === 0 ? (
                  <p className="text-slate-500 text-xs">No webhooks added. Alerts will send to default local receiver.</p>
                ) : (
                  webhooks.map((wh) => (
                    <div key={wh._id} className="p-3 bg-slate-900 rounded-lg border border-slate-800 flex items-center justify-between">
                      <div>
                        <div className="text-white font-bold">{wh.name}</div>
                        <div className="text-indigo-400 text-[11px]">{wh.url}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-emerald-400 text-[10px] bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30">
                          ENABLED
                        </span>
                        <button
                          onClick={() => handleDeleteWebhook(wh._id)}
                          className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Delivery Logs */}
            <div className="bg-[#111827] rounded-xl border border-slate-800 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-800 bg-slate-900/50 text-xs text-slate-400 font-mono">
                Webhook Delivery Log & Exponential Backoff Retries
              </div>
              <div className="divide-y divide-slate-800 font-mono text-xs max-h-64 overflow-y-auto">
                {deliveries.length === 0 ? (
                  <div className="p-6 text-center text-slate-500 text-xs">
                    No webhooks dispatched yet.
                  </div>
                ) : (
                  deliveries.map((d, i) => (
                    <div key={i} className="p-3 flex items-center justify-between hover:bg-slate-800/40">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            d.success ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                          }`}>
                            HTTP {d.responseStatus || 200}
                          </span>
                          <span className="text-white font-semibold">{d.service}</span>
                        </div>
                        <span className="text-slate-500 text-[10px] mt-0.5 block">{d.webhookUrl}</span>
                      </div>
                      <div className="text-right text-[11px] text-slate-400">
                        <span>Attempts: {d.attempts || 1}</span>
                        <span className="block text-[10px] text-slate-500">
                          {d.lastAttempt ? new Date(d.lastAttempt).toLocaleTimeString() : '-'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

          </div>
        )}

      </div>

      {/* New Rule Modal */}
      {showRuleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <form onSubmit={handleCreateRule} className="bg-[#111827] border border-slate-700 rounded-xl p-6 w-full max-w-md space-y-4">
            <h3 className="text-sm font-bold text-white">Create Anomaly Alert Rule</h3>
            
            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">Rule Name</label>
              <input
                type="text"
                required
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="e.g. Payment Error Rate Spike"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">Target Service</label>
                <select
                  value={ruleService}
                  onChange={(e) => setRuleService(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                >
                  {SERVICES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">Metric</label>
                <select
                  value={ruleMetric}
                  onChange={(e) => setRuleMetric(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                >
                  <option value="error_rate">Error Rate (%)</option>
                  <option value="latency">Latency (ms)</option>
                  <option value="request_volume">Request Volume</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">Z-Score Threshold</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={ruleThreshold}
                  onChange={(e) => setRuleThreshold(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">Severity</label>
                <select
                  value={ruleSeverity}
                  onChange={(e) => setRuleSeverity(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
                >
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowRuleModal(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
              >
                Save Rule
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Webhook Modal */}
      {showWebhookModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <form onSubmit={handleCreateWebhook} className="bg-[#111827] border border-slate-700 rounded-xl p-6 w-full max-w-md space-y-4">
            <h3 className="text-sm font-bold text-white">Add Webhook Endpoint</h3>
            
            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">Webhook Name</label>
              <input
                type="text"
                required
                value={webhookName}
                onChange={(e) => setWebhookName(e.target.value)}
                placeholder="e.g. Slack Incident Channel / PagerDuty"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
              />
            </div>

            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1">Webhook URL</label>
              <input
                type="url"
                required
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://hooks.slack.com/services/..."
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowWebhookModal(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
              >
                Add Endpoint
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
