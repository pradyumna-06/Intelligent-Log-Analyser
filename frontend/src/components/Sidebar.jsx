import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  FileText,
  GitCommit,
  Server,
  AlertTriangle,
  Flame,
  Bell,
  BarChart3,
  Sliders,
  BookOpen,
  Network,
  Bot
} from 'lucide-react';

const NAV_GROUPS = [
  {
    category: 'Telemetry',
    items: [
      { name: 'Overview', path: '/', icon: LayoutDashboard },
      { name: 'Services', path: '/services', icon: Server },
      { name: 'Log Explorer', path: '/logs', icon: FileText },
      { name: 'Trace Explorer', path: '/traces', icon: GitCommit }
    ]
  },
  {
    category: 'Intelligence',
    items: [
      { name: 'Anomalies', path: '/anomalies', icon: AlertTriangle },
      { name: 'Propagation DAG', path: '/propagation', icon: Network },
      { name: 'AI Copilot', path: '/investigation', icon: Bot },
      { name: 'Error Signatures', path: '/errors', icon: Flame }
    ]
  },
  {
    category: 'Operations',
    items: [
      { name: 'Alerts & Webhooks', path: '/alerts', icon: Bell },
      { name: 'Analytics', path: '/analytics', icon: BarChart3 },
      { name: 'Simulator', path: '/settings', icon: Sliders },
      { name: 'Setup Guide', path: '/setup-guide', icon: BookOpen }
    ]
  }
];

export default function Sidebar() {
  return (
    <aside className="w-56 bg-[#0D1322] border-r border-slate-800/80 flex flex-col h-screen select-none shrink-0 z-30">
      {/* Brand */}
      <div className="h-14 flex items-center px-4 border-b border-slate-800/80 gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-bold text-xs">
          Ω
        </div>
        <div>
          <h1 className="text-sm font-bold tracking-tight text-white leading-tight">Log Intelligence</h1>
          <p className="text-[10px] text-slate-400">Observability</p>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
        {NAV_GROUPS.map((group) => (
          <div key={group.category} className="space-y-1">
            <div className="px-3 pb-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
              {group.category}
            </div>

            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-indigo-600/15 text-indigo-300'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.name}</span>
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Clean Status Footer */}
      <div className="px-4 py-2.5 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
        <span className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
          Live
        </span>
        <span className="font-mono text-emerald-400/80 text-[10px]">AI Ready</span>
      </div>
    </aside>
  );
}
