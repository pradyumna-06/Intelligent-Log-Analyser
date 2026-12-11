import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Clock,
  Zap,
  Flame,
  CheckCircle2,
  Eye,
  Sparkles,
  Network
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer
} from 'recharts';
import Header from '../components/Header';
import EvidenceModal from '../components/EvidenceModal';
import {
  fetchOverviewAnalytics,
  fetchTrafficAnalytics,
  fetchServices,
  fetchAnomalies,
  fetchAnomalyEvidence,
  fetchErrorAnalytics,
  fetchBaselines
} from '../services/api';

export default function Overview() {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState({
    totalRequests: 0,
    requestsPerSecond: 0,
    errorRate: 0,
    averageLatencyMs: 0,
    p95LatencyMs: 0,
    activeAlerts: 0,
    activeAnomalies: 0,
    serviceCount: 5
  });

  const [trafficData, setTrafficData] = useState([]);
  const [selectedServiceGraph, setSelectedServiceGraph] = useState('all');
  const [services, setServices] = useState([]);
  const [anomalies, setAnomalies] = useState([]);
  const [baselines, setBaselines] = useState([]);
  const [errorGroups, setErrorGroups] = useState([]);
  const [latestAnomaly, setLatestAnomaly] = useState(null);
  const [selectedAnomaly, setSelectedAnomaly] = useState(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const [overviewRes, trafficRes, servicesRes, anomaliesRes, errorsRes, baselinesRes] = await Promise.allSettled([
        fetchOverviewAnalytics(),
        fetchTrafficAnalytics('1h'),
        fetchServices(),
        fetchAnomalies(),
        fetchErrorAnalytics(),
        fetchBaselines()
      ]);

      if (overviewRes.status === 'fulfilled') setMetrics(overviewRes.value.data);
      if (trafficRes.status === 'fulfilled') setTrafficData(trafficRes.value.data.timeSeries || []);
      if (servicesRes.status === 'fulfilled') setServices(servicesRes.value.data.services || []);
      if (baselinesRes.status === 'fulfilled') setBaselines(baselinesRes.value.data?.baselines || []);

      if (anomaliesRes.status === 'fulfilled') {
        const list = anomaliesRes.value.data.anomalies || [];
        setAnomalies(list);
        setLatestAnomaly(list.length > 0 ? list[0] : null);
      }

      if (errorsRes.status === 'fulfilled') {
        setErrorGroups(errorsRes.value.data.errorGroups || []);
      }
    } catch (err) {
      console.error('Error loading dashboard overview:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 3500);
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
        title="Overview"
        subtitle="Real-time telemetry, adaptive anomaly detection & service health"
        onRefresh={loadData}
        isRefreshing={loading}
      />

      <main className="p-6 space-y-6 max-w-7xl mx-auto w-full">
        {/* Active Incident Banner (clean, non-intrusive) */}
        {latestAnomaly && (
          <div className="p-4 rounded-xl bg-rose-950/20 border border-rose-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-rose-500/15 text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-rose-300 font-mono">
                    [{latestAnomaly.severity}] {latestAnomaly.service}
                  </span>
                  <span className="text-[11px] text-amber-300 font-mono">
                    Z={latestAnomaly.zScore}σ
                  </span>
                  {latestAnomaly.multiSignal?.compositeScore != null && (
                    <span className="text-[11px] text-slate-400 font-mono">
                      • Score {latestAnomaly.multiSignal.compositeScore}/100
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  {latestAnomaly.details || latestAnomaly.message || `Anomaly detected on ${latestAnomaly.service}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => navigate(`/propagation?anomalyId=${latestAnomaly.anomalyId}`)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors flex items-center gap-1.5"
              >
                <Network className="w-3.5 h-3.5" />
                <span>DAG</span>
              </button>
              <button
                onClick={() => handleOpenEvidence(latestAnomaly)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition-colors flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Inspect</span>
              </button>
            </div>
          </div>
        )}

        {/* 4 Clean KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-medium">Total Logs</span>
              <Activity className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-white">
              {metrics.totalRequests?.toLocaleString() || '0'}
            </div>
            <div className="mt-2 text-xs text-slate-400 font-mono">
              {metrics.requestsPerSecond} req/s throughput
            </div>
          </div>

          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-medium">Error Rate</span>
              <Flame className="w-4 h-4 text-rose-400" />
            </div>
            <div className={`text-2xl font-bold font-mono ${
              metrics.errorRate > 5.0 ? 'text-rose-400' : (metrics.errorRate > 2.5 ? 'text-amber-400' : 'text-emerald-400')
            }`}>
              {metrics.errorRate}%
            </div>
            <div className="mt-2 text-xs text-slate-400 font-mono">
              {metrics.errorRate > 5.0 ? 'Above 5% threshold' : 'Within normal baseline'}
            </div>
          </div>

          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-medium">P95 Latency</span>
              <Clock className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-white">
              {metrics.p95LatencyMs} <span className="text-sm font-normal text-slate-400">ms</span>
            </div>
            <div className="mt-2 text-xs text-slate-400 font-mono">
              Avg: {metrics.averageLatencyMs} ms
            </div>
          </div>

          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-medium">Active Anomalies</span>
              <Zap className="w-4 h-4 text-purple-400" />
            </div>
            <div className={`text-2xl font-bold font-mono ${
              anomalies.length > 0 ? 'text-amber-400' : 'text-white'
            }`}>
              {anomalies.length}
            </div>
            <div className="mt-2 text-xs text-slate-400 font-mono">
              Adaptive Z-Score & Multi-Signal
            </div>
          </div>
        </div>

        {/* Traffic Chart & Service Health */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 p-5 rounded-xl bg-[#111827] border border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-white">Log Ingestion Volume</h3>
                <p className="text-xs text-slate-400 mt-0.5">Requests vs errors across 1-minute buckets</p>
              </div>

              <select
                value={selectedServiceGraph}
                onChange={(e) => setSelectedServiceGraph(e.target.value)}
                className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 font-mono focus:outline-none focus:border-indigo-500"
              >
                <option value="all">All Services</option>
                <option value="login-service">login-service</option>
                <option value="order-service">order-service</option>
                <option value="payment-service">payment-service</option>
                <option value="inventory-service">inventory-service</option>
                <option value="shipping-service">shipping-service</option>
              </select>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trafficData}>
                  <defs>
                    <linearGradient id="trafficGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366F1" stopOpacity={0.35}/>
                      <stop offset="95%" stopColor="#6366F1" stopOpacity={0.0}/>
                    </linearGradient>
                    <linearGradient id="errorGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F43F5E" stopOpacity={0.4}/>
                      <stop offset="95%" stopColor="#F43F5E" stopOpacity={0.0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis dataKey="time" stroke="#4B5563" fontSize={10} tickLine={false} />
                  <YAxis stroke="#4B5563" fontSize={10} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0F172A', borderColor: '#334155', borderRadius: '8px', fontSize: '11px' }}
                  />
                  <Area
                    type="monotone"
                    dataKey={selectedServiceGraph === 'all' ? 'totalRequests' : selectedServiceGraph}
                    stroke="#6366F1"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#trafficGradient)"
                    name="Logs"
                  />
                  <Area
                    type="monotone"
                    dataKey={selectedServiceGraph === 'all' ? 'errors' : `${selectedServiceGraph}_errors`}
                    stroke="#F43F5E"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#errorGradient)"
                    name="Errors"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">Services</h3>
                <span className="text-xs font-mono text-emerald-400">
                  {services.filter((s) => s.status === 'HEALTHY').length}/{services.length} Healthy
                </span>
              </div>

              <div className="space-y-2">
                {services.map((srv) => {
                  const isHealthy = srv.status === 'HEALTHY';
                  const isCritical = srv.status === 'CRITICAL';
                  const srvBaselines = baselines.filter((b) => b.service === srv.name);
                  const isFrozen = srvBaselines.some((b) => b.isFrozen);

                  return (
                    <div
                      key={srv.name}
                      onClick={() => navigate('/services')}
                      className="p-2.5 rounded-lg bg-slate-900/70 border border-slate-800/80 hover:border-slate-700 cursor-pointer transition-colors flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${
                          isCritical ? 'bg-rose-500' : (isHealthy ? 'bg-emerald-500' : 'bg-amber-500')
                        }`}></span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate flex items-center gap-1.5">
                            <span>{srv.name}</span>
                            {isFrozen && (
                              <span className="text-[9px] font-mono text-rose-300 bg-rose-500/15 px-1 rounded">FROZEN</span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500">
                            :{srv.port} • {srv.requestsPerSecond || 0} req/s
                          </div>
                        </div>
                      </div>

                      <div className="text-right font-mono shrink-0">
                        <div className={`text-xs font-semibold ${
                          isCritical ? 'text-rose-400' : (isHealthy ? 'text-slate-300' : 'text-amber-400')
                        }`}>
                          {srv.errorRate || 0}%
                        </div>
                        <div className="text-[10px] text-slate-500">{srv.p95LatencyMs || 50}ms</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              onClick={() => navigate('/services')}
              className="mt-4 w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 font-medium transition-colors"
            >
              View All Services →
            </button>
          </div>
        </div>

        {/* Anomalies & Errors */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-white">Recent Anomalies ({anomalies.length})</h3>
              <button
                onClick={() => navigate('/anomalies')}
                className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
              >
                View All →
              </button>
            </div>

            {anomalies.length === 0 ? (
              <div className="py-8 text-center text-slate-500 text-xs">
                <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-500/70 mb-2" />
                <p className="text-slate-300 font-medium">All metrics within normal baseline</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {anomalies.slice(0, 3).map((anm) => (
                  <div
                    key={anm.anomalyId}
                    className="p-3 bg-slate-900/70 rounded-lg border border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-white">{anm.service}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold border ${getSeverityStyle(anm.severity)}`}>
                          {anm.severity}
                        </span>
                        <span className="text-[10px] text-amber-400 font-mono">Z={anm.zScore}σ</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1 truncate">
                        Observed {anm.metricValue || anm.currentValue || 35}% vs baseline {anm.rollingMean || anm.baseline || 2.1}%
                      </p>
                    </div>

                    <button
                      onClick={() => handleOpenEvidence(anm)}
                      disabled={evidenceLoading}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium shrink-0 flex items-center gap-1"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Evidence</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-white">Top Exception Signatures ({errorGroups.length})</h3>
              <button
                onClick={() => navigate('/errors')}
                className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
              >
                View All →
              </button>
            </div>

            {errorGroups.length === 0 ? (
              <div className="py-8 text-center text-slate-500 text-xs">
                <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-500/70 mb-2" />
                <p className="text-slate-300 font-medium">No exception clusters recorded</p>
              </div>
            ) : (
              <div className="space-y-2.5 font-mono text-xs">
                {errorGroups.slice(0, 3).map((eg, i) => (
                  <div key={i} className="p-3 bg-slate-900/70 rounded-lg border border-slate-800 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-rose-400 font-semibold">{eg.errorType}</span>
                        <span className="text-[10px] text-slate-400">{eg.service}</span>
                      </div>
                      <span className="text-slate-400 text-[11px] mt-0.5 block truncate">{eg.sampleMessage}</span>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-sm font-bold text-rose-400">{eg.count?.toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>

      {selectedAnomaly && (
        <EvidenceModal
          anomaly={selectedAnomaly}
          onClose={() => setSelectedAnomaly(null)}
          onRemediated={() => {
            loadData();
          }}
        />
      )}
    </div>
  );
}
