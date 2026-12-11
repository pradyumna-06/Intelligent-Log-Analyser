import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Sparkles,
  Bot,
  Send,
  CheckCircle2,
  Clock,
  Network,
  Shield,
  ExternalLink,
  RefreshCw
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
  'Which service failed first?',
  'How did the failure propagate?',
  'What should I check before remediation?'
];

let cachedCopilotState = null;

export default function InvestigationAssistant() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialService = searchParams.get('service');
  const initialAnomalyId = searchParams.get('anomalyId');

  const [providerConfig, setProviderConfig] = useState(() => cachedCopilotState?.providerConfig || null);
  const [anomalies, setAnomalies] = useState(() => cachedCopilotState?.anomalies || []);
  const [selectedAnomalyId, setSelectedAnomalyId] = useState(initialAnomalyId || 'latest');
  const [loading, setLoading] = useState(() => !cachedCopilotState);
  const [analyzing, setAnalyzing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [investigation, setInvestigation] = useState(() => cachedCopilotState?.investigation || null);

  const [questionInput, setQuestionInput] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState('');
  const [conversation, setConversation] = useState(() => cachedCopilotState?.conversation || []);

  const [remediating, setRemediating] = useState(false);
  const [remediatedAction, setRemediatedAction] = useState(null);
  const [remediationFeedback, setRemediationFeedback] = useState('');
  const chatEndRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation, isAsking]);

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
      cachedCopilotState = {
        providerConfig: cfgRes.data,
        anomalies: list,
        investigation: invRes.data,
        conversation: invRes.data.conversation || []
      };
    } catch (e) {
      console.error('Failed to load investigation assistant:', e);
      setLoadError(e.response?.data?.error || 'Could not load incident investigation.');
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
      setRemediationFeedback(`Applied: ${action.title}`);
    } catch (e) {
      setRemediationFeedback(e.response?.data?.error || 'Sign in as Operator to apply.');
    } finally {
      setRemediating(false);
    }
  };

  const report = investigation?.report || {};
  const isFallback = investigation ? investigation.isFallback : providerConfig?.isFallback;

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="AI Copilot"
        subtitle="Gemini root-cause analysis"
        onRefresh={loadData}
        isRefreshing={loading}
      />

      <div className="p-5 space-y-4 max-w-7xl mx-auto w-full">
        {/* Compact Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#111827] border border-slate-800">
          <div className="flex items-center gap-2.5">
            <Bot className="w-4 h-4 text-indigo-400 shrink-0" />
            <span className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
              isFallback
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
            }`}>
              {investigation
                ? (investigation.isFallback ? 'Deterministic Fallback' : `${investigation.provider} · ${investigation.model}`)
                : (providerConfig?.displayName || 'Loading...')}
            </span>
            {investigation?.fallbackReason && (
              <span className="text-[11px] text-amber-300/80 truncate max-w-md">{investigation.fallbackReason}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedAnomalyId}
              onChange={(e) => setSelectedAnomalyId(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="latest">Latest Incident</option>
              {anomalies.map(a => (
                <option key={a.anomalyId} value={a.anomalyId}>
                  {a.service} ({a.metric || a.metricType}) · {a.severity}
                </option>
              ))}
            </select>

            <button
              onClick={() => navigate('/propagation')}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <Network className="w-3.5 h-3.5" />
              <span>DAG</span>
            </button>
          </div>
        </div>

        {/* Loading / Empty */}
        {analyzing && !investigation ? (
          <div className="p-10 rounded-xl bg-[#111827] border border-slate-800 text-center space-y-2">
            <RefreshCw className="w-6 h-6 text-indigo-400 animate-spin mx-auto" />
            <p className="text-sm font-medium text-white">Analyzing incident telemetry...</p>
          </div>
        ) : !investigation ? (
          <div className="p-10 rounded-xl bg-[#111827] border border-slate-800 text-center space-y-2">
            <Bot className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm font-medium text-slate-200">
              {loadError || 'No active anomalies to investigate'}
            </p>
            <p className="text-xs text-slate-400">Click Simulate Traffic or Inject Fault in the header to trigger an incident.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Column (7 cols): Crisp Summary, Hypotheses, Timeline, Actions */}
            <div className="lg:col-span-7 space-y-4">
              {/* Summary & Root Cause */}
              <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Incident Summary
                  </span>
                  <div className="flex items-center gap-2">
                    {typeof report.confidence === 'number' && (
                      <span className="text-[11px] font-mono text-slate-400">
                        {Math.round(report.confidence * 100)}% confidence
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                      report.severity === 'CRITICAL' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    }`}>
                      {report.severity || 'HIGH'}
                    </span>
                  </div>
                </div>

                <p className="text-sm text-slate-100 leading-relaxed">{report.incidentSummary}</p>

                {report.mostLikelyRootCause && (
                  <div className="p-3 rounded-lg bg-indigo-950/30 border border-indigo-500/30 text-xs text-slate-200">
                    <span className="text-[10px] font-mono uppercase text-indigo-300 font-bold block mb-0.5">
                      Root Cause · {typeof report.mostLikelyRootCause === 'object' ? report.mostLikelyRootCause.service : investigation.service}
                    </span>
                    {typeof report.mostLikelyRootCause === 'object'
                      ? (report.mostLikelyRootCause.hypothesis || report.mostLikelyRootCause.reason)
                      : report.mostLikelyRootCause}
                  </div>
                )}

                {/* Affected Services & Quick Links */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 font-semibold">
                      {report.affectedServices?.origin || investigation.service}
                    </span>
                    {(report.affectedServices?.direct || []).map(s => (
                      <span key={s} className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        {s}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(report.references?.traceIds || []).slice(0, 1).map((tid) => (
                      <button
                        key={tid}
                        type="button"
                        onClick={() => navigate(`/traces?traceId=${encodeURIComponent(tid)}`)}
                        className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-mono text-indigo-300 flex items-center gap-1"
                      >
                        <span>Trace</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => navigate(`/logs?service=${encodeURIComponent(investigation.service)}`)}
                      className="px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] font-mono text-emerald-300 flex items-center gap-1"
                    >
                      <span>Logs ({report.relevantLogsAndTraces?.logsCount || 0})</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Top Hypotheses */}
              {(report.rootCauseCandidates || []).length > 0 && (
                <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2.5">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                    Hypotheses
                  </h4>
                  <div className="space-y-2">
                    {report.rootCauseCandidates.slice(0, 3).map((rc) => (
                      <div key={rc.rank} className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-white font-mono">
                            #{rc.rank} {rc.candidateService}
                          </span>
                          <span className="font-mono text-indigo-300 text-[11px]">
                            {((rc.confidence || 0.5) * 100).toFixed(0)}%
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">{rc.hypothesis}</p>
                        {rc.primaryEvidence && (
                          <p className="text-[11px] font-mono text-slate-400 truncate">{rc.primaryEvidence}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Compact Timeline */}
              {(report.timeline || []).length > 0 && (
                <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2.5">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-indigo-400" />
                    Timeline
                  </h4>
                  <div className="space-y-1.5 font-mono text-[11px]">
                    {report.timeline.slice(0, 4).map((step, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800">
                        <span className="truncate text-slate-300">
                          <strong className="text-white">{step.service}</strong> · {step.errorType || 'EVENT'}: {step.message}
                        </span>
                        <span className="text-slate-500 shrink-0">
                          {step.timestamp ? new Date(step.timestamp).toLocaleTimeString() : '-'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recommended Remediations */}
              {(report.suggestedRemediations || []).length > 0 && (
                <div className="p-4 rounded-xl bg-[#111827] border border-slate-800 space-y-2.5">
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-emerald-400" />
                    Recommended Actions
                  </h4>

                  {remediationFeedback && (
                    <div className="p-2 rounded bg-slate-900 border border-indigo-500/30 text-xs font-mono text-indigo-200">
                      {remediationFeedback}
                    </div>
                  )}

                  <div className="space-y-2">
                    {report.suggestedRemediations.slice(0, 3).map((rem) => (
                      <div
                        key={rem.id || rem.title}
                        className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <h5 className="text-xs font-semibold text-white">{rem.title}</h5>
                          <p className="text-[11px] text-slate-400 truncate">{rem.description}</p>
                        </div>

                        {rem.type === 'AUTOMATED' && (
                          <button
                            onClick={() => handleExecuteRemediation(rem)}
                            disabled={remediating || remediatedAction === rem.title}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 shrink-0 ${
                              remediatedAction === rem.title
                                ? 'bg-emerald-600 text-white'
                                : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                            }`}
                          >
                            {remediatedAction === rem.title ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Applied</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>Apply</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right Column (5 cols): Interactive Copilot Chat */}
            <div className="lg:col-span-5 flex flex-col h-[620px] p-4 rounded-xl bg-[#111827] border border-slate-800">
              <div className="pb-2.5 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-indigo-400" />
                  <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
                    Copilot Chat
                  </h4>
                </div>
                <span className="text-[10px] font-mono text-slate-500">
                  {investigation.isFallback ? 'Deterministic' : investigation.provider}
                </span>
              </div>

              {askError && (
                <div className="mt-2 p-2 rounded bg-rose-950/30 border border-rose-500/30 text-[11px] font-mono text-rose-300">
                  {askError}
                </div>
              )}

              <div className="flex-1 overflow-y-auto py-3 space-y-3 pr-1">
                {conversation.length === 0 && (
                  <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-400">
                    Ask anything about <strong className="text-slate-200">{investigation.service}</strong> or pick a prompt below.
                  </div>
                )}

                {conversation.map((turn, idx) => (
                  <div key={turn.id || idx} className="space-y-2.5">
                    <div className="flex justify-end">
                      <div className="max-w-[85%] px-3 py-2 rounded-xl rounded-tr-none bg-indigo-600 text-white text-xs leading-relaxed">
                        {turn.question}
                      </div>
                    </div>

                    {turn.answer ? (
                      <div className="flex gap-2 items-start">
                        <div className="w-6 h-6 rounded-md bg-indigo-600/20 text-indigo-400 flex items-center justify-center shrink-0 text-[10px] font-bold font-mono">
                          AI
                        </div>
                        <div className="flex-1 p-3 rounded-xl rounded-tl-none bg-slate-900 border border-slate-800 text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                          {turn.answer.replace(/^#{1,6}\s*/gm, '').replace(/\*\*/g, '')}
                          {turn.relevantLinks && turn.relevantLinks.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2 pt-2 border-t border-slate-800">
                              {turn.relevantLinks.map((link, lIdx) => (
                                <button
                                  key={lIdx}
                                  onClick={() => navigate(link.url)}
                                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-300 text-[10px] font-mono flex items-center gap-1"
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
                      <div className="flex gap-2 items-center text-xs text-slate-500 font-mono pl-8">
                        <RefreshCw className="w-3 h-3 animate-spin text-indigo-400" />
                        <span>Thinking...</span>
                      </div>
                    )}
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              <div className="pt-2 pb-2 border-t border-slate-800/80 flex gap-1.5 overflow-x-auto no-scrollbar">
                {PRESET_QUESTIONS.map((q, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleAsk(q)}
                    disabled={isAsking}
                    className="px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-mono whitespace-nowrap border border-slate-700 shrink-0"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAsk();
                }}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  type="text"
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  placeholder="Ask a follow-up question..."
                  disabled={isAsking}
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={!questionInput.trim() || isAsking}
                  className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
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
