import React, { useState, useEffect } from 'react';
import { Play, Square, AlertOctagon, RefreshCw, CheckCircle2, Sliders, Shield, Zap, Sparkles, Activity, Save } from 'lucide-react';
import Header from '../components/Header';
import {
  generateLoad,
  stopLoad,
  triggerPaymentTimeoutSimulation,
  triggerInventoryStockoutSimulation,
  triggerCarrierFailureSimulation,
  resetAllSimulations,
  fetchSimulationStatus,
  fetchSettings,
  updateSettings
} from '../services/api';

export default function Settings() {
  // Load generator state
  const [rps, setRps] = useState(20);
  const [duration, setDuration] = useState(30);
  const [isGenerating, setIsGenerating] = useState(false);
  const [simStatus, setSimStatus] = useState({ isLoadRunning: false, anyFaultActive: false, activeFaults: {} });
  const [feedbackMsg, setFeedbackMsg] = useState('');

  // Thresholds state (persisted in MongoDB/Redis via /api/settings)
  const [zScoreThreshold, setZScoreThreshold] = useState(3.0);
  const [windowMinutes, setWindowMinutes] = useState(5);
  const [adaptationRate, setAdaptationRate] = useState(0.15);
  const [multiSignalMediumThreshold, setMultiSignalMediumThreshold] = useState(50);
  const [mlDetectorEnabled, setMlDetectorEnabled] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const showToast = (msg) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(''), 5500);
  };

  const activeFaultList = [
    simStatus.activeFaults?.payment ? 'payment-service' : null,
    simStatus.activeFaults?.inventory ? 'inventory-service' : null,
    simStatus.activeFaults?.shipping ? 'shipping-service' : null
  ].filter(Boolean);

  const loadConfigAndStatus = async () => {
    try {
      const [settingsRes, simRes] = await Promise.all([
        fetchSettings().catch(() => null),
        fetchSimulationStatus().catch(() => null)
      ]);
      if (settingsRes?.data?.settings) {
        const s = settingsRes.data.settings;
        if (s.zScoreThreshold !== undefined) setZScoreThreshold(s.zScoreThreshold);
        if (s.windowMinutes !== undefined) setWindowMinutes(s.windowMinutes);
        if (s.adaptationRate !== undefined) setAdaptationRate(s.adaptationRate);
        if (s.multiSignalMediumThreshold !== undefined) setMultiSignalMediumThreshold(s.multiSignalMediumThreshold);
        if (s.mlDetectorEnabled !== undefined) setMlDetectorEnabled(Boolean(s.mlDetectorEnabled));
      }
      if (simRes?.data) {
        setSimStatus(simRes.data);
        setIsGenerating(Boolean(simRes.data.isLoadRunning));
      }
    } catch (e) {}
  };

  useEffect(() => {
    loadConfigAndStatus();
    const timer = setInterval(() => {
      fetchSimulationStatus()
        .then((res) => {
          if (res?.data) {
            setSimStatus(res.data);
            setIsGenerating(Boolean(res.data.isLoadRunning));
          }
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const handleStartLoad = async () => {
    setIsGenerating(true);
    try {
      const res = await generateLoad({ requestsPerSecond: parseInt(rps, 10), duration: parseInt(duration, 10) });
      showToast(res.data.message || `Started load generation: ${rps} req/s for ${duration}s`);
      loadConfigAndStatus();
    } catch (e) {
      showToast('Could not start load generator. Verify API Gateway is online.');
      setIsGenerating(false);
    }
  };

  const handleStopLoad = async () => {
    try {
      await stopLoad();
      setIsGenerating(false);
      showToast('Load generation stopped');
      loadConfigAndStatus();
    } catch (e) {
      setIsGenerating(false);
    }
  };

  const handleTriggerPaymentFault = async () => {
    try {
      const res = await triggerPaymentTimeoutSimulation({ enabled: true, errorRate: 0.35, latencyMs: 2400 });
      showToast(res.data?.message || 'Triggered Payment Gateway Timeout fault injection. Start load generation to observe real errors & statistical anomalies.');
      loadConfigAndStatus();
    } catch (e) {
      showToast('Error triggering payment fault');
    }
  };

  const handleTriggerInventoryFault = async () => {
    try {
      const res = await triggerInventoryStockoutSimulation({ enabled: true, outOfStockRate: 0.40 });
      showToast(res.data?.message || 'Triggered Inventory Stockout Spike (HTTP 409)');
      loadConfigAndStatus();
    } catch (e) {
      showToast('Error triggering inventory fault');
    }
  };

  const handleTriggerShippingFault = async () => {
    try {
      const res = await triggerCarrierFailureSimulation({ enabled: true, carrierFailureRate: 0.35 });
      showToast(res.data?.message || 'Triggered Shipping Carrier Outage (HTTP 502)');
      loadConfigAndStatus();
    } catch (e) {
      showToast('Error triggering shipping fault');
    }
  };

  const handleReset = async () => {
    try {
      await resetAllSimulations();
      showToast('All microservices reset to normal baseline and active simulation markers cleared.');
      loadConfigAndStatus();
    } catch (e) {
      showToast('Error resetting services');
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await updateSettings({
        zScoreThreshold: Number(zScoreThreshold),
        windowMinutes: Number(windowMinutes),
        adaptationRate: Number(adaptationRate),
        multiSignalMediumThreshold: Number(multiSignalMediumThreshold),
        mlDetectorEnabled: Boolean(mlDetectorEnabled)
      });
      showToast(`Saved configuration to ${res.data?.persistence || 'backend'}! Active thresholds updated.`);
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to save settings (Sign in required for configuration changes).');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="Simulation & System Configuration"
        subtitle="Controlled traffic injection, multi-service failure scenarios, and statistical thresholds"
      />

      <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
        
        {/* Toast Feedback Notification Banner */}
        {feedbackMsg && (
          <div className="p-4 rounded-xl bg-indigo-950/90 border border-indigo-500/50 text-indigo-200 text-xs font-mono flex items-center gap-3 shadow-xl animate-fade-in">
            <Zap className="w-5 h-5 text-indigo-400 shrink-0 animate-pulse" />
            <span className="font-semibold">{feedbackMsg}</span>
          </div>
        )}

        {/* Section 1: Synthetic Load Generator */}
        <div className="p-6 bg-[#111827] border border-slate-800 rounded-xl space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Zap className="w-4 h-4 text-indigo-400" /> Synthetic Traffic Load Generator
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Generates realistic user transactions flowing through the 5 microservices:
                <span className="font-mono text-indigo-300 ml-1">
                  login-service → order-service → payment-service → inventory-service → shipping-service
                </span>
              </p>
            </div>
            {isGenerating && (
              <span className="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 text-xs font-mono font-bold animate-pulse flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 animate-spin" /> GENERATING TRAFFIC
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                Requests Per Second (RPS)
              </label>
              <input
                type="number"
                min="1"
                max="100"
                value={rps}
                onChange={(e) => setRps(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-500 mt-1">Recommended: 15–30 RPS for baseline testing</p>
            </div>

            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                Duration (Seconds)
              </label>
              <input
                type="number"
                min="5"
                max="300"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-500 mt-1">Total requests generated: {rps * duration}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={handleStartLoad}
              disabled={isGenerating}
              className="px-5 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-2 transition-all shadow-md shadow-indigo-600/20 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Start Load Generator</span>
            </button>

            {isGenerating && (
              <button
                onClick={handleStopLoad}
                className="px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-2 transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>

        {/* Section 2: Failure Simulation Scenarios */}
        <div className="p-6 bg-[#111827] border border-slate-800 rounded-xl space-y-5">
          <div className="pb-4 border-b border-slate-800 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <AlertOctagon className="w-4 h-4 text-rose-400" /> Controlled Failure Scenarios (Chaos Lab)
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Inject fault modes directly into live microservices. Simulation triggers record a labeled
                <code className="mx-1 px-1.5 py-0.5 rounded bg-slate-800 text-amber-300">SIMULATION_DIRECT</code>
                event while actual request errors are evaluated independently as
                <code className="mx-1 px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300">STATISTICAL_ENGINE</code>
                anomalies.
              </p>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-mono border ${
              activeFaultList.length > 0
                ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
            }`}>
              {activeFaultList.length > 0
                ? `Active Faults: ${activeFaultList.join(', ')}`
                : 'All Services Healthy'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            
            {/* Fault 1: Payment Gateway Timeout */}
            <div className="p-4 bg-slate-900/90 rounded-xl border border-rose-900/40 flex flex-col justify-between space-y-4 hover:border-rose-500/60 transition-all">
              <div>
                <span className="text-[10px] font-mono font-bold text-rose-400 uppercase tracking-wider">
                  Scenario 1
                </span>
                <h4 className="text-xs font-bold text-white mt-1">Payment Gateway Timeout</h4>
                <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                  Simulates 2400ms downstream gateway latency and 35% PaymentGatewayTimeout exceptions on port 4003.
                </p>
              </div>
              <button
                onClick={handleTriggerPaymentFault}
                className="w-full py-2 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 text-xs font-semibold transition-all shadow-sm"
              >
                Inject Payment Fault
              </button>
            </div>

            {/* Fault 2: Inventory Stockout */}
            <div className="p-4 bg-slate-900/90 rounded-xl border border-amber-900/40 flex flex-col justify-between space-y-4 hover:border-amber-500/60 transition-all">
              <div>
                <span className="text-[10px] font-mono font-bold text-amber-400 uppercase tracking-wider">
                  Scenario 2
                </span>
                <h4 className="text-xs font-bold text-white mt-1">Inventory Stockout Spike</h4>
                <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                  Injects 40% InsufficientInventoryException (HTTP 409) on stock reservation in inventory-service on port 4004.
                </p>
              </div>
              <button
                onClick={handleTriggerInventoryFault}
                className="w-full py-2 rounded-lg bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/40 text-xs font-semibold transition-all shadow-sm"
              >
                Inject Inventory Fault
              </button>
            </div>

            {/* Fault 3: Shipping Carrier Outage */}
            <div className="p-4 bg-slate-900/90 rounded-xl border border-purple-900/40 flex flex-col justify-between space-y-4 hover:border-purple-500/60 transition-all">
              <div>
                <span className="text-[10px] font-mono font-bold text-purple-400 uppercase tracking-wider">
                  Scenario 3
                </span>
                <h4 className="text-xs font-bold text-white mt-1">Shipping Carrier Outage</h4>
                <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                  Triggers 35% CarrierServiceUnavailableException (HTTP 502) in shipping-service on port 4005.
                </p>
              </div>
              <button
                onClick={handleTriggerShippingFault}
                className="w-full py-2 rounded-lg bg-purple-600/20 hover:bg-purple-600 text-purple-300 hover:text-white border border-purple-500/40 text-xs font-semibold transition-all shadow-sm"
              >
                Inject Shipping Fault
              </button>
            </div>

          </div>

          <div className="pt-2">
            <button
              onClick={handleReset}
              className="px-4 py-2.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center gap-2 transition-colors"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Reset All Microservices to Normal Baseline (2% error rate, 45ms latency)</span>
            </button>
          </div>
        </div>

        {/* Section 3: Anomaly Engine Thresholds */}
        <form onSubmit={handleSaveSettings} className="p-6 bg-[#111827] border border-slate-800 rounded-xl space-y-4">
          <div className="pb-4 border-b border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-400" /> Statistical Thresholds & Detector Settings
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Persisted in MongoDB & Redis to tune the live Anomaly Engine and optional Isolation Forest detector.
              </p>
            </div>
            <button
              type="submit"
              disabled={savingSettings}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSettings ? 'Saving...' : 'Save Configuration'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                Z-Score Trigger Threshold
              </label>
              <input
                type="number"
                step="0.1"
                min="1"
                max="15"
                value={zScoreThreshold}
                onChange={(e) => setZScoreThreshold(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-500 mt-1">Default: 3.0 standard deviations</p>
            </div>

            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                Sliding Window (Minutes)
              </label>
              <input
                type="number"
                min="1"
                max="120"
                value={windowMinutes}
                onChange={(e) => setWindowMinutes(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-500 mt-1">Default: 5 minutes</p>
            </div>

            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                EWMA Adaptation Rate (α)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max="0.9"
                value={adaptationRate}
                onChange={(e) => setAdaptationRate(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-500 mt-1">Range: 0.01 – 0.90 (Default: 0.15)</p>
            </div>

            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                Multi-Signal Medium Score
              </label>
              <input
                type="number"
                min="10"
                max="95"
                value={multiSignalMediumThreshold}
                onChange={(e) => setMultiSignalMediumThreshold(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-500 mt-1">Composite score trigger (0–100)</p>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-white">Optional ML Isolation Forest Detector</span>
              <p className="text-[11px] text-slate-400">
                Runs scikit-learn IsolationForest side-by-side once &ge; 20 real observations exist (experimental companion; never replaces Z-score).
              </p>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-200 font-mono">
              <input
                type="checkbox"
                checked={mlDetectorEnabled}
                onChange={(e) => setMlDetectorEnabled(e.target.checked)}
                className="w-4 h-4 rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-indigo-500"
              />
              <span>{mlDetectorEnabled ? 'Enabled' : 'Disabled'}</span>
            </label>
          </div>
        </form>

      </div>
    </div>
  );
}
