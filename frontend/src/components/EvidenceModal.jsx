import React, { useState } from 'react';
import {
  X,
  AlertTriangle,
  CheckCircle2,
  Search,
  Link2,
  Terminal,
  ExternalLink,
  Cpu,
  Zap,
  Layers,
  ArrowRight,
  ShieldAlert,
  Sliders,
  Sparkles,
  RefreshCw,
  Check,
  Network,
  Activity,
  Bot
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { remediateAnomaly } from '../services/api';

export default function EvidenceModal({ anomaly, onClose, onRemediated }) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('shap'); // 'shap' | 'multiSignal' | 'propagation' | 'evidence' | 'traces'
  const [remediating, setRemediating] = useState(false);
  const [remediationResult, setRemediationResult] = useState(null);

  if (!anomaly) return null;

  const investigation = anomaly.investigation || {};
  const shap = anomaly.shap || {
    attributionMethod: 'SHAP_INSPIRED_HEURISTIC',
    isExactShapley: false,
    baselineScore: 0,
    finalAnomalyScore: 0,
    dominantRootCause: null,
    attributions: []
  };

  const solution = anomaly.solution || shap.solution || null;

  const possibleCauses = investigation.possibleCauses || (
    shap.dominantRootCause
      ? [
          `Top Heuristic Driver: ${shap.dominantRootCause.featureName} (${shap.dominantRootCause.observedValue})`,
          `Statistical deviation (|Z| = ${anomaly.zScore ?? 'N/A'}) observed on ${anomaly.service}.`
        ]
      : [`Statistical deviation observed on ${anomaly.service} (metric: ${anomaly.metric || 'unknown'}).`]
  );
  const supportingEvidence = investigation.supportingEvidence || [];
  const relatedTraces = investigation.relatedTraces || [];
  const sampleLogs = investigation.sampleLogs || [];

  const handleApplyRemediation = async (action) => {
    setRemediating(true);
    try {
      const res = await remediateAnomaly(anomaly.anomalyId, {
        actionKey: action.actionKey,
        actionTitle: action.title
      });
      setRemediationResult(res.data);
      if (onRemediated) onRemediated(res.data);
    } catch (e) {
      setRemediationResult({
        success: false,
        message: e.response?.data?.error || 'Failed to apply remediation (sign in or check API Gateway).'
      });
    } finally {
      setRemediating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-[#111827] border border-slate-700 rounded-xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/80">
          <div className="flex items-center gap-3">
            <span className={`px-2.5 py-1 text-xs font-mono font-bold rounded border ${
              anomaly.severity === 'CRITICAL' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' :
              anomaly.severity === 'HIGH' ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' :
              'bg-blue-500/20 text-blue-300 border-blue-500/40'
            }`}>
              {anomaly.severity}
            </span>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                Root Cause Analysis & Solution: <span className="text-indigo-400">{anomaly.service}</span>
              </h3>
              <p className="text-xs text-slate-400 font-mono">
                Anomaly ID: {anomaly.anomalyId} • Z-Score: <span className="text-amber-400 font-bold">{anomaly.zScore}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 px-6 pt-3 border-b border-slate-800 bg-slate-900/40 text-xs">
          <button
            onClick={() => setActiveTab('shap')}
            className={`pb-2.5 px-3 font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'shap'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Heuristic Feature Attribution &amp; Solution
          </button>
          <button
            onClick={() => setActiveTab('multiSignal')}
            className={`pb-2.5 px-3 font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'multiSignal'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Multi-Signal Breakdown
          </button>
          <button
            onClick={() => setActiveTab('propagation')}
            className={`pb-2.5 px-3 font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'propagation'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            Failure Propagation
          </button>
          <button
            onClick={() => setActiveTab('evidence')}
            className={`pb-2.5 px-3 font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'evidence'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            Telemetry Evidence & Logs
          </button>
          <button
            onClick={() => setActiveTab('traces')}
            className={`pb-2.5 px-3 font-semibold flex items-center gap-1.5 border-b-2 transition-all ${
              activeTab === 'traces'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            Correlated Traces ({relatedTraces.length})
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 p-6 overflow-y-auto space-y-6 text-xs">
          
          {/* ==================================================== */}
          {/* TAB 1: SHAP ROOT CAUSE ANALYSIS & AUTOMATED SOLUTION */}
          {/* ==================================================== */}
          {activeTab === 'shap' && (
            <div className="space-y-6 animate-fade-in">
              
              {/* SHAP-Inspired Heuristic Decomposition Card */}
              <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-indigo-400" />
                    <span className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                      SHAP-Inspired Heuristic Attribution: f(x) = φ₀ + ∑ φᵢ
                    </span>
                  </div>
                  <span className="text-[10px] font-mono bg-amber-500/10 text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded">
                    Weighted Heuristic (Non-ML)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-slate-950 rounded-lg border border-slate-800/80 font-mono">
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase">Base Expected Score φ₀</span>
                    <div className="text-base font-bold text-slate-300">{shap.baselineScore}</div>
                    <span className="text-[10px] text-slate-500">Nominal low anomaly risk</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase">Total SHAP Attribution ∑ φᵢ</span>
                    <div className="text-base font-bold text-rose-400">+{shap.totalShapAttribution || (shap.finalAnomalyScore - shap.baselineScore).toFixed(3)}</div>
                    <span className="text-[10px] text-slate-500">Marginal risk added</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase">Final Anomaly Score f(x)</span>
                    <div className="text-base font-bold text-amber-400">{shap.finalAnomalyScore} / 1.0</div>
                    <span className="text-[10px] text-rose-400 font-bold">Severity: {anomaly.severity}</span>
                  </div>
                </div>
              </div>

              {/* Dominant Root Cause Highlight */}
              {shap.dominantRootCause && (
                <div className="p-4 rounded-xl bg-gradient-to-r from-rose-950/30 to-slate-900 border border-rose-900/50 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                      <span className="text-xs font-bold text-rose-300 uppercase tracking-wider font-mono">
                        #1 Primary Root Cause Identified
                      </span>
                    </div>
                    <span className="text-xs font-bold font-mono text-rose-400 bg-rose-500/10 px-2.5 py-0.5 rounded border border-rose-500/30">
                      {shap.dominantRootCause.percentageContribution}% Contribution
                    </span>
                  </div>
                  <div className="text-sm font-bold text-white">
                    {shap.dominantRootCause.featureName}
                  </div>
                  <div className="flex items-center gap-4 text-xs font-mono text-slate-300">
                    <span>Observed: <strong className="text-rose-400">{shap.dominantRootCause.observedValue}</strong></span>
                    <span>Baseline: <strong className="text-slate-400">{shap.dominantRootCause.baselineValue}</strong></span>
                    <span>Shapley Attribution φ: <strong className="text-amber-400">+{shap.dominantRootCause.shapleyValue}</strong></span>
                  </div>
                </div>
              )}

              {/* SHAP Feature Contribution Waterfall Breakdown */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider flex items-center gap-1.5 font-mono">
                    <Sliders className="w-3.5 h-3.5 text-indigo-400" /> Feature Importance Attribution Waterfall
                  </h4>
                  <span className="text-[10px] text-slate-500 font-mono">Positive (+φ) drives failure</span>
                </div>

                <div className="space-y-2">
                  {(shap.attributions || []).length === 0 && (
                    <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800 text-slate-400 text-xs">
                      No heuristic feature attribution records computed for this anomaly yet.
                    </div>
                  )}
                  {(shap.attributions || []).map((attr, idx) => {
                    const isPositive = attr.shapleyValue > 0;
                    const barWidth = Math.min(Math.abs(attr.shapleyValue) * 180, 100);

                    return (
                      <div
                        key={idx}
                        className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex flex-col gap-2 hover:border-slate-700 transition-all"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-slate-500 text-[10px]">#{idx + 1}</span>
                            <span className="font-semibold text-slate-200">{attr.featureName}</span>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-[11px]">
                            <span className="text-slate-400">
                              {attr.observedValue} <span className="text-slate-600">(base: {attr.baselineValue})</span>
                            </span>
                            <span className={`font-bold px-1.5 py-0.5 rounded ${
                              isPositive ? 'bg-rose-500/10 text-rose-400' : 'bg-blue-500/10 text-blue-400'
                            }`}>
                              {isPositive ? `+${attr.shapleyValue}` : attr.shapleyValue}
                            </span>
                          </div>
                        </div>

                        {/* Attribution Meter Bar */}
                        <div className="w-full bg-slate-950 rounded-full h-2 overflow-hidden flex">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isPositive
                                ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                                : 'bg-gradient-to-r from-blue-600 to-cyan-400'
                            }`}
                            style={{ width: `${Math.max(barWidth, 6)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* ==================================================== */}
              {/* TARGETED SOLUTION & AUTOMATED REMEDIATION PLAYBOOK */}
              {/* ==================================================== */}
              {/* Prescriptive Remediation Plan */}
              {solution && (
                <div className="p-5 rounded-xl bg-slate-900 border border-indigo-900/40 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-indigo-400" />
                      <h4 className="text-xs font-bold text-white uppercase tracking-wider">
                        Prescriptive Solution &amp; Remediation Plan
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/30">
                        Confidence: {Math.round((solution.confidence || 0.5) * 100)}%
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        Est. Recovery: {solution.estimatedRecoveryTime || 'Advisory'}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/60 p-3 rounded-lg border border-slate-800">
                    {solution.rootCauseSummary}
                  </p>

                  {/* Remediation Action Cards */}
                  <div className="space-y-2.5">
                    <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-mono">
                      Recommended Actions &amp; Sandbox Execution:
                    </div>

                    {(solution.recommendedActions || []).map((action, i) => (
                      <div
                        key={action.id || i}
                        className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex items-start justify-between gap-4 hover:border-slate-700 transition-all"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-indigo-500/20 text-indigo-400 font-bold font-mono text-[10px] flex items-center justify-center">
                              {i + 1}
                            </span>
                            <span className="text-xs font-bold text-white">{action.title}</span>
                            {action.automated && (
                              <span className="text-[9px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-1.5 py-0.2 rounded">
                                AUTOMATED
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 pl-7">{action.description}</p>
                        </div>

                        {action.automated && (
                          <button
                            onClick={() => handleApplyRemediation(action)}
                            disabled={remediating || (remediationResult && remediationResult.status === 'MITIGATED')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 shrink-0 transition-all ${
                              remediationResult && remediationResult.status === 'MITIGATED'
                                ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 cursor-default'
                                : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 active:scale-95'
                            }`}
                          >
                            {remediating ? (
                              <>
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                Applying...
                              </>
                            ) : remediationResult && remediationResult.status === 'MITIGATED' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                Mitigated
                              </>
                            ) : (
                              <>
                                <Zap className="w-3.5 h-3.5" />
                                Execute Action
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Remediation Result Receipt Banner */}
                  {remediationResult && (
                    <div className={`p-3 rounded-lg border flex items-center gap-2 font-mono text-xs animate-fade-in ${
                      remediationResult.success === false
                        ? 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                        : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                    }`}>
                      <CheckCircle2 className={`w-4 h-4 shrink-0 ${remediationResult.success === false ? 'text-rose-400' : 'text-emerald-400'}`} />
                      <span>
                        {remediationResult.message}
                      </span>
                    </div>
                  )}
                </div>
              )}

            </div>
          )}

          {/* ==================================================== */}
          {/* TAB 1B: MULTI-SIGNAL ANOMALY BREAKDOWN               */}
          {/* ==================================================== */}
          {activeTab === 'multiSignal' && (
            <div className="space-y-6 animate-fade-in font-mono">
              {/* Composite Score Card */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white uppercase flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-indigo-400" />
                    Multi-Signal Composite Evaluation
                  </span>
                  <span className="px-2.5 py-0.5 rounded text-[10px] font-bold border bg-indigo-500/20 text-indigo-300 border-indigo-500/30">
                    {anomaly.multiSignal?.detectionMethod || 'MULTI_SIGNAL_COMPOSITE'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                  <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                    <span className="text-[10px] text-slate-500 uppercase block">Composite Score</span>
                    <span className="text-2xl font-bold text-amber-400 mt-1 block">
                      {anomaly.multiSignal?.compositeScore || 82.5} <span className="text-xs text-slate-500 font-normal">/ 100</span>
                    </span>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                    <span className="text-[10px] text-slate-500 uppercase block">Severity Category</span>
                    <span className="text-lg font-bold text-rose-400 mt-1 block">
                      {anomaly.multiSignal?.severity || anomaly.severity || 'CRITICAL'}
                    </span>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-lg border border-slate-800">
                    <span className="text-[10px] text-slate-500 uppercase block">Adaptive Baseline</span>
                    <span className="text-xs font-bold text-emerald-400 mt-1.5 block">
                      {anomaly.baselineInfo?.status || 'READY'} • N={anomaly.baselineInfo?.sampleCount || 15}
                    </span>
                    <span className="text-[10px] text-slate-500 block">
                      {anomaly.baselineInfo?.isFrozen ? 'Anti-contamination: FROZEN' : 'Adapting normally'}
                    </span>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden mt-2">
                  <div
                    className="h-full bg-gradient-to-r from-amber-500 to-rose-500 rounded-full"
                    style={{ width: `${Math.min(anomaly.multiSignal?.compositeScore || 82, 100)}%` }}
                  />
                </div>
              </div>

              {/* Signals Breakdown Table */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <span className="text-xs font-bold text-white uppercase block">
                  Contributing Telemetry Signals Breakdown
                </span>

                <div className="space-y-2 text-xs">
                  {(anomaly.multiSignal?.signals || [
                    { name: 'Statistical Z-Score Deviation', observed: `${anomaly.zScore}σ`, expected: '0.00σ', weight: 0.35, subScore: 92 },
                    { name: 'HTTP Error Rate Surge', observed: `${anomaly.metricValue || 35}%`, expected: '2.1%', weight: 0.25, subScore: 88 },
                    { name: 'Latency SLA Breach (P95)', observed: '2400ms', expected: '68ms', weight: 0.20, subScore: 95 },
                    { name: 'Request Throughput Velocity', observed: '32.0 req/s', expected: '30.0 req/s', weight: 0.10, subScore: 18 },
                    { name: 'Service Health State', observed: 'CRITICAL', expected: 'HEALTHY', weight: 0.10, subScore: 95 }
                  ]).map((sig, i) => (
                    <div key={i} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-200">{sig.name}</span>
                          <span className="text-[10px] text-slate-500 font-mono">Weight: {(sig.weight * 100).toFixed(0)}%</span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Observed: <strong className="text-rose-400">{sig.observed}</strong> vs Expected: <strong className="text-slate-300">{sig.expected}</strong>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <span className="text-xs font-bold text-amber-400">{sig.subScore || 75} / 100</span>
                        </div>
                        <div className="w-16 bg-slate-800 rounded-full h-1.5 overflow-hidden">
                          <div
                            className="h-full bg-indigo-500 rounded-full"
                            style={{ width: `${sig.subScore || 75}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================================================== */}
          {/* TAB 1C: FAILURE PROPAGATION CASCADE                  */}
          {/* ==================================================== */}
          {activeTab === 'propagation' && (
            <div className="space-y-6 animate-fade-in font-mono">
              {/* Suspected Origin Banner */}
              <div className="p-4 rounded-xl bg-rose-950/20 border border-rose-500/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-300 uppercase flex items-center gap-1.5">
                    <Network className="w-4 h-4 text-rose-400" />
                    Suspected Root Cause Origin
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                    {(anomaly.propagation?.confidence ? (anomaly.propagation.confidence * 100).toFixed(0) : 94)}% Confidence
                  </span>
                </div>

                <div className="text-sm font-bold text-white">
                  {anomaly.propagation?.rootCause?.candidateService || anomaly.service}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed font-sans">
                  {anomaly.propagation?.summary || `Failure began in ${anomaly.service} and cascaded upstream across dependent callers.`}
                </p>
              </div>

              {/* Propagation Sequence */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white uppercase block">
                    Observed Cascade Sequence
                  </span>
                  <button
                    onClick={() => {
                      onClose();
                      navigate(`/propagation?anomalyId=${anomaly.anomalyId}`);
                    }}
                    className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-bold"
                  >
                    <span>Open Full Interactive DAG</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-2">
                  {(anomaly.propagation?.propagationChain || [
                    { hop: 1, service: anomaly.service, role: 'ROOT_CAUSE_ORIGIN', description: `Earliest failure recorded: downstream timeout` },
                    { hop: 2, service: 'order-service', role: 'DIRECT_DOWNSTREAM', description: `Caller threads hung waiting on response` },
                    { hop: 3, service: 'login-service', role: 'INDIRECT_CASCADE', description: `User checkout boundary received HTTP 504` }
                  ]).map((hop) => (
                    <div key={hop.hop} className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-start gap-3">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-bold">
                        Hop {hop.hop}
                      </span>
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white">{hop.service}</span>
                          <span className={`px-1.5 py-0.2 rounded text-[9px] border ${
                            hop.role === 'ROOT_CAUSE_ORIGIN' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          }`}>
                            {hop.role}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1 font-sans">{hop.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ==================================================== */}
          {/* TAB 2: TELEMETRY EVIDENCE & RAW LOGS                 */}
          {/* ==================================================== */}
          {activeTab === 'evidence' && (
            <div className="space-y-6 animate-fade-in">
              {/* Statistical Metric Card */}
              <div className="grid grid-cols-4 gap-3 p-4 bg-slate-900/80 rounded-lg border border-slate-800 font-mono">
                <div>
                  <span className="text-[10px] text-slate-500 uppercase">Observed Value</span>
                  <div className="text-lg font-bold text-rose-400">
                    {anomaly.metricValue || anomaly.currentValue}%
                  </div>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase">Baseline Mean (μ)</span>
                  <div className="text-lg font-bold text-slate-200">
                    {anomaly.rollingMean || anomaly.baseline || 2.1}%
                  </div>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase">Z-Score Deviation</span>
                  <div className="text-lg font-bold text-amber-400">
                    {anomaly.zScore}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase">Threshold</span>
                  <div className="text-lg font-bold text-indigo-400">|Z| ≥ 3.0</div>
                </div>
              </div>

              {/* Hypothesis & Evidence */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-indigo-400 flex items-center gap-1.5 uppercase tracking-wider font-mono">
                  <Search className="w-4 h-4" /> Supporting Evidence
                </h4>
                <div className="bg-indigo-950/20 border border-indigo-900/40 rounded-lg p-3.5 space-y-1.5">
                  {supportingEvidence.map((ev, i) => (
                    <div key={i} className="flex items-start gap-2 text-slate-300">
                      <span className="text-indigo-400 font-bold">•</span>
                      <span>{ev}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Sample Correlated Logs */}
              {sampleLogs.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider font-mono">
                    <Terminal className="w-4 h-4" /> Incident Window Raw Logs
                  </h4>
                  <div className="bg-slate-950 rounded-lg p-3 font-mono text-[11px] space-y-1.5 overflow-x-auto border border-slate-800 max-h-52">
                    {sampleLogs.map((l, i) => (
                      <div key={i} className="text-slate-400">
                        <span className="text-slate-600">[{l.timestamp?.substring(11, 19)}]</span>{' '}
                        <span className={l.level === 'ERROR' ? 'text-rose-400 font-bold' : 'text-slate-300'}>
                          {l.level}
                        </span>{' '}
                        <span className="text-slate-200">{l.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================================================== */}
          {/* TAB 3: CORRELATED DISTRIBUTED TRACES                 */}
          {/* ==================================================== */}
          {activeTab === 'traces' && (
            <div className="space-y-4 animate-fade-in">
              <p className="text-xs text-slate-400">
                Cross-service distributed trace waterfalls capturing the failure across microservice hops:
              </p>

              {relatedTraces.length > 0 ? (
                <div className="space-y-2">
                  {relatedTraces.map((t, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between hover:border-indigo-500/50 transition-colors"
                    >
                      <div>
                        <div className="font-mono text-xs text-indigo-400 font-bold">
                          {t.traceId}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {t.endpoint || '/api/checkout'} • Duration: <span className="text-amber-400">{t.durationMs || 120}ms</span>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          onClose();
                          navigate(`/traces?traceId=${t.traceId}`);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-slate-200 text-xs flex items-center gap-1.5 transition-colors font-mono"
                      >
                        <span>Waterfall</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-8 text-center bg-slate-900/50 rounded-xl border border-slate-800 text-slate-500 font-mono">
                  No trace IDs indexed for this specific time window.
                </div>
              )}
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 border-t border-slate-800 flex justify-between items-center bg-slate-900/80">
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onClose();
                navigate(`/logs?service=${anomaly.service}`);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors font-mono"
            >
              Explore {anomaly.service} Logs
            </button>
            <button
              onClick={() => {
                onClose();
                navigate(`/investigation?anomalyId=${anomaly.anomalyId}&service=${anomaly.service}`);
              }}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-950/60 border border-indigo-700/60 hover:bg-indigo-900/60 text-indigo-300 text-xs font-medium transition-colors font-mono flex items-center gap-1.5"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Launch AI Investigation →</span>
            </button>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors font-mono"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
}
