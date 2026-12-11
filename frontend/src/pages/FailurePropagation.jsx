import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Network,
  ArrowRight,
  Server,
  Layers,
  Terminal,
  Clock,
  Sparkles
} from 'lucide-react';
import Header from '../components/Header';
import { fetchPropagationGraph, fetchPropagationAnalysis, fetchAnomalies } from '../services/api';

const NODE_W = 148;
const NODE_H = 56;

const BASE_COORDINATES = {
  'login-service': { x: 110, y: 160 },
  'order-service': { x: 365, y: 160 },
  'payment-service': { x: 635, y: 65 },
  'inventory-service': { x: 635, y: 160 },
  'shipping-service': { x: 635, y: 255 }
};

export default function FailurePropagation() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedAnomalyId = searchParams.get('anomalyId');
  const requestedService = searchParams.get('service');

  const [loading, setLoading] = useState(true);
  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [analysis, setAnalysis] = useState(null);
  const [selectedNodeName, setSelectedNodeName] = useState(requestedService || null);
  const [hoveredNodeName, setHoveredNodeName] = useState(null);
  const [anomaliesList, setAnomaliesList] = useState([]);
  const [selectedAnomalyId, setSelectedAnomalyId] = useState(requestedAnomalyId || 'latest');

  const loadData = async () => {
    try {
      const [graphRes, analysisRes, anomaliesRes] = await Promise.all([
        fetchPropagationGraph(),
        fetchPropagationAnalysis({
          anomalyId: selectedAnomalyId !== 'latest' ? selectedAnomalyId : undefined,
          service: requestedService || undefined
        }),
        fetchAnomalies()
      ]);

      const mergedNodes = analysisRes.data?.graph?.nodes || graphRes.data?.nodes || [];
      const mergedEdges = analysisRes.data?.graph?.edges || graphRes.data?.edges || [];

      setGraphData({ nodes: mergedNodes, edges: mergedEdges });
      setAnalysis(analysisRes.data);
      setAnomaliesList(anomaliesRes.data.anomalies || []);

      // Only set an initial selection if the user hasn't picked a node yet
      setSelectedNodeName((prev) => {
        if (prev && mergedNodes.some((n) => n.name === prev)) return prev;
        if (requestedService && mergedNodes.some((n) => n.name === requestedService)) return requestedService;
        const rootCandidate = analysisRes.data?.rootCause?.candidateService;
        if (rootCandidate && mergedNodes.some((n) => n.name === rootCandidate)) return rootCandidate;
        return mergedNodes[0]?.name || null;
      });
    } catch (e) {
      console.error('Failed to load propagation data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [selectedAnomalyId, requestedService]);

  const selectedNode = useMemo(
    () => graphData.nodes.find((n) => n.name === selectedNodeName) || null,
    [graphData.nodes, selectedNodeName]
  );

  // Compute coordinates cleanly for known and dynamic nodes
  const nodeCoordinates = useMemo(() => {
    const coords = { ...BASE_COORDINATES };
    let extraIdx = 0;
    graphData.nodes.forEach((n) => {
      if (!coords[n.name]) {
        coords[n.name] = { x: 635, y: 335 + extraIdx * 75 };
        extraIdx++;
      }
    });
    return coords;
  }, [graphData.nodes]);

  const svgHeight = useMemo(() => {
    const maxY = Math.max(260, ...Object.values(nodeCoordinates).map((c) => c.y));
    return maxY + 65;
  }, [nodeCoordinates]);

  const getNodeRoleBadge = (role) => {
    switch (role) {
      case 'ORIGIN':
        return {
          text: 'ROOT CAUSE ORIGIN',
          badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40'
        };
      case 'DIRECT_IMPACT':
        return {
          text: 'DIRECT DOWNSTREAM',
          badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40'
        };
      case 'INDIRECT_IMPACT':
        return {
          text: 'INDIRECT CASCADE',
          badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-500/40'
        };
      case 'INDEPENDENT':
        return {
          text: 'INDEPENDENT ANOMALY',
          badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40'
        };
      default:
        return {
          text: 'HEALTHY',
          badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
        };
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="Failure Propagation Analysis"
        subtitle="Service dependency graph and root-cause causality tracking"
        onRefresh={loadData}
        isRefreshing={loading}
      />

      <div className="p-6 space-y-6 max-w-7xl mx-auto w-full">
        {/* Top Incident Summary Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-xl bg-[#111827] border border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-indigo-500/15 text-indigo-400 shrink-0">
              <Network className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-semibold text-white">Propagation Summary</h3>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                  analysis?.status === 'ACTIVE_CASCADE'
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                }`}>
                  {analysis?.status || 'MONITORING'}
                </span>
                <span className="text-xs text-slate-400 font-mono">
                  Confidence: <strong className="text-amber-400">{((analysis?.confidence || 0.88) * 100).toFixed(0)}%</strong>
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {analysis?.summary || 'Analyzing real-time telemetry across service dependencies.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={selectedAnomalyId}
              onChange={(e) => setSelectedAnomalyId(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="latest">Latest Incident Cascade</option>
              {anomaliesList.map((a) => (
                <option key={a.anomalyId} value={a.anomalyId}>
                  {a.service} ({a.metric || a.metricType}) - {a.severity}
                </option>
              ))}
            </select>

            <button
              onClick={() => navigate(`/investigation?service=${analysis?.rootCause?.candidateService || 'payment-service'}`)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Investigation</span>
            </button>
          </div>
        </div>

        {/* Visual Dependency DAG & Node Inspection Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Interactive DAG Canvas */}
          <div className="lg:col-span-2 p-5 rounded-xl bg-[#111827] border border-slate-800 flex flex-col justify-between">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800 text-xs text-slate-400">
              <span className="font-medium text-slate-200">Service Dependency Graph</span>
              <span className="text-[11px]">Click a service node to inspect</span>
            </div>

            <div className="relative w-full h-[330px] my-4 overflow-hidden rounded-lg bg-[#090D18] border border-slate-800/80 flex items-center justify-center select-none">
              <svg className="w-full h-full" viewBox={`0 0 760 ${svgHeight}`} preserveAspectRatio="xMidYMid meet">
                <defs>
                  <marker
                    id="arrowhead-normal"
                    markerWidth="8"
                    markerHeight="6"
                    refX="7"
                    refY="3"
                    orient="auto"
                  >
                    <polygon points="0 0, 8 3, 0 6" fill="#475569" />
                  </marker>
                  <marker
                    id="arrowhead-impacted"
                    markerWidth="8"
                    markerHeight="6"
                    refX="7"
                    refY="3"
                    orient="auto"
                  >
                    <polygon points="0 0, 8 3, 0 6" fill="#f43f5e" />
                  </marker>
                </defs>

                {/* Directed Curved Edges */}
                {graphData.edges.map((edge) => {
                  const fromCoord = nodeCoordinates[edge.source];
                  const toCoord = nodeCoordinates[edge.target];
                  if (!fromCoord || !toCoord) return null;

                  const isImpacted = edge.isImpacted;
                  const x1 = fromCoord.x + NODE_W / 2;
                  const y1 = fromCoord.y;
                  const x2 = toCoord.x - NODE_W / 2 - 4;
                  const y2 = toCoord.y;
                  const cx = (x1 + x2) / 2;
                  const midX = (x1 + x2) / 2;
                  const midY = (y1 + y2) / 2;
                  const pathD = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;

                  return (
                    <g key={`${edge.source}->${edge.target}`}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke={isImpacted ? '#f43f5e' : '#334155'}
                        strokeWidth={isImpacted ? 2.25 : 1.5}
                        strokeDasharray={isImpacted ? '5 3' : 'none'}
                        markerEnd={isImpacted ? 'url(#arrowhead-impacted)' : 'url(#arrowhead-normal)'}
                      />
                      {/* Clean Latency Pill */}
                      <rect
                        x={midX - 24}
                        y={midY - 9}
                        width="48"
                        height="18"
                        rx="9"
                        fill="#0B0F19"
                        stroke={isImpacted ? '#7f1d1d' : '#1e293b'}
                        strokeWidth="1"
                      />
                      <text
                        x={midX}
                        y={midY + 3}
                        fill={isImpacted ? '#fda4af' : '#94a3b8'}
                        fontSize="9"
                        fontFamily="monospace"
                        textAnchor="middle"
                      >
                        {edge.avgDurationMs}ms
                      </text>
                    </g>
                  );
                })}

                {/* Service Nodes (Static coordinates, zero CSS transform to prevent hover shake) */}
                {graphData.nodes.map((node) => {
                  const coord = nodeCoordinates[node.name];
                  if (!coord) return null;

                  const isSelected = selectedNodeName === node.name;
                  const isHovered = hoveredNodeName === node.name;
                  const isOrigin = node.impactRole === 'ORIGIN';
                  const isImpacted = node.impactRole === 'DIRECT_IMPACT' || node.impactRole === 'INDIRECT_IMPACT';

                  const x = coord.x - NODE_W / 2;
                  const y = coord.y - NODE_H / 2;

                  const fillColor = isOrigin
                    ? (isHovered ? '#3b151e' : '#2a1017')
                    : isImpacted
                      ? (isHovered ? '#31230f' : '#23190b')
                      : (isHovered ? '#162038' : '#111827');

                  const strokeColor = isSelected
                    ? '#818cf8'
                    : isOrigin
                      ? '#f43f5e'
                      : isImpacted
                        ? '#f59e0b'
                        : isHovered
                          ? '#64748b'
                          : '#334155';

                  return (
                    <g
                      key={node.id || node.name}
                      onClick={() => setSelectedNodeName(node.name)}
                      onMouseEnter={() => setHoveredNodeName(node.name)}
                      onMouseLeave={() => setHoveredNodeName(null)}
                      style={{ cursor: 'pointer' }}
                    >
                      {/* Subtle Selection or Origin Halo (no CSS scale/ping) */}
                      {(isOrigin || isSelected) && (
                        <rect
                          x={x - 4}
                          y={y - 4}
                          width={NODE_W + 8}
                          height={NODE_H + 8}
                          rx="13"
                          fill="none"
                          stroke={isSelected ? '#6366f1' : '#f43f5e'}
                          strokeWidth="1.5"
                          strokeOpacity={isSelected ? 0.55 : 0.45}
                        />
                      )}

                      <rect
                        x={x}
                        y={y}
                        width={NODE_W}
                        height={NODE_H}
                        rx="10"
                        fill={fillColor}
                        stroke={strokeColor}
                        strokeWidth={isSelected || isOrigin ? 2 : 1.5}
                      />

                      {/* Status Dot */}
                      <circle
                        cx={x + 16}
                        cy={y + 20}
                        r="3.5"
                        fill={isOrigin ? '#f43f5e' : (isImpacted ? '#f59e0b' : '#10b981')}
                      />

                      {/* Service Name */}
                      <text
                        x={coord.x + 4}
                        y={y + 23}
                        fill={isOrigin ? '#fecdd3' : (isImpacted ? '#fde68a' : '#f8fafc')}
                        fontSize="11"
                        fontWeight="600"
                        fontFamily="sans-serif"
                        textAnchor="middle"
                      >
                        {node.name.replace('-service', '')}
                      </text>

                      {/* Role / Error Metric */}
                      <text
                        x={coord.x}
                        y={y + 41}
                        fill={isOrigin ? '#fda4af' : (isImpacted ? '#fbbf24' : '#94a3b8')}
                        fontSize="9.5"
                        fontFamily="monospace"
                        textAnchor="middle"
                      >
                        {isOrigin ? 'ROOT CAUSE' : (isImpacted ? 'AFFECTED' : `${node.errorRate ?? 0}% err`)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Clean Legend */}
            <div className="flex flex-wrap items-center justify-between pt-3 border-t border-slate-800 text-[11px] text-slate-400">
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                  Origin
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                  Affected
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  Healthy
                </span>
              </div>
              <span className="font-mono text-slate-500">Top-down topological flow</span>
            </div>
          </div>

          {/* Node Telemetry Inspection Card */}
          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 flex flex-col justify-between">
            <div>
              <div className="flex items-start justify-between pb-3 border-b border-slate-800 gap-2">
                <div>
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <Server className="w-4 h-4 text-indigo-400" />
                    {selectedNode?.name || 'Select a Service'}
                  </h4>
                  <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                    Port {selectedNode?.port || 4000} • {selectedNode?.tier || 'domain'}
                  </p>
                </div>

                {selectedNode && (
                  <span className={`px-2 py-0.5 rounded text-[9px] font-mono font-semibold border shrink-0 ${getNodeRoleBadge(selectedNode.impactRole).badgeClass}`}>
                    {getNodeRoleBadge(selectedNode.impactRole).text}
                  </span>
                )}
              </div>

              {selectedNode ? (
                <div className="space-y-4 my-4">
                  <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                    <div className="p-3 bg-slate-900/80 rounded-lg border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">Error Rate</span>
                      <span className={`text-base font-bold mt-0.5 block ${selectedNode.errorRate > 5 ? 'text-rose-400' : 'text-slate-200'}`}>
                        {selectedNode.errorRate ?? 0}%
                      </span>
                    </div>

                    <div className="p-3 bg-slate-900/80 rounded-lg border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">P95 Latency</span>
                      <span className={`text-base font-bold mt-0.5 block ${selectedNode.p95LatencyMs > 500 ? 'text-amber-400' : 'text-slate-200'}`}>
                        {selectedNode.p95LatencyMs ?? 50}ms
                      </span>
                    </div>

                    <div className="p-3 bg-slate-900/80 rounded-lg border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">Throughput</span>
                      <span className="text-base font-bold text-slate-200 mt-0.5 block">
                        {selectedNode.requestsPerSecond ?? 0} req/s
                      </span>
                    </div>

                    <div className="p-3 bg-slate-900/80 rounded-lg border border-slate-800">
                      <span className="text-[10px] text-slate-500 uppercase block">Status</span>
                      <span className={`text-sm font-bold mt-1 block ${
                        selectedNode.status === 'CRITICAL'
                          ? 'text-rose-400'
                          : (selectedNode.status === 'DEGRADED' ? 'text-amber-400' : 'text-emerald-400')
                      }`}>
                        {selectedNode.status || 'HEALTHY'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 text-xs">
                    <span className="font-semibold text-white block mb-1">Causality Role</span>
                    <p className="text-slate-400 leading-relaxed text-[11px]">
                      {selectedNode.impactRole === 'ORIGIN'
                        ? `${selectedNode.name} experienced the earliest latency spike and error cascade. Upstream callers stalled waiting on its response.`
                        : (selectedNode.impactRole === 'DIRECT_IMPACT' || selectedNode.impactRole === 'INDIRECT_IMPACT'
                          ? `${selectedNode.name} experienced upstream/downstream cascading impact along the active failure path.`
                          : `${selectedNode.name} is operating within nominal baseline bounds.`)}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center text-slate-500 text-xs">
                  Click any service node in the graph to view its telemetry.
                </div>
              )}
            </div>

            {selectedNode && (
              <div className="pt-3 border-t border-slate-800 flex items-center gap-2">
                <button
                  onClick={() => navigate(`/logs?service=${selectedNode.name}`)}
                  className="flex-1 py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Logs</span>
                </button>
                <button
                  onClick={() => navigate('/traces')}
                  className="flex-1 py-1.5 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Traces</span>
                </button>
                <button
                  onClick={() => navigate(`/investigation?service=${selectedNode.name}`)}
                  className="flex-1 py-1.5 px-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Investigate</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Chronological Propagation Sequence */}
        <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-400" />
                Failure Cascade Sequence
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Ordered by first failure timestamp and trace span parentage
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400">
              Steps: <strong className="text-white">{analysis?.propagationChain?.length || 0}</strong>
            </span>
          </div>

          {analysis?.propagationChain && analysis.propagationChain.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {analysis.propagationChain.map((step) => (
                <div
                  key={step.hop}
                  className={`p-4 rounded-xl border flex flex-col justify-between ${
                    step.role === 'ROOT_CAUSE_ORIGIN'
                      ? 'border-rose-500/40 bg-rose-950/15'
                      : 'border-slate-800 bg-slate-900/50'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-800 text-slate-300">
                        Hop {step.hop}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[9px] font-mono font-semibold border ${
                        step.role === 'ROOT_CAUSE_ORIGIN'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}>
                        {step.role}
                      </span>
                    </div>

                    <h5 className="text-sm font-bold text-white">{step.service}</h5>
                    <p className="text-xs text-slate-400 font-mono mt-0.5">
                      {step.primaryError} • <span className="text-amber-400">{step.durationMs}ms</span>
                    </p>

                    <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                      {step.description}
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                    <span>{new Date(step.timestamp).toLocaleTimeString()}</span>
                    <button
                      onClick={() => navigate(`/logs?service=${step.service}`)}
                      className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-medium"
                    >
                      <span>Logs</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-8 text-center text-slate-500 text-xs">
              No active cascade sequence detected. Use <strong>Inject Fault</strong> in the header or open <strong>Simulator</strong> to trigger one.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
