import React, { useState } from 'react';
import {
  BookOpen,
  Code2,
  Terminal,
  Send,
  CheckCircle2,
  Copy,
  Check,
  Layers,
  Zap,
  Server,
  ArrowRight,
  ShieldCheck,
  Cpu
} from 'lucide-react';
import Header from '../components/Header';
import JsonViewer from '../components/JsonViewer';
import axios from 'axios';

export default function SetupGuide() {
  const [selectedLanguage, setSelectedLanguage] = useState('nodejs');
  const [copiedKey, setCopiedKey] = useState(null);
  
  // Interactive test log sender state
  const [testService, setTestService] = useState('my-production-service');
  const [testLevel, setTestLevel] = useState('INFO');
  const [testMessage, setTestMessage] = useState('User checkout completed successfully');
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const copyToClipboard = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSendTestLog = async (e) => {
    e.preventDefault();
    setSendingTest(true);
    setTestResult(null);

    const payload = {
      timestamp: new Date().toISOString(),
      service: testService,
      level: testLevel,
      message: testMessage,
      environment: 'production',
      correlationId: `req-${Math.random().toString(36).substring(2, 9)}`,
      traceId: `trace-${Math.random().toString(36).substring(2, 14)}`,
      spanId: `span-${Math.random().toString(36).substring(2, 10)}`,
      endpoint: '/api/v1/orders',
      method: 'POST',
      statusCode: testLevel === 'ERROR' ? 500 : 200,
      durationMs: Math.floor(40 + Math.random() * 80),
      errorType: testLevel === 'ERROR' ? 'ExternalServiceException' : null
    };

    try {
      const res = await axios.post('/api/logs/ingest', payload);
      setTestResult({
        success: true,
        message: `Successfully ingested 1 log into Elasticsearch! You can now search for '${testService}' in Log Explorer.`,
        payload
      });
    } catch (err) {
      setTestResult({
        success: false,
        message: `Ingestion failed: ${err.message}`
      });
    } finally {
      setSendingTest(false);
    }
  };

  const codeSnippets = {
    nodejs: `// 1. Install Kafka client:
// npm install kafkajs uuid

import { Kafka } from 'kafkajs';
import { v4 as uuidv4 } from 'uuid';

const kafka = new Kafka({
  clientId: 'my-actual-project',
  brokers: ['localhost:9092']
});

const producer = kafka.producer();
await producer.connect();

export async function logEvent({ level, message, req, error, durationMs }) {
  const correlationId = req?.headers['x-correlation-id'] || \`req-\${uuidv4().substring(0, 8)}\`;
  const traceId = req?.headers['x-trace-id'] || \`trace-\${uuidv4().replace(/-/g, '').substring(0, 16)}\`;
  
  const logPayload = {
    timestamp: new Date().toISOString(),
    service: 'my-actual-project', // Your application name
    environment: process.env.NODE_ENV || 'production',
    level: level.toUpperCase(),   // 'INFO', 'WARN', 'ERROR'
    message: message,
    correlationId,
    traceId,
    spanId: \`span-\${uuidv4().replace(/-/g, '').substring(0, 12)}\`,
    endpoint: req?.originalUrl || null,
    method: req?.method || null,
    statusCode: req?.res?.statusCode || (error ? 500 : 200),
    errorType: error ? error.name : null,
    stackTrace: error ? error.stack : null,
    durationMs: durationMs || null
  };

  await producer.send({
    topic: 'application-logs',
    messages: [{
      key: correlationId,
      value: JSON.stringify(logPayload)
    }]
  });
}`,

    python: `# 1. Install Kafka client:
# pip install confluent-kafka

import json
from datetime import datetime, timezone
import uuid
from confluent_kafka import Producer

producer = Producer({'bootstrap.servers': 'localhost:9092'})

def emit_log(level, message, correlation_id=None, trace_id=None, status_code=200, duration_ms=None, error_type=None):
    cid = correlation_id or f"req-{uuid.uuid4().hex[:8]}"
    tid = trace_id or f"trace-{uuid.uuid4().hex[:16]}"
    
    log_doc = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "service": "my-python-service",  # Your application name
        "environment": "production",
        "level": level.upper(),           # INFO, WARN, ERROR
        "message": message,
        "correlationId": cid,
        "traceId": tid,
        "spanId": f"span-{uuid.uuid4().hex[:10]}",
        "statusCode": status_code,
        "durationMs": duration_ms,
        "errorType": error_type
    }
    
    producer.produce(
        topic='application-logs',
        key=cid.encode('utf-8'),
        value=json.dumps(log_doc).encode('utf-8')
    )
    producer.flush()

# Example:
# emit_log("ERROR", "Database query timeout", error_type="TimeoutException", duration_ms=2300, status_code=504)`,

    java: `<!-- 1. Add Logback Kafka Appender to pom.xml -->
<dependency>
    <groupId>com.github.danielwegener</groupId>
    <artifactId>logback-kafka-appender</artifactId>
    <version>0.2.0-RC2</version>
</dependency>
<dependency>
    <groupId>net.logstash.logback</groupId>
    <artifactId>logstash-logback-encoder</artifactId>
    <version>7.4</version>
</dependency>

<!-- 2. Configure src/main/resources/logback.xml -->
<configuration>
    <appender name="KafkaAppender" class="com.github.danielwegener.logback.kafka.KafkaAppender">
        <topic>application-logs</topic>
        <producerConfig>bootstrap.servers=localhost:9092</producerConfig>
        <producerConfig>acks=1</producerConfig>
        
        <layout class="net.logstash.logback.layout.LogstashLayout">
            <customFields>{"service":"my-spring-service","environment":"production"}</customFields>
        </layout>
    </appender>

    <root level="INFO">
        <appender-ref ref="KafkaAppender" />
    </root>
</configuration>`,

    http: `# Direct HTTP POST Ingestion (No Kafka driver required!)
# POST http://localhost:5000/api/logs/ingest

curl -X POST http://localhost:5000/api/logs/ingest \\
  -H "Content-Type: application/json" \\
  -d '{
    "timestamp": "2026-09-30T12:00:00.000Z",
    "service": "customer-billing-api",
    "environment": "production",
    "level": "ERROR",
    "message": "Stripe payment gateway refused card authorization",
    "userId": "U-99281",
    "orderId": "ORD-1288",
    "correlationId": "req-98fa7c",
    "traceId": "trace-88192a",
    "spanId": "span-0012",
    "endpoint": "/api/v1/charge",
    "method": "POST",
    "statusCode": 500,
    "errorType": "PaymentGatewayTimeout",
    "durationMs": 2400
  }'`,

    filebeat: `# Filebeat Configuration (Ship existing log files to Kafka)
# filebeat.yml

filebeat.inputs:
  - type: filestream
    id: application-logs-stream
    enabled: true
    paths:
      - C:/my-app/logs/*.log
      - /var/log/my-app/*.log
    json.keys_under_root: true
    json.add_error_key: true

output.kafka:
  hosts: ["localhost:9092"]
  topic: 'application-logs'
  required_acks: 1
  compression: gzip`
  };

  return (
    <div className="flex-1 flex flex-col h-screen overflow-y-auto bg-[#0B0F19]">
      <Header
        title="Real Project Setup & Integration Guide"
        subtitle="Connect any external application, microservice, or server to the Enterprise Observability Platform"
      />

      <div className="p-6 space-y-8 max-w-7xl mx-auto w-full">
        
        {/* Top Hero Banner */}
        <div className="p-6 rounded-2xl bg-gradient-to-r from-indigo-950/60 via-slate-900 to-[#111827] border border-indigo-500/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-xl shadow-indigo-950/20">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 text-[11px] font-mono font-bold">
                SDK & Integration Hub
              </span>
              <span className="text-xs text-slate-400">• Native Windows / Localhost</span>
            </div>
            <h2 className="text-lg font-bold text-white tracking-tight">
              Connect Any Project in Less Than 3 Minutes
            </h2>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Stream logs into the Kafka ingestion pipeline or push via HTTP. The platform will automatically index your logs in Elasticsearch, maintain live metrics in Redis, detect Z-Score statistical anomalies, and reconstruct distributed traces.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="p-3.5 bg-slate-900/90 rounded-xl border border-slate-800 text-center font-mono">
              <span className="text-[10px] text-slate-500 uppercase block">Kafka Broker</span>
              <span className="text-xs font-bold text-indigo-400">localhost:9092</span>
            </div>
            <div className="p-3.5 bg-slate-900/90 rounded-xl border border-slate-800 text-center font-mono">
              <span className="text-[10px] text-slate-500 uppercase block">HTTP Ingest Port</span>
              <span className="text-xs font-bold text-emerald-400">localhost:5000</span>
            </div>
          </div>
        </div>

        {/* 3 Steps Overview Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          
          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/20 text-indigo-400 font-bold flex items-center justify-center font-mono text-xs">
              01
            </div>
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">Choose Ingestion Mode</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Use <strong>Direct Kafka Streaming</strong> for high-throughput microservices, or <strong>HTTP POST</strong> (`/api/logs/ingest`) for simple serverless or script reporting.
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-purple-500/20 text-purple-400 font-bold flex items-center justify-center font-mono text-xs">
              02
            </div>
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">Include Tracing Context</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Attach <code className="text-indigo-300 font-mono text-[10px]">correlationId</code> and <code className="text-indigo-300 font-mono text-[10px]">traceId</code> in your log payloads to enable automatic cross-service waterfall reconstruction.
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[#111827] border border-slate-800 space-y-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 font-bold flex items-center justify-center font-mono text-xs">
              03
            </div>
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">Automatic Observability</h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Your service will instantly appear in <strong>Log Explorer</strong>, <strong>Services Matrix</strong>, and will be continuously monitored by the <strong>Z-Score Anomaly Engine</strong>.
            </p>
          </div>

        </div>

        {/* Language Code Snippets Section */}
        <div className="p-6 bg-[#111827] border border-slate-800 rounded-xl space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-4 border-b border-slate-800 gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Code2 className="w-4 h-4 text-indigo-400" /> Integration Code Examples
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Copy and paste the SDK snippet directly into your backend project.
              </p>
            </div>

            {/* Language Selector Pills */}
            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800 text-xs font-mono overflow-x-auto">
              {[
                { id: 'nodejs', name: 'Node.js' },
                { id: 'python', name: 'Python' },
                { id: 'java', name: 'Java / Spring' },
                { id: 'http', name: 'HTTP / cURL' },
                { id: 'filebeat', name: 'Filebeat' }
              ].map(lang => (
                <button
                  key={lang.id}
                  onClick={() => setSelectedLanguage(lang.id)}
                  className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                    selectedLanguage === lang.id
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang.name}
                </button>
              ))}
            </div>
          </div>

          {/* Code Display Area */}
          <div className="relative rounded-xl bg-slate-950 border border-slate-800 p-4 font-mono text-xs text-slate-300">
            <button
              onClick={() => copyToClipboard(codeSnippets[selectedLanguage], selectedLanguage)}
              className="absolute top-3 right-3 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[11px] font-sans flex items-center gap-1.5 transition-colors border border-slate-700"
            >
              {copiedKey === selectedLanguage ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Code</span>
                </>
              )}
            </button>

            <pre className="overflow-x-auto leading-relaxed text-[11px] pt-6 font-mono text-indigo-200">
              {codeSnippets[selectedLanguage]}
            </pre>
          </div>
        </div>

        {/* Live Interactive Ingest Test Box */}
        <div className="p-6 bg-[#111827] border border-slate-800 rounded-xl space-y-4">
          <div className="pb-3 border-b border-slate-800">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-400" /> Live Ingestion Tester
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Simulate an external project sending a live log right now to verify Elasticsearch ingestion and dashboard visibility.
            </p>
          </div>

          <form onSubmit={handleSendTestLog} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                  External Service Name
                </label>
                <input
                  type="text"
                  required
                  value={testService}
                  onChange={(e) => setTestService(e.target.value)}
                  placeholder="e.g. auth-service-prod"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                  Log Level
                </label>
                <select
                  value={testLevel}
                  onChange={(e) => setTestLevel(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                >
                  <option value="INFO">INFO</option>
                  <option value="WARN">WARN</option>
                  <option value="ERROR">ERROR</option>
                  <option value="DEBUG">DEBUG</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] uppercase font-mono text-slate-400 block mb-1 font-bold">
                  Log Message
                </label>
                <input
                  type="text"
                  required
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  placeholder="e.g. Database connection refreshed"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={sendingTest}
              className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingTest ? 'Sending Log...' : 'Send Test Log from Real Project'}</span>
            </button>
          </form>

          {/* Test Result Display */}
          {testResult && (
            <div className={`p-4 rounded-xl border space-y-2 animate-fade-in ${
              testResult.success ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300' : 'bg-rose-950/30 border-rose-500/40 text-rose-300'
            }`}>
              <div className="flex items-center gap-2 text-xs font-bold">
                {testResult.success ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Zap className="w-4 h-4 text-rose-400" />}
                <span>{testResult.message}</span>
              </div>
              {testResult.payload && (
                <div className="mt-2">
                  <span className="text-[10px] uppercase font-mono text-slate-400 block mb-1">Ingested Document:</span>
                  <JsonViewer data={testResult.payload} />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Section 4: Distributed Tracing Header Propagation Rules */}
        <div className="p-6 bg-[#111827] border border-slate-800 rounded-xl space-y-4">
          <div className="pb-3 border-b border-slate-800">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-indigo-400" /> OpenTelemetry Header Propagation Specification
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              To reconstruct distributed request waterfalls across multiple services, propagate these HTTP headers downstream:
            </p>
          </div>

          <div className="overflow-x-auto font-mono text-xs">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-900/80 text-[10px] uppercase text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-4">Header Name</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4">Example Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-[11px]">
                <tr>
                  <td className="py-2.5 px-4 text-indigo-400 font-bold">x-correlation-id</td>
                  <td className="py-2.5 px-4 text-slate-300">Unique identifier for the entire user transaction across all hops</td>
                  <td className="py-2.5 px-4 text-slate-400">req-7f81a2</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-indigo-400 font-bold">x-trace-id</td>
                  <td className="py-2.5 px-4 text-slate-300">OpenTelemetry root trace identifier</td>
                  <td className="py-2.5 px-4 text-slate-400">trace-9827361a</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-indigo-400 font-bold">x-span-id</td>
                  <td className="py-2.5 px-4 text-slate-300">Identifier for the current service execution block</td>
                  <td className="py-2.5 px-4 text-slate-400">span-001a9b</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-indigo-400 font-bold">x-parent-span-id</td>
                  <td className="py-2.5 px-4 text-slate-300">Identifier of the upstream caller span</td>
                  <td className="py-2.5 px-4 text-slate-400">span-root01</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
}
