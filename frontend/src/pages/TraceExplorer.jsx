import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { GitCommit, Search, Clock, AlertCircle, CheckCircle2, ChevronRight, Layers, ArrowRight, ExternalLink } from 'lucide-react';
import Header from '../components/Header';
import JsonViewer from '../components/JsonViewer';
import { fetchTrace, fetchTraceByCorrelation, fetchLogs } from '../services/api';

export default function TraceExplorer() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [queryInput, setQueryInput] = useState(searchParams.get('traceId') || searchParams.get('correlationId') || '');
  const [traceData, setTraceData] = useState(null);
  const [traceError, setTraceError] = useState('');
  const [selectedSpan, setSelectedSpan] = useState(null);
  const [spanLogs, setSpanLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [recentTraces, setRecentTraces] = useState([]);

  const loadTrace = async (id) => {
    if (!id) return;
    setLoading(true);
    setTraceError('');
    try {
      let res;
      if (id.startsWith('req-')) {
        res = await fetchTraceByCorrelation(id);
      } else {
        res = await fetchTrace(id);
      }
      setTraceData(res.data);
      if (res.data.spans?.length > 0) {
        setSelectedSpan(res.data.spans[0]);
      } else {
        setSelectedSpan(null);
      }
    } catch (err) {
      console.error('Failed to load trace:', err);
      setTraceData(null);
      setSelectedSpan(null);
      setTraceError(err.response?.data?.error || 'Trace not found in telemetry stores.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!traceData?.traceId || !selectedSpan?.service) {
      setSpanLogs([]);
      return;
    }
    fetchLogs({ traceId: traceData.traceId, service: selectedSpan.service, size: 8 })
      .then((res) => setSpanLogs(res.data?.logs || []))
      .catch(() => setSpanLogs([]));
  }, [traceData?.traceId, selectedSpan?.id, selectedSpan?.service]);

  const loadRecentTraces = async () => {
    try {
      const res = await fetchLogs({ size: 10 });
      const traces = [];
      const seen = new Set();
      (res.data.logs || []).forEach(l => {
        if (l.traceId && !seen.has(l.traceId)) {
          seen.add(l.traceId);
          traces.push({
            traceId: l.traceId,
            correlationId: l.correlationId,
            service: l.service,
            timestamp: l.timestamp,
            level: l.level
          });
        }
      });
      setRecentTraces(traces);
      if (!queryInput && traces.length > 0) {
        setQueryInput(traces[0].traceId);
        loadTrace(traces[0].traceId);
      }
    } catch (e) {}
  };

  useEffect(() => {
    const initial = searchParams.get('traceId') || searchParams.get('correlationId');
    if (initial) {
      setQueryInput(initial);
      loadTrace(initial);
    } else {
      loadRecentTraces();
    }
  }, []);

  const handleSearch = (e) => {
    e.preventDefault();
    loadTrace(queryInput.trim());
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden bg-[#0B0F19]">
      <Header
        title="Trace Explorer"
        subtitle="Distributed request propagation waterfall and cross-service span visualization"
        onRefresh={() => loadTrace(queryInput)}
        isRefreshing={loading}
      />

      <div className="p-6 flex-1 flex flex-col overflow-hidden space-y-4 max-w-7xl mx-auto w-full">
        
        {/* Search Bar */}
        <div className="bg-[#111827] p-4 rounded-xl border border-slate-800 flex flex-col md:flex-row gap-3 items-center justify-between">
          <form onSubmit={handleSearch} className="flex-1 flex gap-2 w-full">
            <div className="flex-1 relative">
              <GitCommit className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Search by traceId (e.g. trace-12345) or correlationId (e.g. req-7f81a2)..."
                className="w-full pl-10 pr-4 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-md shadow-indigo-600/20"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Inspect</span>
            </button>
          </form>

          {/* Recent Traces quick pills */}
          {recentTraces.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto max-w-md w-full text-[11px] font-mono">
              <span className="text-slate-500 text-[10px] uppercase">Recent:</span>
              {recentTraces.slice(0, 3).map(rt => (
                <button
                  key={rt.traceId}
                  onClick={() => {
                    setQueryInput(rt.traceId);
                    loadTrace(rt.traceId);
                  }}
                  className="px-2 py-1 bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-indigo-400 rounded truncate max-w-[120px]"
                >
                  {rt.traceId}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Trace Waterfall & Span Details Grid */}
        {traceData ? (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-3 gap-4 overflow-hidden">
            
            {/* Waterfall Chart (2 cols) */}
            <div className="lg:col-span-2 bg-[#111827] rounded-xl border border-slate-800 p-5 flex flex-col overflow-hidden">
              
              {/* Summary Stats Header */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-800 text-xs font-mono">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">{traceData.traceId}</span>
                    {traceData.hasError ? (
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-bold">
                        FAILED
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                        SUCCESS
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Correlation ID: <span className="text-slate-200">{traceData.correlationId || '-'}</span>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-[10px] text-slate-500 uppercase block">Total Duration</span>
                  <span className="text-base font-bold text-indigo-400">{traceData.totalDurationMs} ms</span>
                </div>
              </div>

              {/* Service Flow Breadcrumb */}
              <div className="py-3 flex items-center gap-2 overflow-x-auto text-[11px] font-mono text-slate-400 border-b border-slate-800/60">
                <span className="text-slate-500 text-[10px] uppercase">Service Chain:</span>
                {traceData.spans?.map((span, i) => (
                  <React.Fragment key={span.id || i}>
                    <span className={`px-2 py-0.5 rounded ${
                      span.status === 'ERROR' ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-800 text-slate-200'
                    }`}>
                      {span.service}
                    </span>
                    {i < traceData.spans.length - 1 && <ArrowRight className="w-3 h-3 text-slate-600" />}
                  </React.Fragment>
                ))}
              </div>

              {/* Spans Waterfall List */}
              <div className="flex-1 overflow-y-auto py-3 space-y-2">
                {traceData.spans?.map((span, idx) => {
                  const isSelected = selectedSpan?.id === span.id;
                  const isSlowest = traceData.slowestSpan?.spanId === span.id || span.durationMs > 1500;
                  const isError = span.status === 'ERROR';
                  const indentPx = Math.min(72, (span.depth || 0) * 18);

                  // Width percentage for waterfall bar
                  const total = Math.max(1, traceData.totalDurationMs || 100);
                  const leftPercent = Math.min(85, ((span.offsetMs || 0) / total) * 100);
                  const widthPercent = Math.max(4, Math.min(100 - leftPercent, ((span.durationMs || 5) / total) * 100));

                  return (
                    <div
                      key={span.id || idx}
                      onClick={() => setSelectedSpan(span)}
                      style={{ marginLeft: `${indentPx}px` }}
                      className={`p-3 rounded-lg border cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-indigo-950/30 border-indigo-500/60'
                          : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-2">
                        <div className="flex items-center gap-2 font-mono min-w-0">
                          {span.depth > 0 && <ChevronRight className="w-3 h-3 text-slate-600 shrink-0" />}
                          <span className={`w-2 h-2 rounded-full shrink-0 ${isError ? 'bg-rose-500' : 'bg-emerald-500'}`}></span>
                          <span className="font-bold text-white">{span.service}</span>
                          <span className="text-slate-400 text-[11px] truncate">({span.operation})</span>
                          {span.source === 'otel' && (
                            <span className="px-1.5 py-0.2 bg-indigo-500/15 text-indigo-300 text-[9px] rounded border border-indigo-500/30">
                              OTEL
                            </span>
                          )}
                          {isSlowest && (
                            <span className="px-1.5 py-0.2 bg-amber-500/20 text-amber-300 text-[9px] rounded font-bold border border-amber-500/30">
                              SLOWEST SPAN
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono font-bold text-slate-300 shrink-0 ml-2">
                          +{span.offsetMs || 0}ms · {span.durationMs}ms
                        </div>
                      </div>

                      {/* Waterfall Latency Bar */}
                      <div className="w-full bg-slate-950 h-2 rounded-full overflow-hidden relative">
                        <div
                          className={`h-full rounded-full ${
                            isError ? 'bg-rose-500' : (isSlowest ? 'bg-amber-500' : 'bg-indigo-500')
                          }`}
                          style={{
                            marginLeft: `${leftPercent}%`,
                            width: `${widthPercent}%`
                          }}
                        ></div>
                      </div>
                    </div>
                  );
                })}
              </div>

            </div>

            {/* Selected Span Detail Panel (1 col) */}
            <div className="bg-[#111827] rounded-xl border border-slate-800 p-5 flex flex-col overflow-hidden">
              <div className="pb-3 border-b border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-indigo-400" /> Span Attributes
                </h3>
                {selectedSpan && (
                  <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                    selectedSpan.status === 'ERROR' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                  }`}>
                    {selectedSpan.status}
                  </span>
                )}
              </div>

              {selectedSpan ? (
                <div className="flex-1 overflow-y-auto py-4 space-y-4 text-xs font-mono">
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 block">Service & Operation</span>
                    <div className="font-bold text-slate-200 mt-0.5">{selectedSpan.service}</div>
                    <div className="text-indigo-400 text-[11px]">{selectedSpan.operation}</div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">Span ID</span>
                      <span className="text-slate-300 text-[10px] truncate block">{selectedSpan.id}</span>
                    </div>
                    <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">Duration</span>
                      <span className="text-white font-bold">{selectedSpan.durationMs}ms</span>
                    </div>
                  </div>

                  {selectedSpan.errorType && (
                    <div className="p-3 bg-rose-950/30 border border-rose-900/50 rounded-lg">
                      <span className="text-[10px] uppercase font-bold text-rose-400 block mb-1">Error Type</span>
                      <span className="text-rose-200 text-xs font-semibold">{selectedSpan.errorType}</span>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] uppercase text-slate-500">Associated Span Logs ({spanLogs.length})</span>
                      <button
                        type="button"
                        onClick={() => navigate(`/logs?traceId=${encodeURIComponent(traceData.traceId)}&service=${encodeURIComponent(selectedSpan.service)}`)}
                        className="text-[10px] text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
                      >
                        <span>Open in Log Explorer</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                    {spanLogs.length > 0 ? (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto mb-3">
                        {spanLogs.map((l, i) => (
                          <div key={l._id || i} className="p-2 rounded bg-slate-900 border border-slate-800 text-[11px]">
                            <span className={l.level === 'ERROR' ? 'text-rose-400 font-bold mr-2' : 'text-indigo-400 font-bold mr-2'}>{l.level}</span>
                            <span className="text-slate-300">{l.message}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500 mb-3">No log records matched this trace & service.</p>
                    )}
                  </div>

                  <div>
                    <span className="text-[10px] uppercase text-slate-500 block mb-1">Span Context JSON</span>
                    <JsonViewer data={selectedSpan} />
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-slate-500 text-xs">
                  Select a span from the waterfall
                </div>
              )}
            </div>

          </div>
        ) : (
          <div className="flex-1 bg-[#111827] rounded-xl border border-slate-800 flex flex-col items-center justify-center text-slate-500 p-8">
            <GitCommit className="w-12 h-12 mb-3 text-slate-600" />
            <p className="text-sm font-semibold text-slate-300">
              {traceError || 'Enter a traceId or correlationId to inspect'}
            </p>
            <p className="text-xs text-slate-500 mt-1">Example: Click 'Simulate Traffic' then choose a trace from the recent pills above.</p>
          </div>
        )}

      </div>
    </div>
  );
}
