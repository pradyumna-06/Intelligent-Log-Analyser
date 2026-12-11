/**
 * OpenTelemetry SDK Initialization & Instrumentation Module
 *
 * - Configures NodeTracerProvider with service.name & deployment.environment resource attributes
 * - Registers HTTP & Express auto-instrumentations
 * - Propagates W3C Trace Context (`traceparent` / `tracestate`) automatically across Axios & Express
 * - Exports spans to an OTLP HTTP Collector when OTEL_EXPORTER_OTLP_ENDPOINT is configured,
 *   and forwards spans to API Gateway `/api/traces/ingest` for live Trace Waterfall visualization.
 */

const config = require('@shared/config');
const api = require('@opentelemetry/api');
const { NodeTracerProvider } = require('@opentelemetry/sdk-trace-node');
const { Resource } = require('@opentelemetry/resources');
const { SimpleSpanProcessor, BatchSpanProcessor } = require('@opentelemetry/sdk-trace-base');
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
const { registerInstrumentations } = require('@opentelemetry/instrumentation');
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http');
const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express');
const axios = require('axios');

let initialized = false;
let providerInstance = null;

class GatewaySpanExporter {
  constructor(serviceName) {
    this.serviceName = serviceName;
    this.ingestUrl = `http://127.0.0.1:${config.port || 5000}/api/traces/ingest`;
  }

  export(spans, resultCallback) {
    try {
      const formatted = spans
        .filter(s => {
          const target = String(s.attributes?.['http.target'] || s.attributes?.['url.path'] || s.name || '');
          return !target.includes('/api/traces/ingest') && target !== '/health';
        })
        .map(span => {
          const ctx = span.spanContext();
          const startMs = Math.round(span.startTime[0] * 1000 + span.startTime[1] / 1e6);
          const endMs = Math.round(span.endTime[0] * 1000 + span.endTime[1] / 1e6);
          const durationMs = Math.max(1, endMs - startMs);
          const attrs = span.attributes || {};
          const statusCode = attrs['http.status_code'] ?? attrs['http.response.status_code'] ?? null;
          const isErr = span.status?.code === api.SpanStatusCode.ERROR || (typeof statusCode === 'number' && statusCode >= 400);

          return {
            otelTraceId: ctx.traceId,
            traceId: attrs['app.trace_id'] || ctx.traceId,
            spanId: ctx.spanId,
            parentSpanId: span.parentSpanId || null,
            correlationId: attrs['app.correlation_id'] || null,
            service: this.serviceName,
            operation: span.name,
            method: attrs['http.method'] || attrs['http.request.method'] || null,
            endpoint: attrs['http.target'] || attrs['url.path'] || span.name,
            statusCode: typeof statusCode === 'number' ? statusCode : (isErr ? 500 : 200),
            status: isErr ? 'ERROR' : 'OK',
            durationMs,
            timestamp: new Date(startMs).toISOString(),
            startTimeMs: startMs,
            endTimeMs: endMs,
            source: 'opentelemetry-sdk',
            attributes: attrs,
            events: (span.events || []).map(ev => ({
              name: ev.name,
              attributes: ev.attributes || {}
            }))
          };
        });

      if (formatted.length > 0) {
        axios.post(this.ingestUrl, formatted, { timeout: 1500 }).catch(() => {});
      }
      resultCallback({ code: 0 });
    } catch (err) {
      resultCallback({ code: 1, error: err });
    }
  }

  shutdown() {
    return Promise.resolve();
  }
}

/**
 * Initialize OpenTelemetry tracing before importing Express/HTTP modules.
 * @param {string} serviceName
 */
function initOpenTelemetry(serviceName) {
  if (initialized || !config.otel?.enabled) {
    return { provider: providerInstance, enabled: Boolean(config.otel?.enabled) };
  }

  try {
    const resource = new Resource({
      'service.name': serviceName,
      'service.version': '1.0.0',
      'deployment.environment': config.env || 'development'
    });

    const provider = new NodeTracerProvider({ resource });

    // 1. Export spans to API Gateway Trace Store for Trace Waterfall UI
    provider.addSpanProcessor(new SimpleSpanProcessor(new GatewaySpanExporter(serviceName)));

    // 2. Optional OTLP Collector Export when OTEL_EXPORTER_OTLP_ENDPOINT is configured
    if (config.otel?.otlpEndpoint) {
      const otlpExporter = new OTLPTraceExporter({
        url: config.otel.otlpEndpoint
      });
      provider.addSpanProcessor(new BatchSpanProcessor(otlpExporter));
    }

    provider.register();

    registerInstrumentations({
      instrumentations: [
        new HttpInstrumentation({
          ignoreIncomingRequestHook: (req) => req.url === '/health',
          ignoreOutgoingRequestHook: (opts) => String(opts.path || '').includes('/api/traces/ingest')
        }),
        new ExpressInstrumentation()
      ]
    });

    initialized = true;
    providerInstance = provider;
    return {
      provider,
      enabled: true,
      otlpExportEnabled: Boolean(config.otel?.otlpEndpoint)
    };
  } catch (err) {
    console.warn(`[OpenTelemetry:${serviceName}] Initialization warning: ${err.message}`);
    return { provider: null, enabled: false };
  }
}

function getActiveOtelSpanContext() {
  try {
    const span = api.trace.getSpan(api.context.active());
    if (!span) return null;
    const ctx = span.spanContext();
    return {
      otelTraceId: ctx.traceId,
      otelSpanId: ctx.spanId,
      span
    };
  } catch (e) {
    return null;
  }
}

function annotateActiveSpan(attrs = {}, error = null) {
  try {
    const span = api.trace.getSpan(api.context.active());
    if (!span) return;
    Object.entries(attrs).forEach(([k, v]) => {
      if (v !== null && v !== undefined) span.setAttribute(k, v);
    });
    if (error) {
      span.recordException(error);
      span.setStatus({ code: api.SpanStatusCode.ERROR, message: error.message });
    }
  } catch (e) {}
}

module.exports = {
  initOpenTelemetry,
  getActiveOtelSpanContext,
  annotateActiveSpan,
  GatewaySpanExporter,
  api
};
