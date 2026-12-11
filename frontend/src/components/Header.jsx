import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCw, Zap, Search, Flame, Shield, LogOut, Lock, X } from 'lucide-react';
import {
  generateLoad,
  triggerPaymentTimeoutSimulation,
  loginUser,
  getStoredUser,
  setAuthSession,
  clearAuthSession
} from '../services/api';

export default function Header({ title, subtitle, onRefresh, isRefreshing }) {
  const navigate = useNavigate();
  const [loadLoading, setLoadLoading] = useState(false);
  const [anomalyLoading, setAnomalyLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState(() => getStoredUser());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [username, setUsername] = useState('developer');
  const [password, setPassword] = useState('devpassword123');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  useEffect(() => {
    const onAuthChanged = (e) => setCurrentUser(e.detail?.user || getStoredUser());
    const onAuthRequired = (e) => {
      setAuthMessage(e.detail?.message || 'Sign in with a DEVELOPER or ADMIN account to save changes.');
      setAuthError('');
      setAuthModalOpen(true);
    };
    window.addEventListener('ila-auth-changed', onAuthChanged);
    window.addEventListener('ila-auth-required', onAuthRequired);
    return () => {
      window.removeEventListener('ila-auth-changed', onAuthChanged);
      window.removeEventListener('ila-auth-required', onAuthRequired);
    };
  }, []);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError('');
    try {
      const res = await loginUser({ username, password });
      if (res.data?.token && res.data?.user) {
        setAuthSession(res.data.token, res.data.user);
        setCurrentUser(res.data.user);
        setAuthModalOpen(false);
        setAuthMessage('');
      }
    } catch (err) {
      setAuthError(err.response?.data?.error || err.message || 'Sign in failed');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleQuickLoad = async () => {
    setLoadLoading(true);
    try {
      await generateLoad({ requestsPerSecond: 20, duration: 15 });
    } catch (e) {
      console.error(e);
    } finally {
      setTimeout(() => setLoadLoading(false), 1200);
    }
  };

  const handleQuickAnomaly = async () => {
    setAnomalyLoading(true);
    try {
      await triggerPaymentTimeoutSimulation({ enabled: true, errorRate: 0.40, latencyMs: 2400 });
      await generateLoad({ requestsPerSecond: 25, duration: 15 });
    } catch (e) {
      console.error(e);
    } finally {
      setTimeout(() => setAnomalyLoading(false), 1500);
    }
  };

  return (
    <>
      <header className="h-14 pro-header-glass px-5 flex items-center justify-between gap-4 z-20 sticky top-0 shrink-0">
        <div className="min-w-0 flex items-baseline gap-2.5">
          <h2 className="text-sm font-bold text-white tracking-tight truncate">{title}</h2>
          {subtitle && (
            <span className="hidden md:inline text-[11px] text-slate-400 truncate">{subtitle}</span>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {/* Quick Log Search */}
          <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 focus-within:border-indigo-500 w-52 transition-colors">
            <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <input
              type="text"
              placeholder="Search logs..."
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.target.value.trim()) {
                  navigate(`/logs?q=${encodeURIComponent(e.target.value.trim())}`);
                }
              }}
              className="bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-none w-full"
            />
          </div>

          {/* Simulate Traffic */}
          <button
            onClick={handleQuickLoad}
            disabled={loadLoading || anomalyLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
            title="Send synthetic baseline traffic (20 RPS)"
          >
            <Zap className={`w-3.5 h-3.5 ${loadLoading ? 'animate-spin' : ''}`} />
            <span>{loadLoading ? 'Generating...' : 'Simulate Traffic'}</span>
          </button>

          {/* Inject Fault */}
          <button
            onClick={handleQuickAnomaly}
            disabled={loadLoading || anomalyLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white text-xs font-medium transition-colors disabled:opacity-50"
            title="Inject payment timeout + trigger anomaly"
          >
            <Flame className={`w-3.5 h-3.5 ${anomalyLoading ? 'animate-spin' : ''}`} />
            <span>{anomalyLoading ? 'Injecting...' : 'Inject Fault'}</span>
          </button>

          {/* Auth Indicator */}
          {currentUser ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300">
              <Shield className="w-3.5 h-3.5 text-emerald-400" />
              <span className="font-medium text-white hidden sm:inline">{currentUser.username}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 uppercase">{currentUser.role}</span>
              <button
                onClick={() => { clearAuthSession(); setCurrentUser(null); }}
                className="ml-1 text-slate-500 hover:text-rose-400"
                title="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => { setAuthMessage(''); setAuthError(''); setAuthModalOpen(true); }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 hover:text-white transition-colors"
              title="Sign in for protected settings, alerts, and remediation actions"
            >
              <Lock className="w-3.5 h-3.5 text-amber-400" />
              <span>Sign In</span>
            </button>
          )}

          {/* Refresh */}
          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={isRefreshing}
              className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white transition-colors border border-slate-800"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-indigo-400' : ''}`} />
            </button>
          )}
        </div>
      </header>

      {/* Sign In Modal */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">Operator Authentication</h3>
              </div>
              <button onClick={() => setAuthModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            {authMessage && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                {authMessage}
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Username or Email</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white focus:border-indigo-500 focus:outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white focus:border-indigo-500 focus:outline-none"
                  required
                />
              </div>

              <div className="flex gap-2 text-[11px] text-slate-400">
                <button
                  type="button"
                  onClick={() => { setUsername('developer'); setPassword('devpassword123'); }}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  Use Developer
                </button>
                <button
                  type="button"
                  onClick={() => { setUsername('admin'); setPassword('adminpassword123'); }}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  Use Admin
                </button>
              </div>

              {authError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {authError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {authSubmitting ? 'Signing In...' : 'Sign In'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
