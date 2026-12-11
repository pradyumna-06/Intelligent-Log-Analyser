import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Flame, ChevronDown, ChevronRight, Terminal, ArrowUpRight, Search, Clock } from 'lucide-react';
import Header from '../components/Header';
import { fetchErrorAnalytics } from '../services/api';

export default function ErrorIntelligence() {
  const navigate = useNavigate();
  const [errorGroups, setErrorGroups] = useState([]);
  const [dataSource, setDataSource] = useState('telemetry');
  const [expandedGroupId, setExpandedGroupId] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadErrors = async () => {
    try {
      const res = await fetchErrorAnalytics();
      setErrorGroups(res.data.errorGroups || []);
      if (res.data.dataSource) setDataSource(res.data.dataSource);
    } catch (e) {
      console.error('Failed to load error groups:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadErrors();
    const interval = setInterval(loadErrors, 5000);
    return () => clearInterval(interval);
  }, []);

  const toggleExpand = (id) => {
    setExpandedGroupId(expandedGroupId === id ? null : id);
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="Error Intelligence & Clustering"
        subtitle="Grouped error fingerprints, occurrence frequencies, and exception taxonomy"
        onRefresh={loadErrors}
        isRefreshing={loading}
      />

      <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
        
        {/* Banner */}
        <div className="p-4 rounded-xl bg-rose-950/20 border border-rose-900/40 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-rose-500/20 text-rose-400">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-white block mb-0.5">Automated Error Fingerprinting</span>
              <p className="text-slate-300">
                Thousands of individual raw exceptions are deduplicated and clustered into distinct signatures by service, normalized stack traces, and error taxonomy.
              </p>
            </div>
          </div>
          <span className="font-mono text-rose-400 font-bold px-3 py-1 bg-rose-500/10 rounded-lg border border-rose-500/20">
            {errorGroups.length} Groups
          </span>
        </div>

        {/* Error Groups Table */}
        <div className="bg-[#111827] rounded-xl border border-slate-800 overflow-hidden">
          
          <div className="px-5 py-3 border-b border-slate-800 bg-slate-900/50 flex items-center justify-between text-xs text-slate-400 font-mono">
            <span>Aggregated Exception Signatures</span>
            <span>Source: {dataSource}</span>
          </div>

          {errorGroups.length === 0 ? (
            <div className="p-12 text-center text-slate-500 text-xs">
              <Flame className="w-10 h-10 mx-auto mb-2 text-slate-600 stroke-[1.5]" />
              <p className="font-semibold text-slate-300">No Error Signatures Ingested Yet</p>
              <p className="text-slate-500 mt-1">Generate load or trigger failure simulations to see grouped errors appear.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {errorGroups.map((group) => {
                const isExpanded = expandedGroupId === group.id;

                return (
                  <div key={group.id} className="transition-colors hover:bg-slate-900/40">
                    
                    {/* Summary Row */}
                    <div
                      onClick={() => toggleExpand(group.id)}
                      className="p-4 flex items-center justify-between cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-3.5 flex-1 min-w-0 pr-4">
                        <button className="text-slate-500 hover:text-slate-300">
                          {isExpanded ? <ChevronDown className="w-4 h-4 text-indigo-400" /> : <ChevronRight className="w-4 h-4" />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                              {group.service}
                            </span>
                            {group.category && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                                {group.category}
                              </span>
                            )}
                            {group.severity && (
                              <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                                group.severity === 'CRITICAL' ? 'bg-rose-500/20 text-rose-300 border-rose-500/30' : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                              }`}>
                                {group.severity}
                              </span>
                            )}
                            <span className="font-mono text-xs font-bold text-white truncate">
                              {group.errorType}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-1 truncate font-mono">
                            {group.sampleMessage}
                          </p>
                        </div>
                      </div>

                      {/* Right Meta Badges */}
                      <div className="flex items-center gap-6 text-xs font-mono">
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 uppercase block">Count</span>
                          <span className="text-sm font-bold text-rose-400">{group.count?.toLocaleString()}</span>
                        </div>

                        <div className="hidden md:block text-right">
                          <span className="text-[10px] text-slate-500 uppercase block">Last Seen</span>
                          <span className="text-[11px] text-slate-300">
                            {group.lastSeen ? new Date(group.lastSeen).toLocaleTimeString() : '-'}
                          </span>
                        </div>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/logs?service=${group.service}&errorType=${group.errorType}`);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-indigo-600 text-slate-300 hover:text-white transition-colors flex items-center gap-1 text-[11px]"
                        >
                          <span>Logs</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                    </div>

                    {/* Expanded Drawer Details */}
                    {isExpanded && (
                      <div className="px-12 pb-4 pt-1 bg-slate-950/50 space-y-3 text-xs font-mono">
                        {group.stackTrace && (
                          <div>
                            <span className="text-[10px] uppercase text-rose-400 font-bold block mb-1">Normalized Stack Trace</span>
                            <pre className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-rose-300 text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap">
                              {group.stackTrace}
                            </pre>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-2 border-t border-slate-800/60">
                          <span>First Seen: {group.firstSeen ? new Date(group.firstSeen).toLocaleString() : '-'}</span>
                          <span>Normalized Fingerprint: <code className="text-indigo-300">{group.fingerprint || group.id}</code></span>
                        </div>
                      </div>
                    )}

                  </div>
                );
              })}
            </div>
          )}

        </div>

      </div>
    </div>
  );
}
