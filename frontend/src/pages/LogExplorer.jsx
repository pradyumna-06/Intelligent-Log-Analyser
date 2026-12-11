import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Filter, RefreshCw, X, ChevronLeft, ChevronRight, Download, Terminal, Layers } from 'lucide-react';
import Header from '../components/Header';
import JsonViewer from '../components/JsonViewer';
import { fetchLogs } from '../services/api';

const SERVICES = ['login-service', 'order-service', 'payment-service', 'inventory-service', 'shipping-service'];
const LEVELS = ['ALL', 'INFO', 'WARN', 'ERROR', 'DEBUG'];
const TIME_RANGES = [
  { value: 'all', label: 'All Available' },
  { value: '15m', label: 'Last 15 Minutes' },
  { value: '1h', label: 'Last 1 Hour' },
  { value: '24h', label: 'Last 24 Hours' }
];
const PAGE_SIZE = 50;

export default function LogExplorer() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [dataSource, setDataSource] = useState('telemetry');
  const [loading, setLoading] = useState(false);
  const [selectedLog, setSelectedLog] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || searchParams.get('errorType') || '');
  const [selectedService, setSelectedService] = useState(searchParams.get('service') || '');
  const [selectedLevel, setSelectedLevel] = useState(searchParams.get('level') || 'ALL');
  const [timeRange, setTimeRange] = useState(searchParams.get('range') || 'all');
  const [traceIdFilter, setTraceIdFilter] = useState(searchParams.get('traceId') || '');
  const [correlationIdFilter, setCorrelationIdFilter] = useState(searchParams.get('correlationId') || '');

  const computeStartTime = (rangeVal) => {
    const now = Date.now();
    if (rangeVal === '15m') return new Date(now - 15 * 60 * 1000).toISOString();
    if (rangeVal === '1h') return new Date(now - 60 * 60 * 1000).toISOString();
    if (rangeVal === '24h') return new Date(now - 24 * 60 * 60 * 1000).toISOString();
    return undefined;
  };

  const loadLogs = async (targetPage = page) => {
    setLoading(true);
    try {
      const params = {
        size: PAGE_SIZE,
        from: targetPage * PAGE_SIZE,
        q: searchQuery || undefined,
        service: selectedService || undefined,
        level: selectedLevel !== 'ALL' ? selectedLevel : undefined,
        startTime: computeStartTime(timeRange),
        traceId: traceIdFilter || undefined,
        correlationId: correlationIdFilter || undefined
      };

      const res = await fetchLogs(params);
      setLogs(res.data.logs || []);
      setTotal(res.data.total || 0);
      if (res.data.source) setDataSource(res.data.source);
    } catch (err) {
      console.error('Failed to query logs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(0);
    loadLogs(0);
  }, [selectedService, selectedLevel, timeRange]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(0);
    loadLogs(0);
  };

  const handlePageChange = (nextPage) => {
    if (nextPage < 0 || nextPage * PAGE_SIZE >= total) return;
    setPage(nextPage);
    loadLogs(nextPage);
  };

  const getLevelBadge = (level) => {
    switch (level?.toUpperCase()) {
      case 'ERROR':
      case 'FATAL':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/30';
      case 'WARN':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/30';
      case 'DEBUG':
        return 'bg-purple-500/20 text-purple-300 border-purple-500/30';
      default:
        return 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30';
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden bg-[#0B0F19]">
      <Header
        title="Log Explorer"
        subtitle="Search, filter, and inspect structured telemetry ingested into Elasticsearch"
        onRefresh={loadLogs}
        isRefreshing={loading}
      />

      <div className="p-6 flex-1 flex flex-col overflow-hidden space-y-4 max-w-7xl mx-auto w-full">
        
        {/* Search Bar & Multi-filter Controls */}
        <form onSubmit={handleSearchSubmit} className="space-y-3 bg-[#111827] p-4 rounded-xl border border-slate-800">
          <div className="flex gap-3">
            <div className="flex-1 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search log messages, stack traces, exceptions, endpoints..."
                className="w-full pl-10 pr-4 py-2 bg-slate-900 border border-slate-700/80 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-md shadow-indigo-600/20"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search</span>
            </button>
          </div>

          {/* Secondary Filters row */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
            
            {/* Time Range Filter */}
            <div>
              <label className="block text-[10px] uppercase font-mono text-slate-400 mb-1">Time Window</label>
              <select
                value={timeRange}
                onChange={(e) => setTimeRange(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                {TIME_RANGES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>

            {/* Service Filter */}
            <div>
              <label className="block text-[10px] uppercase font-mono text-slate-400 mb-1">Service</label>
              <select
                value={selectedService}
                onChange={(e) => setSelectedService(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="">All Services</option>
                {SERVICES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>

            {/* Level Filter */}
            <div>
              <label className="block text-[10px] uppercase font-mono text-slate-400 mb-1">Log Level</label>
              <select
                value={selectedLevel}
                onChange={(e) => setSelectedLevel(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>

            {/* Trace ID Filter */}
            <div>
              <label className="block text-[10px] uppercase font-mono text-slate-400 mb-1">Trace ID</label>
              <input
                type="text"
                value={traceIdFilter}
                onChange={(e) => setTraceIdFilter(e.target.value)}
                placeholder="e.g. trace-12345"
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder-slate-600 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Correlation ID Filter */}
            <div>
              <label className="block text-[10px] uppercase font-mono text-slate-400 mb-1">Correlation ID</label>
              <input
                type="text"
                value={correlationIdFilter}
                onChange={(e) => setCorrelationIdFilter(e.target.value)}
                placeholder="e.g. req-7f81a2"
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder-slate-600 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>

          </div>
        </form>

        {/* Logs Table Container */}
        <div className="flex-1 bg-[#111827] rounded-xl border border-slate-800 flex flex-col overflow-hidden">
          
          {/* Header Bar */}
          <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900/50 flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono">
              Showing <strong className="text-white">{logs.length}</strong> of {total} logs (Page {page + 1} / {Math.max(1, Math.ceil(total / PAGE_SIZE))})
            </span>
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono">Source: {dataSource}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page === 0 || loading}
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300"
                  title="Previous page"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handlePageChange(page + 1)}
                  disabled={(page + 1) * PAGE_SIZE >= total || loading}
                  className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300"
                  title="Next page"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="flex-1 overflow-y-auto">
            {logs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 p-8">
                <Terminal className="w-10 h-10 mb-2 stroke-[1.5]" />
                <p className="text-sm font-medium">No logs found matching your filter criteria</p>
                <p className="text-xs text-slate-600 mt-1">Try broadening your search or click 'Send Live Traffic' in the top bar.</p>
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-[#111827] border-b border-slate-800 text-[10px] font-mono uppercase text-slate-400 z-10">
                  <tr>
                    <th className="py-2.5 px-4">Timestamp</th>
                    <th className="py-2.5 px-3">Level</th>
                    <th className="py-2.5 px-3">Service</th>
                    <th className="py-2.5 px-3">Message</th>
                    <th className="py-2.5 px-3">Trace / Correlation</th>
                    <th className="py-2.5 px-3 text-right">Duration</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                  {logs.map((log, idx) => (
                    <tr
                      key={log._id || idx}
                      onClick={() => setSelectedLog(log)}
                      className="hover:bg-slate-800/50 cursor-pointer transition-colors group"
                    >
                      <td className="py-2.5 px-4 text-slate-400 whitespace-nowrap">
                        {log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : '-'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getLevelBadge(log.level)}`}>
                          {log.level}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-300 font-semibold whitespace-nowrap">
                        {log.service}
                      </td>
                      <td className="py-2.5 px-3 text-slate-200 max-w-md truncate font-sans text-xs">
                        {log.message}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 text-[10px] whitespace-nowrap">
                        <span className="text-indigo-400">{log.traceId || '-'}</span>
                        {log.correlationId && (
                          <span className="text-slate-500 block">{log.correlationId}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-400 whitespace-nowrap">
                        {log.durationMs !== null ? `${log.durationMs}ms` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {log.statusCode ? (
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            log.statusCode >= 500 ? 'text-rose-400 bg-rose-500/10' :
                            log.statusCode >= 400 ? 'text-amber-400 bg-amber-500/10' :
                            'text-emerald-400 bg-emerald-500/10'
                          }`}>
                            {log.statusCode}
                          </span>
                        ) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

        </div>

      </div>

      {/* JSON Details Side Drawer */}
      {selectedLog && (
        <div className="fixed inset-y-0 right-0 w-full max-w-xl bg-[#111827] border-l border-slate-700 shadow-2xl z-50 flex flex-col animate-slide-left">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/80">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-400" /> Log Document Details
              </h3>
              <p className="text-xs text-slate-400 font-mono">ID: {selectedLog._id}</p>
            </div>
            <button
              onClick={() => setSelectedLog(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 p-5 overflow-y-auto space-y-4">
            {/* Quick Meta Cards */}
            <div className="grid grid-cols-3 gap-2 text-xs font-mono">
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-[10px] text-slate-500 uppercase block">Service</span>
                <span className="font-bold text-white">{selectedLog.service}</span>
              </div>
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-[10px] text-slate-500 uppercase block">Level</span>
                <span className={`font-bold ${getLevelBadge(selectedLog.level)}`}>{selectedLog.level}</span>
              </div>
              <div className="p-2.5 bg-slate-900 rounded-lg border border-slate-800">
                <span className="text-[10px] text-slate-500 uppercase block">Duration</span>
                <span className="font-bold text-white">{selectedLog.durationMs || 0}ms</span>
              </div>
            </div>

            {/* Stack trace if error */}
            {selectedLog.stackTrace && (
              <div>
                <label className="text-[10px] uppercase font-mono text-rose-400 font-bold block mb-1">Stack Trace</label>
                <pre className="p-3 bg-rose-950/20 border border-rose-900/40 rounded-lg text-[11px] font-mono text-rose-200 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                  {selectedLog.stackTrace}
                </pre>
              </div>
            )}

            {/* Full JSON Payload */}
            <div>
              <label className="text-[10px] uppercase font-mono text-slate-400 font-bold block mb-1">Raw Elasticsearch Document</label>
              <JsonViewer data={selectedLog} />
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
