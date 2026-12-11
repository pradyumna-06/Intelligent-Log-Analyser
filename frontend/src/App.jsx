import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Overview from './pages/Overview';
import LogExplorer from './pages/LogExplorer';
import TraceExplorer from './pages/TraceExplorer';
import Services from './pages/Services';
import Anomalies from './pages/Anomalies';
import FailurePropagation from './pages/FailurePropagation';
import InvestigationAssistant from './pages/InvestigationAssistant';
import ErrorIntelligence from './pages/ErrorIntelligence';
import Alerts from './pages/Alerts';
import Analytics from './pages/Analytics';
import Settings from './pages/Settings';
import SetupGuide from './pages/SetupGuide';

export default function App() {
  return (
    <Router>
      <div className="flex h-screen bg-[#0B0F19] text-slate-100 overflow-hidden">
        {/* Persistent Observability Sidebar */}
        <Sidebar />

        {/* Dynamic Route Content */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/logs" element={<LogExplorer />} />
            <Route path="/traces" element={<TraceExplorer />} />
            <Route path="/services" element={<Services />} />
            <Route path="/anomalies" element={<Anomalies />} />
            <Route path="/propagation" element={<FailurePropagation />} />
            <Route path="/investigation" element={<InvestigationAssistant />} />
            <Route path="/errors" element={<ErrorIntelligence />} />
            <Route path="/alerts" element={<Alerts />} />
            <Route path="/analytics" element={<Analytics />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/setup-guide" element={<SetupGuide />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </Router>
  );
}
