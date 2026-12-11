import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert, Sparkles, Terminal, CheckCircle2, Network, Bot } from 'lucide-react';
import Header from '../components/Header';
import EvidenceModal from '../components/EvidenceModal';
import { fetchAnomalies, fetchAnomalyEvidence } from '../services/api';

export default function Anomalies() {
  const navigate = useNavigate();
  const [anomalies, setAnomalies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedAnomaly, setSelectedAnomaly] = useState(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);

  const loadAnomalies = async () => {
    try {
      const res = await fetchAnomalies();
      setAnomalies(res.data.anomalies || []);
    } catch (e) {
      console.error('Failed to load anomalies:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnomalies();
    const interval = setInterval(loadAnomalies, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleOpenEvidence = async (anomaly) => {
    setEvidenceLoading(true);
    try {
      const res = await fetchAnomalyEvidence(anomaly.anomalyId);
      setSelectedAnomaly(res.data);
    } catch (e) {
      setSelectedAnomaly(anomaly);
    } finally {
      setEvidenceLoading(false);
    }
  };

  const getSeverityStyle = (severity) => {
    switch (severity?.toUpperCase()) {
      case 'CRITICAL':
        return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
      case 'HIGH':
        return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
      case 'MEDIUM':
        return 'bg-orange-500/15 text-orange-300 border-orange-500/30';
      default:
        return 'bg-blue-500/15 text-blue-300 border-blue-500/30';
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="Anomalies"
        subtitle="Adaptive Z-Score and multi-signal composite incident detections"
        onRefresh={loadAnomalies}
        isRefreshing={loading}
      />

      <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>
            Detected Events: <strong className="text-white font-mono">{anomalies.length}</strong>
          </span>
          <span className="font-mono text-[11px]">Trigger: |Z| ≥ 3.0 or Composite ≥ 50</span>
        </div>

        {anomalies.length === 0 ? (
          <div className="p-12 rounded-xl bg-[#111827] border border-slate-800 text-center flex flex-col items-center justify-center text-slate-500">
            <ShieldAlert className="w-10 h-10 mb-3 text-slate-600 stroke-[1.5]" />
            <h4 className="text-sm font-semibold text-slate-300">No Anomalies Detected</h4>
            <p className="text-xs text-slate-500 mt-1 max-w-md">
              All services are within normal baseline bounds. Click <strong>Inject Fault</strong> in the header or open the Simulator to trigger a test anomaly.
            </p>
            <button
              onClick={() => navigate('/settings')}
              className="mt-4 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors"
            >
              Open Simulator →
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {anomalies.map((anm) => (
              <div
                key={anm.anomalyId}
                className="bg-[#111827] border border-slate-800 hover:border-slate-700 rounded-xl p-5 flex flex-col justify-between transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between pb-3 border-b border-slate-800">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-white">{anm.service}</span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${getSeverityStyle(anm.severity)}`}>
                          {anm.severity}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                          anm.detectionSource === 'SIMULATION_DIRECT' || anm.isSimulated
                            ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                            : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                        }`}>
                          {anm.detectionSource === 'SIMULATION_DIRECT' || anm.isSimulated ? 'Simulated Trigger' : 'Statistical Engine'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {anm.detectionMethod === 'MULTI_SIGNAL_COMPOSITE' ? 'Multi-Signal' : 'Adaptive Z-Score'} • {anm.detectedAt ? new Date(anm.detectedAt).toLocaleTimeString() : 'Just now'}
                      </p>
                    </div>

                    {anm.baselineInfo && (
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                        anm.baselineInfo.isFrozen
                          ? 'bg-rose-950/30 text-rose-300 border-rose-500/30'
                          : 'bg-emerald-950/30 text-emerald-300 border-emerald-500/30'
                      }`}>
                        {anm.baselineInfo.isFrozen ? 'Baseline Frozen' : `Baseline ${anm.baselineInfo.status || 'READY'}`}
                      </span>
                    )}
                  </div>

                  {/* Multi-Signal Composite Bar */}
                  {anm.multiSignal && (
                    <div className="mt-3 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-slate-400">Composite Score</span>
                        <span className="text-amber-400 font-semibold">{anm.multiSignal.compositeScore} / 100</span>
                      </div>
                      <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            anm.multiSignal.compositeScore >= 80 ? 'bg-rose-500' : (anm.multiSignal.compositeScore >= 50 ? 'bg-amber-500' : 'bg-indigo-500')
                          }`}
                          style={{ width: `${Math.min(anm.multiSignal.compositeScore, 100)}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* 3 Core Stats */}
                  <div className="grid grid-cols-3 gap-2.5 my-3 font-mono text-xs">
                    <div className="p-2.5 bg-slate-900/70 rounded-lg border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">Observed</span>
                      <span className="text-sm font-bold text-rose-400 mt-0.5 block">
                        {anm.metricValue ?? anm.currentValue ?? '-'}{anm.unit || ''}
                      </span>
                    </div>

                    <div className="p-2.5 bg-slate-900/70 rounded-lg border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">Baseline</span>
                      <span className="text-sm font-bold text-slate-300 mt-0.5 block">
                        {anm.rollingMean ?? anm.baseline ?? '-'}{anm.unit || ''}
                      </span>
                    </div>

                    <div className="p-2.5 bg-slate-900/70 rounded-lg border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">Z-Score</span>
                      <span className="text-sm font-bold text-amber-400 mt-0.5 block">
                        {anm.zScore ?? '-'}
                      </span>
                    </div>
                  </div>

                  {anm.mlComparison?.available && (
                    <p className="text-[11px] font-mono text-slate-400 mb-1.5">
                      ML IsolationForest: <span className={anm.mlComparison.isAnomaly ? 'text-amber-300 font-semibold' : 'text-emerald-300'}>
                        {anm.mlComparison.isAnomaly ? 'Outlier Detected' : 'Nominal'} (score {anm.mlComparison.score})
                      </span>
                    </p>
                  )}

                  {anm.shapTopDriver && (
                    <p className="text-[11px] text-indigo-300 font-mono mb-2 truncate">
                      Top Driver: {anm.shapTopDriver.feature} (+{anm.shapTopDriver.contribution})
                    </p>
                  )}

                  {anm.status === 'MITIGATED' && (
                    <div className="p-2 rounded-lg bg-emerald-950/30 border border-emerald-500/30 text-emerald-300 text-xs font-mono mb-2 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Mitigated: {anm.remediationApplied || 'Circuit Breaker Enabled'}</span>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                  <button
                    onClick={() => handleOpenEvidence(anm)}
                    disabled={evidenceLoading}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Evidence</span>
                  </button>

                  <div className="flex items-center gap-2 text-xs">
                    <button
                      onClick={() => navigate(`/investigation?anomalyId=${anm.anomalyId}&service=${anm.service}`)}
                      className="px-2.5 py-1.5 text-slate-300 hover:text-white rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors flex items-center gap-1"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>AI</span>
                    </button>
                    <button
                      onClick={() => navigate(`/propagation?anomalyId=${anm.anomalyId}`)}
                      className="px-2.5 py-1.5 text-slate-300 hover:text-white rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors flex items-center gap-1"
                    >
                      <Network className="w-3.5 h-3.5" />
                      <span>DAG</span>
                    </button>
                    <button
                      onClick={() => navigate(`/logs?service=${anm.service}`)}
                      className="p-1.5 text-slate-400 hover:text-white rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
                      title="View Logs"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selectedAnomaly && (
        <EvidenceModal
          anomaly={selectedAnomaly}
          onClose={() => setSelectedAnomaly(null)}
          onRemediated={() => {
            loadAnomalies();
          }}
        />
      )}
    </div>
  );
}
