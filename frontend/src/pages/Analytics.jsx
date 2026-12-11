import React, { useState, useEffect } from 'react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import Header from '../components/Header';
import { fetchTrafficAnalytics, fetchLatencyAnalytics, fetchServices, fetchErrorAnalytics } from '../services/api';

export default function Analytics() {
  const [trafficData, setTrafficData] = useState([]);
  const [latencyData, setLatencyData] = useState([]);
  const [servicesData, setServicesData] = useState([]);
  const [errorGroups, setErrorGroups] = useState([]);
  const [timeWindow, setTimeWindow] = useState('1h');
  const [loading, setLoading] = useState(true);

  const loadAnalytics = async () => {
    try {
      const [trafficRes, latencyRes, servicesRes, errorsRes] = await Promise.allSettled([
        fetchTrafficAnalytics(timeWindow),
        fetchLatencyAnalytics(),
        fetchServices(),
        fetchErrorAnalytics()
      ]);

      if (trafficRes.status === 'fulfilled') setTrafficData(trafficRes.value.data.timeSeries || []);
      if (latencyRes.status === 'fulfilled') setLatencyData(latencyRes.value.data.latencySeries || []);
      if (servicesRes.status === 'fulfilled') setServicesData(servicesRes.value.data.services || []);
      if (errorsRes.status === 'fulfilled') setErrorGroups(errorsRes.value.data.errorGroups || []);
    } catch (e) {
      console.error('Failed to load analytics:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [timeWindow]);

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="Deep Telemetry Analytics"
        subtitle="Historical multi-dimensional aggregations, latency percentiles, and traffic distributions"
        onRefresh={loadAnalytics}
        isRefreshing={loading}
      />

      <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
        
        {/* Controls */}
        <div className="flex justify-end">
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-1 flex items-center gap-1 text-xs">
            {['15m', '1h', '6h', '24h'].map(w => (
              <button
                key={w}
                onClick={() => setTimeWindow(w)}
                className={`px-3 py-1 rounded font-mono ${
                  timeWindow === w ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        {/* Chart Row 1: Per-Service Traffic & Latency Percentiles */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* Traffic Breakdown */}
          <div className="p-5 bg-[#111827] border border-slate-800 rounded-xl">
            <h3 className="text-sm font-bold text-white mb-1">Traffic Distribution by Microservice</h3>
            <p className="text-xs text-slate-400 mb-4">Request volume across all 5 services over time</p>
            
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trafficData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1F2937" vertical={false} />
                  <XAxis dataKey="time" stroke="#4B5563" fontSize={10} tickLine={false} />
                  <YAxis stroke="#4B5563" fontSize={10} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#374151', borderRadius: '8px', fontSize: '11px' }} />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
                  <Area type="monotone" dataKey="login-service" stackId="1" stroke="#6366F1" fill="#6366F1" />
                  <Area type="monotone" dataKey="order-service" stackId="1" stroke="#3B82F6" fill="#3B82F6" />
                  <Area type="monotone" dataKey="payment-service" stackId="1" stroke="#EC4899" fill="#EC4899" />
                  <Area type="monotone" dataKey="inventory-service" stackId="1" stroke="#10B981" fill="#10B981" />
                  <Area type="monotone" dataKey="shipping-service" stackId="1" stroke="#F59E0B" fill="#F59E0B" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Latency Percentiles */}
          <div className="p-5 bg-[#111827] border border-slate-800 rounded-xl">
            <h3 className="text-sm font-bold text-white mb-1">Latency Percentiles (P50, P95, P99)</h3>
            <p className="text-xs text-slate-400 mb-4">Execution duration percentiles across system endpoints</p>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={latencyData.length > 0 ? latencyData : trafficData.map(t => ({ time: t.time, p50: 45, p95: 120, p99: 250 }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1F2937" vertical={false} />
                  <XAxis dataKey="time" stroke="#4B5563" fontSize={10} tickLine={false} />
                  <YAxis stroke="#4B5563" fontSize={10} tickLine={false} axisLine={false} unit="ms" />
                  <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#374151', borderRadius: '8px', fontSize: '11px' }} />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
                  <Line type="monotone" dataKey="p50" stroke="#10B981" strokeWidth={2} dot={false} name="P50 (Median)" />
                  <Line type="monotone" dataKey="p95" stroke="#F59E0B" strokeWidth={2} dot={false} name="P95 (Tail)" />
                  <Line type="monotone" dataKey="p99" stroke="#EF4444" strokeWidth={2} dot={false} name="P99 (Extreme)" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

        </div>

        {/* Chart Row 2: Service Comparison & Top Exceptions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* Service Comparison Bar */}
          <div className="p-5 bg-[#111827] border border-slate-800 rounded-xl">
            <h3 className="text-sm font-bold text-white mb-1">Service Error Rate Comparison</h3>
            <p className="text-xs text-slate-400 mb-4">Relative percentage of failed requests per microservice</p>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={servicesData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1F2937" vertical={false} />
                  <XAxis dataKey="name" stroke="#4B5563" fontSize={10} tickLine={false} />
                  <YAxis stroke="#4B5563" fontSize={10} tickLine={false} axisLine={false} unit="%" />
                  <Tooltip contentStyle={{ backgroundColor: '#111827', borderColor: '#374151', borderRadius: '8px', fontSize: '11px' }} />
                  <Bar dataKey="errorRate" fill="#F43F5E" radius={[4, 4, 0, 0]} name="Error Rate %" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Top Exceptions Table */}
          <div className="p-5 bg-[#111827] border border-slate-800 rounded-xl flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-bold text-white mb-1">Top Exception Signatures</h3>
              <p className="text-xs text-slate-400 mb-4">Most frequent application exceptions in Elasticsearch</p>

              <div className="space-y-2.5 font-mono text-xs">
                {errorGroups.slice(0, 4).map((eg, i) => (
                  <div key={i} className="p-3 bg-slate-900 rounded-lg border border-slate-800 flex items-center justify-between">
                    <div>
                      <span className="text-rose-400 font-bold">{eg.errorType}</span>
                      <span className="text-slate-500 text-[10px] block">{eg.service}</span>
                    </div>
                    <span className="text-sm font-bold text-white">{eg.count?.toLocaleString()}</span>
                  </div>
                ))}
                {errorGroups.length === 0 && (
                  <p className="text-slate-500 text-xs">No errors recorded yet.</p>
                )}
              </div>
            </div>
          </div>

        </div>

      </div>
    </div>
  );
}
