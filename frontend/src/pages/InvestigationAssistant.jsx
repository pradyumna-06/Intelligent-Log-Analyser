import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  Bot,
  Send,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Network,
  Terminal,
  Layers,
  Shield,
  HelpCircle,
  ExternalLink,
  ChevronDown,
  RefreshCw,
  Cpu,
  ArrowRight
} from 'lucide-react';
import Header from '../components/Header';
import {
  analyzeInvestigation,
  queryInvestigation,
  fetchInvestigationConfig,
  fetchAnomalies,
  remediateAnomaly
} from '../services/api';

const PRESET_QUESTIONS = [
  'What caused this anomaly?',
  'Which service appears to have failed first?',
  'How did the failure propagate?',
  'Which logs support this hypothesis?',
  'Which traces should I inspect next?',
  'What changed compared with the normal baseline?',
  'What should I check before attempting remediation?'
];

export default function InvestigationAssistant() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialService = searchParams.get('service');
  const initialAnomalyId = searchParams.get('anomalyId');

  const [providerConfig, setProviderConfig] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [selectedAnomalyId, setSelectedAnomalyId] = useState(initialAnomalyId || 'latest');
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [investigation, setInvestigation] = useState(null);

  // Follow-up conversation state
  const [questionInput, setQuestionInput] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [conversation, setConversation] = useState([]);

  // Remediation status
  const [remediating, setRemediating] = useState(false);
  const [remediatedAction, setRemediatedAction] = useState(null);
  const [remediationFeedback, setRemediationFeedback] = useState('');

  const loadData = async () => {
    setLoadError('');
    setAnalyzing(true);
    try {
      const [cfgRes, anmRes] = await Promise.all([
        fetchInvestigationConfig(),
        fetchAnomalies()
      ]);

      setProviderConfig(cfgRes.data);
      const list = anmRes.data.anomalies || [];
      setAnomalies(list);

      const targetId = selectedAnomalyId !== 'latest' ? selectedAnomalyId : list[0]?.anomalyId;
      if (!targetId) {
        setInvestigation(null);
        setConversation([]);
        return;
      }

      const invRes = await analyzeInvestigation({
        anomalyId: targetId,
        service: initialService || list[0]?.service
      });

      setInvestigation(invRes.data);
      setConversation(invRes.data.conversation || []);
    } catch (e) {
      console.error('Failed to load investigation assistant:', e);
      setLoadError(e.response?.data?.error || 'Could not load incident investigation report.');
      setInvestigation(null);
    } finally {
      setLoading(false);
      setAnalyzing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedAnomalyId]);

  const handleAsk = async (textToAsk) => {
    const q = textToAsk || questionInput;
    if (!q || !q.trim() || isAsking || !investigation) return;

    setIsAsking(true);
    setAskError('');
    setQuestionInput('');

    // Optimistically add user turn
    const userMsg = {
      id: `usr-${Date.now()}`,
      question: q,
      answer: null,
      timestamp: new Date().toISOString()
    };
    setConversation(prev => [...prev, userMsg]);

    try {
      const targetId = selectedAnomalyId !== 'latest' ? selectedAnomalyId : (investigation.anomalyId || anomalies[0]?.anomalyId);
      const res = await queryInvestigation({
        anomalyId: targetId,
        investigationId: investigation?.investigationId,
        question: q
      });

      setConversation(res.data.conversation || []);
    } catch (e) {
      console.error('Failed to submit question:', e);
      setAskError(e.response?.data?.error || 'Follow-up query failed.');
      setConversation(prev => prev.filter(m => m.id !== userMsg.id));
    } finally {
      setIsAsking(false);
    }
  };

  const handleExecuteRemediation = async (action) => {
    if (!action || remediating || !investigation?.anomalyId) return;
    setRemediating(true);
    setRemediationFeedback('');
    try {
      await remediateAnomaly(investigation.anomalyId, {
        actionKey: action.actionKey || action.title,
        actionTitle: action.title
      });
      setRemediatedAction(action.title);
      setRemediationFeedback(`Applied mitigation: ${action.title}`);
    } catch (e) {
      console.error('Remediation error:', e);
      setRemediationFeedback(e.response?.data?.error || 'Remediation requires Operator sign-in.');
    } finally {
      setRemediating(false);
    }
  };

  const report = investigation?.report || {};

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="AI Investigation Assistant"
        subtitle="Automated root-cause hypotheses, failure cascades, and interactive SRE dialogue"
        onRefresh={loadData}
        isRefreshing={loading}
      />

      <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
        
        {/* Provider Banner & Incident Selector */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 rounded-xl bg-[#111827] border border-slate-800 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-indigo-600/20 text-indigo-400">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                  AI Investigation Engine:
                </h3>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                  (investigation ? investigation.isFallback : providerConfig?.isFallback)
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                }`}>
                  {investigation
                    ? (investigation.isFallback
                        ? `Deterministic Fallback (${investigation.provider})`
                        : `Live LLM: ${investigation.provider} / ${investigation.model}`)
                    : (providerConfig?.displayName || 'Checking Provider...')}
                </span>
                {investigation?.investigationId && (
                  <span className="text-[10px] font-mono text-slate-400 px-2 py-0.5 rounded bg-slate-900 border border-slate-800">
                    ID: {investigation.investigationId}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {investigation?.fallbackReason
                  ? `Fallback active: ${investigation.fallbackReason}`
                  : (providerConfig?.notice || 'Evidence-grounded root cause analysis and interactive dialogue.')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-400 font-mono">Incident:</label>
            <select
              value={selectedAnomalyId}
              onChange={(e) => setSelectedAnomalyId(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="latest">Latest Active Incident</option>
              {anomalies.map(a => (
                <option key={a.anomalyId} value={a.anomalyId}>
                  {a.service} ({a.metric || a.metricType}) - {a.severity}
                </option>
              ))}
            </select>

            <button
              onClick={() => navigate('/propagation')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors font-mono"
            >
              <Network className="w-3.5 h-3.5" />
              <span>Propagation DAG</span>
            </button>
          </div>
        </div>

        {/* Loading / Empty / Error States */}
        {analyzing && !investigation ? (
          <div className="p-12 rounded-xl bg-[#111827] border border-slate-800 text-center space-y-3">
            <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin mx-auto" />
            <p className="text-sm font-semibold text-white">Gathering Incident Evidence &amp; Generating Report...</p>
            <p className="text-xs text-slate-400 font-mono">Retrieving logs, spans, adaptive baselines, and propagation topology.</p>
          </div>
        ) : !investigation ? (
          <div className="p-12 rounded-xl bg-[#111827] border border-slate-800 text-center space-y-3">
            <Bot className="w-10 h-10 text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">
              {loadError || 'No Active Anomalies Available to Investigate'}
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Real investigations require an observed anomaly record (missing anomalies are never fabricated). Generate traffic or inject a fault to trigger an incident.
            </p>
          </div>
        ) : (
        /* Structured Incident Report & Interactive Dialogue Grid */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

          {/* Left Column (7 cols): 13-Section Structured SRE Investigation Report */}
          <div className="lg:col-span-7 space-y-5">

            {/* 1-3. Incident Summary, What Happened, Why Did It Happen & Impact */}
            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 shadow-xl space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  1–3. Incident Summary, Narrative &amp; Impact
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                  report.severity === 'CRITICAL' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                }`}>
                  {report.severity || 'HIGH'} SEVERITY
                </span>
              </div>

              <p className="text-sm text-slate-100 font-medium leading-relaxed">
                {report.incidentSummary}
              </p>

              {report.whatHappened && (
                <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 text-xs">
                  <span className="text-[10px] font-mono uppercase text-indigo-400 font-bold block mb-1">What Happened</span>
                  <p className="text-slate-300 leading-relaxed">{report.whatHappened}</p>
                </div>
              )}

              {report.whyItHappened && (
                <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 text-xs">
                  <span className="text-[10px] font-mono uppercase text-amber-400 font-bold block mb-1">Why Did It Happen</span>
                  <p className="text-slate-300 leading-relaxed">{report.whyItHappened}</p>
                </div>
              )}

              <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 text-xs text-slate-300 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-white block">Operational Impact</span>
                  <span className="text-slate-400 leading-relaxed text-[11px]">
                    {report.operationalImpact || 'Impact scoped to affected service window telemetry.'}
                  </span>
                </div>
              </div>

              {/* 6. Affected Microservices */}
              <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-xs">
                <span className="text-slate-500 text-[11px]">Origin:</span>
                <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold">
                  {report.affectedServices?.origin || investigation.service}
                </span>

                {report.affectedServices?.direct?.length > 0 && (
                  <>
                    <span className="text-slate-500 text-[11px] ml-1">Direct:</span>
                    {report.affectedServices.direct.map(s => (
                      <span key={s} className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                        {s}
                      </span>
                    ))}
                  </>
                )}

                {report.affectedServices?.indirect?.length > 0 && (
                  <>
                    <span className="text-slate-500 text-[11px] ml-1">Indirect:</span>
                    {report.affectedServices.indirect.map(s => (
                      <span key={s} className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                        {s}
                      </span>
                    ))}
                  </>
                )}
              </div>
            </div>

            {/* 4–5. Root Cause Candidates, Confidence & Epistemic Separation */}
            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 shadow-xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                  4–5. Root Cause Hypotheses &amp; Evidence Quality
                </h4>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                  Quality: {report.confidenceAssessment?.level || (report.confidence >= 0.75 ? 'HIGH' : 'MODERATE')}
                  {typeof report.confidence === 'number' ? ` (${Math.round(report.confidence * 100)}%)` : ''}
                </span>
              </div>

              {report.mostLikelyRootCause && (
                <div className="p-3 rounded-lg bg-indigo-950/30 border border-indigo-500/30 text-xs text-slate-200">
                  <span className="text-[10px] font-mono uppercase text-indigo-300 font-bold block mb-1">
                    Most Likely Root Cause ({typeof report.mostLikelyRootCause === 'object' ? `${report.mostLikelyRootCause.service} · ${report.mostLikelyRootCause.status}` : 'Summary'})
                  </span>
                  {typeof report.mostLikelyRootCause === 'object'
                    ? (report.mostLikelyRootCause.hypothesis || report.mostLikelyRootCause.reason)
                    : report.mostLikelyRootCause}
                </div>
              )}

              {(report.confidenceAssessment?.rationale || report.uncertaintyNotes) && (
                <p className="text-[11px] font-mono text-slate-400">
                  {report.confidenceAssessment?.rationale || report.uncertaintyNotes}
                </p>
              )}

              {(report.confidenceAssessment?.missingEvidence || []).length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-950/20 border border-amber-500/30 text-[11px] font-mono text-amber-200">
                  <strong>Missing Telemetry Notice:</strong> {report.confidenceAssessment.missingEvidence.join('; ')}
                </div>
              )}

              <div className="space-y-3">
                {(report.rootCauseCandidates || []).map((rc) => (
                  <div key={rc.rank} className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-indigo-600/30 text-indigo-400 flex items-center justify-center text-xs font-mono font-bold">
                          {rc.rank}
                        </span>
                        <span className="text-xs font-bold text-white font-mono">{rc.candidateService}</span>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400">
                        Evidence Score: <strong className="text-indigo-300">{((rc.confidence || 0.5) * 100).toFixed(0)}%</strong>
                      </span>
                    </div>

                    <p className="text-xs text-slate-200 leading-relaxed font-medium">
                      {rc.hypothesis}
                    </p>

                    <div className="p-2.5 rounded bg-slate-950/60 border border-slate-800 text-[11px] text-slate-400 font-mono space-y-1">
                      <span className="text-indigo-400 block font-bold">Supporting Evidence:</span>
                      <p>{rc.primaryEvidence}</p>
                    </div>

                    {rc.supportingData && rc.supportingData.length > 0 && (
                      <ul className="text-[11px] text-slate-400 space-y-1 pl-4 list-disc font-mono">
                        {rc.supportingData.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>

              {/* Epistemic Distinction: Facts vs Stats vs Hypotheses vs Actions */}
              {report.epistemicBreakdown && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800 text-[11px]">
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                    <span className="font-mono font-bold text-emerald-400 uppercase block mb-1">Observed Facts</span>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                      {(report.epistemicBreakdown.observedFacts || []).slice(0, 4).map((x, i) => <li key={i}>{x}</li>)}
                    </ul>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                    <span className="font-mono font-bold text-cyan-400 uppercase block mb-1">Calculated Statistics</span>
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                      {(report.epistemicBreakdown.calculatedStats || []).slice(0, 4).map((x, i) => <li key={i}>{x}</li>)}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* 7–10. Propagation Summary, Contributing Factors & Alternatives */}
            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 shadow-xl space-y-3 text-xs">
              <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 pb-2 border-b border-slate-800">
                7–10. Propagation Summary, Contributing Factors &amp; Alternatives
              </h4>
              {report.failurePropagationSummary && (
                <p className="text-slate-300 leading-relaxed">{report.failurePropagationSummary}</p>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                  <span className="text-[10px] font-mono uppercase text-amber-400 font-bold block mb-1">Contributing Factors</span>
                  <ul className="list-disc pl-4 space-y-1 text-slate-300 text-[11px]">
                    {(report.contributingFactors || []).map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
                <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                  <span className="text-[10px] font-mono uppercase text-slate-400 font-bold block mb-1">Alternative Possible Causes</span>
                  <ul className="list-disc pl-4 space-y-1 text-slate-300 text-[11px]">
                    {(report.alternativeExplanations || []).map((a, i) => <li key={i}>{a}</li>)}
                  </ul>
                </div>
              </div>

              {/* 8. Log & Trace References */}
              {((report.references?.traceIds?.length || 0) > 0 || (report.relevantLogsAndTraces?.logsCount || 0) > 0) && (
                <div className="flex flex-wrap gap-2 pt-2">
                  {(report.references?.traceIds || []).slice(0, 4).map((tid) => (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => navigate(`/traces?traceId=${encodeURIComponent(tid)}`)}
                      className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-mono text-indigo-300 flex items-center gap-1"
                    >
                      <span>Trace: {tid}</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => navigate(`/logs?service=${encodeURIComponent(investigation.service)}`)}
                    className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-mono text-emerald-300 flex items-center gap-1"
                  >
                    <span>Explore Service Logs ({report.relevantLogsAndTraces?.logsCount || 0})</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Chronological Incident Event Timeline */}
            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-indigo-400" />
                  Incident Event Timeline
                </h4>
                <span className="text-xs font-mono text-slate-500">Observed Sequence</span>
              </div>

              <div className="space-y-2.5 font-mono text-xs">
                {(report.timeline || []).length === 0 && (
                  <p className="text-slate-500 text-[11px]">No individual log sequence events within the correlation window.</p>
                )}
                {(report.timeline || []).map((step, idx) => (
                  <div key={idx} className="flex items-start gap-3 p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="w-5 h-5 rounded bg-slate-800 text-slate-400 flex items-center justify-center text-[10px] shrink-0 font-bold">
                      {step.step || idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between text-[11px] mb-0.5">
                        <span className="font-bold text-white truncate">{step.service}</span>
                        <span className="text-slate-500">{step.timestamp ? new Date(step.timestamp).toLocaleTimeString() : '-'}</span>
                      </div>
                      <p className="text-slate-300 text-[11px] truncate">
                        <span className="text-rose-400 font-bold mr-1.5">{step.errorType || 'EVENT'}:</span>
                        {step.message}
                      </p>
                      {step.traceId && (
                        <button
                          type="button"
                          onClick={() => navigate(`/traces?traceId=${encodeURIComponent(step.traceId)}`)}
                          className="text-[10px] text-indigo-400 hover:underline block mt-0.5 truncate"
                        >
                          Trace: {step.traceId}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 11–13. Recommended Remediations, Preventive Measures & Next Steps */}
            <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-400" />
                  11–13. Remediations, Prevention &amp; Next Steps
                </h4>
                <span className="text-xs font-mono text-slate-500">Advisory Only (Requires Confirmation)</span>
              </div>

              {remediationFeedback && (
                <div className="p-2.5 rounded-lg bg-slate-900 border border-indigo-500/30 text-xs font-mono text-indigo-200">
                  {remediationFeedback}
                </div>
              )}

              <div className="space-y-3">
                {(report.suggestedRemediations || []).map((rem) => (
                  <div
                    key={rem.id || rem.title}
                    className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold border ${
                          rem.type === 'AUTOMATED' ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}>
                          {rem.type || 'MANUAL'}
                        </span>
                        <h5 className="text-xs font-bold text-white">{rem.title}</h5>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {rem.description}
                      </p>
                    </div>

                    {rem.type === 'AUTOMATED' && (
                      <button
                        onClick={() => handleExecuteRemediation(rem)}
                        disabled={remediating || remediatedAction === rem.title}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-all font-mono ${
                          remediatedAction === rem.title
                            ? 'bg-emerald-600 text-white cursor-default'
                            : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30'
                        }`}
                      >
                        {remediatedAction === rem.title ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Action Applied</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Apply Action</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {(report.preventiveMeasures?.length > 0 || (report.suggestedNextSteps || report.recommendedInvestigationSteps)?.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800 text-[11px]">
                  <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="text-[10px] font-mono uppercase text-emerald-400 font-bold block mb-1">Preventive Measures</span>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {(report.preventiveMeasures || []).map((p, i) => <li key={i}>{p}</li>)}
                    </ul>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                    <span className="text-[10px] font-mono uppercase text-indigo-400 font-bold block mb-1">Next Investigation Steps</span>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {(report.suggestedNextSteps || report.recommendedInvestigationSteps || []).map((n, i) => <li key={i}>{n}</li>)}
                    </ul>
                  </div>
                </div>
              )}
            </div>

          </div>

          {/* Right Column (5 cols): Interactive Conversational Investigation Chat */}
          <div className="lg:col-span-5 flex flex-col h-[780px] p-5 rounded-xl bg-[#111827] border border-slate-800 shadow-xl">
            
            {/* Chat Header */}
            <div className="pb-3 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-indigo-400" />
                <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
                  Interactive Investigation Dialogue
                </h4>
              </div>
              <span className="text-[10px] font-mono text-slate-500">
                {investigation.isFallback ? 'Deterministic Grounded Chat' : `LLM Chat (${investigation.provider})`}
              </span>
            </div>

            {askError && (
              <div className="mt-2 p-2 rounded bg-rose-950/30 border border-rose-500/30 text-[11px] font-mono text-rose-300">
                {askError}
              </div>
            )}

            {/* Conversation Messages */}
            <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
              {/* Initial Assistant Welcome */}
              <div className="flex gap-2.5 items-start">
                <div className="w-7 h-7 rounded-lg bg-indigo-600/20 text-indigo-400 flex items-center justify-center shrink-0 text-xs font-bold font-mono">
                  AI
                </div>
                <div className="flex-1 p-3.5 rounded-xl rounded-tl-none bg-slate-900 border border-slate-800 text-xs text-slate-300 leading-relaxed">
                  <span className="text-indigo-300 font-bold block mb-1">Incident Investigator</span>
                  I have analyzed incident <code className="text-indigo-300">{investigation.anomalyId}</code> on <strong>{investigation.service}</strong>. Ask follow-up questions in natural language grounded in this incident&apos;s telemetry.
                </div>
              </div>

              {/* Dialogue History */}
              {conversation.map((turn, idx) => (
                <div key={turn.id || idx} className="space-y-3">
                  {/* User Question */}
                  <div className="flex justify-end">
                    <div className="max-w-[85%] p-3 rounded-xl rounded-tr-none bg-indigo-600 text-white text-xs font-medium leading-relaxed shadow-md shadow-indigo-600/20">
                      {turn.question}
                    </div>
                  </div>

                  {/* Assistant Answer */}
                  {turn.answer ? (
                    <div className="flex gap-2.5 items-start">
                      <div className="w-7 h-7 rounded-lg bg-indigo-600/20 text-indigo-400 flex items-center justify-center shrink-0 text-xs font-bold font-mono">
                        AI
                      </div>
                      <div className="flex-1 p-3.5 rounded-xl rounded-tl-none bg-slate-900 border border-slate-800 text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mb-1.5 pb-1 border-b border-slate-800/70">
                          <span>{turn.isFallback ? `Deterministic Fallback (${turn.provider || 'fallback'})` : `${turn.provider} · ${turn.model}`}</span>
                        </div>
                        {turn.answer}

                        {/* Relevant Links if provided */}
                        {turn.relevantLinks && turn.relevantLinks.length > 0 && (
                          <div className="flex flex-wrap gap-2 mt-3 pt-2.5 border-t border-slate-800">
                            {turn.relevantLinks.map((link, lIdx) => (
                              <button
                                key={lIdx}
                                onClick={() => navigate(link.url)}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 text-[10px] font-mono flex items-center gap-1 transition-colors"
                              >
                                <span>{link.label}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2.5 items-center text-xs text-slate-500 font-mono pl-9">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                      <span>Reasoning over evidence...</span>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Quick Prompt Chips */}
            <div className="pt-2 pb-3 border-t border-slate-800/80">
              <span className="text-[10px] font-mono text-slate-500 block mb-1.5 uppercase">Suggested Questions:</span>
              <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {PRESET_QUESTIONS.slice(0, 4).map((q, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleAsk(q)}
                    disabled={isAsking}
                    className="px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-mono whitespace-nowrap transition-colors border border-slate-700 shrink-0"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Question Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAsk();
              }}
              className="flex items-center gap-2 pt-2"
            >
              <input
                type="text"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                placeholder="Ask about root cause, traces, or baseline..."
                disabled={isAsking}
                className="flex-1 px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
              />
              <button
                type="submit"
                disabled={!questionInput.trim() || isAsking}
                className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>

          </div>

        </div>
        )}

      </div>
    </div>
  );
}
