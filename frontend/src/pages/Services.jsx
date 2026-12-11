import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, AlertTriangle, XCircle, Network, Bot } from 'lucide-react';
import Header from '../components/Header';
import { fetchServices, fetchBaselines } from '../services/api';

export default function Services() {
  const navigate = useNavigate();
  const [services, setServices] = useState([]);
  const [baselines, setBaselines] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadServices = async () => {
    try {
      const [srvRes, baseRes] = await Promise.all([
        fetchServices(),
        fetchBaselines()
      ]);
      setServices(srvRes.data.services || []);
      setBaselines(baseRes.data?.baselines || []);
    } catch (e) {
      console.error('Failed to load services:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServices();
    const interval = setInterval(loadServices, 3500);
    return () => clearInterval(interval);
  }, []);

  const getStatusBadge = (status) => {
    switch (status) {
      case 'CRITICAL':
        return {
          icon: XCircle,
          class: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
          dot: 'bg-rose-500'
        };
      case 'DEGRADED':
        return {
          icon: AlertTriangle,
          class: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
          dot: 'bg-amber-500'
        };
      default:
        return {
          icon: CheckCircle2,
          class: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
          dot: 'bg-emerald-500'
        };
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="Services"
        subtitle="Real-time service metrics, latency percentiles, and adaptive baselines"
        onRefresh={loadServices}
        isRefreshing={loading}
      />

      <div className="p-6 max-w-7xl mx-auto w-full">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {services.map((srv) => {
            const statusConfig = getStatusBadge(srv.status);
            const StatusIcon = statusConfig.icon;

            const srvBaselines = baselines.filter((b) => b.service === srv.name);
            const latBase = srvBaselines.find((b) => b.metric === 'latency_avg' || b.metric === 'latency');
            const errBase = srvBaselines.find((b) => b.metric === 'error_rate');
            const isFrozen = srvBaselines.some((b) => b.isFrozen);
            const isReady = srvBaselines.some((b) => b.status === 'READY' || b.readiness >= 1);
            const sampleCount = Math.max(0, ...srvBaselines.map((b) => b.sampleCount || 0));

            return (
              <div
                key={srv.name}
                className="bg-[#111827] border border-slate-800 hover:border-slate-700 rounded-xl p-5 flex flex-col justify-between transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between pb-3 border-b border-slate-800">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${statusConfig.dot}`}></span>
                        <h3 className="text-sm font-bold text-white">{srv.name}</h3>
                      </div>
                      <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                        {srv.type} • :{srv.port}
                      </p>
                    </div>

                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border flex items-center gap-1 ${statusConfig.class}`}>
                      <StatusIcon className="w-3 h-3" />
                      {srv.status}
                    </span>
                  </div>

                  {/* 4 Key Metrics */}
                  <div className="grid grid-cols-2 gap-3 my-4 font-mono text-xs">
                    <div className="p-3 bg-slate-900/70 rounded-lg border border-slate-800/80">
                      <span className="text-[10px] text-slate-500 uppercase block">Throughput</span>
                      <span className="text-sm font-bold text-white mt-0.5 block">{srv.requestsPerSecond} req/s</span>
                    </div>

                    <div className="p-3 bg-slate-900/70 rounded-lg border border-slate-800/80">
                      <span className="text-[10px] text-slate-500 uppercase block">Error Rate</span>
                      <span className={`text-sm font-bold mt-0.5 block ${
                        srv.errorRate > 5.0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}>
                        {srv.errorRate}%
                      </span>
                    </div>

                    <div className="p-3 bg-slate-900/70 rounded-lg border border-slate-800/80">
                      <span className="text-[10px] text-slate-500 uppercase block">P95 Latency</span>
                      <span className="text-sm font-bold text-amber-400 mt-0.5 block">{srv.p95LatencyMs} ms</span>
                    </div>

                    <div className="p-3 bg-slate-900/70 rounded-lg border border-slate-800/80">
                      <span className="text-[10px] text-slate-500 uppercase block">P99 Latency</span>
                      <span className="text-sm font-bold text-indigo-400 mt-0.5 block">{srv.p99LatencyMs} ms</span>
                    </div>
                  </div>

                  {/* Compact Adaptive Baseline Strip */}
                  <div className="mb-4 px-3 py-2 bg-slate-900/50 rounded-lg border border-slate-800/80 flex items-center justify-between text-[11px] font-mono">
                    <span className="text-slate-400">
                      Baseline: {latBase?.mean ? `${Number(latBase.mean).toFixed(0)}ms` : '—'}
                      {errBase?.mean != null ? ` / ${Number(errBase.mean).toFixed(1)}%` : ''}
                    </span>
                    {isFrozen ? (
                      <span className="text-[10px] text-rose-300 font-semibold">FROZEN</span>
                    ) : isReady ? (
                      <span className="text-[10px] text-emerald-400 font-semibold">READY ({sampleCount})</span>
                    ) : (
                      <span className="text-[10px] text-blue-300 font-semibold">CALIBRATING</span>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => navigate(`/logs?service=${srv.name}`)}
                      className="text-slate-400 hover:text-indigo-400 flex items-center gap-1 font-medium transition-colors"
                    >
                      <span>Logs</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => navigate(`/propagation?service=${srv.name}`)}
                      className="text-slate-400 hover:text-cyan-400 flex items-center gap-1 font-medium transition-colors"
                    >
                      <Network className="w-3 h-3" />
                      <span>DAG</span>
                    </button>
                    <button
                      onClick={() => navigate(`/investigation?service=${srv.name}`)}
                      className="text-slate-400 hover:text-purple-400 flex items-center gap-1 font-medium transition-colors"
                    >
                      <Bot className="w-3 h-3" />
                      <span>Investigate</span>
                    </button>
                  </div>
                  <button
                    onClick={() => navigate('/anomalies')}
                    className="text-slate-400 hover:text-white font-mono text-[11px] transition-colors"
                  >
                    Anomalies →
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
