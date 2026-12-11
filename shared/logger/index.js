const { Kafka, CompressionTypes, logLevel } = require('kafkajs');
const config = require('@shared/config');
const { getCorrelationContext } = require('@shared/correlation');
const { normalizeLog } = require('@shared/schemas');

class StructuredLogger {
  constructor(serviceName) {
    this.serviceName = serviceName || 'unknown-service';
    this.environment = config.env || 'development';
    this.topic = config.kafka.topics.logs;
    this.buffer = [];
    this.flushInterval = 200; // ms
    this.isProducerConnected = false;
    this.producer = null;
    
    this.initKafka();
    this.startFlushTimer();
  }

  initKafka() {
    try {
      this.kafka = new Kafka({
        clientId: `${config.kafka.clientId}-${this.serviceName}`,
        brokers: config.kafka.brokers,
        logLevel: logLevel.ERROR,
        retry: {
          initialRetryTime: 300,
          retries: 5
        }
      });

      this.producer = this.kafka.producer({
        allowAutoTopicCreation: true,
        transactionTimeout: 30000
      });

      this.producer.connect()
        .then(() => {
          this.isProducerConnected = true;
          // console.log(`[KafkaProducer:${this.serviceName}] Connected to Kafka brokers: ${config.kafka.brokers.join(',')}`);
        })
        .catch(err => {
          // console.warn(`[KafkaProducer:${this.serviceName}] Kafka connection pending/unavailable: ${err.message}`);
          this.isProducerConnected = false;
        });
    } catch (e) {
      // console.warn(`[KafkaProducer:${this.serviceName}] Kafka initialization error: ${e.message}`);
    }
  }

  startFlushTimer() {
    setInterval(() => {
      this.flushBuffer();
    }, this.flushInterval).unref();
  }

  async flushBuffer() {
    if (!this.isProducerConnected || this.buffer.length === 0) {
      return;
    }

    const messagesToSend = [...this.buffer];
    this.buffer = [];

    try {
      const records = messagesToSend.map(logEntry => ({
        key: logEntry.correlationId || logEntry.traceId || this.serviceName,
        value: JSON.stringify(logEntry)
      }));

      await this.producer.send({
        topic: this.topic,
        messages: records
      });
    } catch (err) {
      // Re-queue up to 200 items to avoid infinite memory growth
      this.buffer = [...messagesToSend.slice(-200), ...this.buffer].slice(-500);
      // console.error(`[KafkaProducer:${this.serviceName}] Failed to send logs to Kafka: ${err.message}`);
    }
  }

  formatLog(level, message, meta = {}) {
    const context = getCorrelationContext();
    const now = new Date().toISOString();

    const raw = {
      timestamp: now,
      receivedAt: now,
      level,
      service: this.serviceName,
      environment: this.environment,
      message,
      userId: meta.userId || context.userId || null,
      orderId: meta.orderId || context.orderId || null,
      correlationId: meta.correlationId || context.correlationId || null,
      traceId: meta.traceId || context.traceId || null,
      spanId: meta.spanId || context.spanId || null,
      parentSpanId: meta.parentSpanId || context.parentSpanId || null,
      endpoint: meta.endpoint || null,
      method: meta.method || null,
      statusCode: meta.statusCode || null,
      errorType: meta.errorType || (meta.error && meta.error.name) || null,
      stackTrace: meta.stackTrace || (meta.error && meta.error.stack) || null,
      durationMs: meta.durationMs !== undefined ? meta.durationMs : null,
      metadata: meta.metadata || {}
    };

    return normalizeLog(raw);
  }

  emit(level, message, meta = {}) {
    const logObj = this.formatLog(level, message, meta);

    // Print to stdout
    const logLine = JSON.stringify(logObj);
    if (level === 'ERROR' || level === 'FATAL') {
      console.error(logLine);
    } else if (level === 'WARN') {
      console.warn(logLine);
    } else {
      console.log(logLine);
    }

    // Queue for Kafka Producer
    this.buffer.push(logObj);

    // If buffer is large, flush immediately
    if (this.buffer.length >= 50 && this.isProducerConnected) {
      this.flushBuffer();
    }

    return logObj;
  }

  info(message, meta) {
    return this.emit('INFO', message, meta);
  }

  warn(message, meta) {
    return this.emit('WARN', message, meta);
  }

  error(message, meta) {
    return this.emit('ERROR', message, meta);
  }

  debug(message, meta) {
    return this.emit('DEBUG', message, meta);
  }

  /**
   * Express middleware to automatically log inbound HTTP requests and completed responses
   */
  httpMiddleware() {
    return (req, res, next) => {
      const startTime = Date.now();
      const endpoint = req.originalUrl || req.url;
      const method = req.method;

      res.on('finish', () => {
        const durationMs = Date.now() - startTime;
        const statusCode = res.statusCode;
        const level = statusCode >= 500 ? 'ERROR' : (statusCode >= 400 ? 'WARN' : 'INFO');
        const message = `${method} ${endpoint} - ${statusCode} (${durationMs}ms)`;

        this.emit(level, message, {
          endpoint,
          method,
          statusCode,
          durationMs,
          errorType: statusCode >= 400 ? (res.locals.errorType || `HTTP_${statusCode}`) : null
        });
      });

      next();
    };
  }

  async close() {
    if (this.producer && this.isProducerConnected) {
      await this.flushBuffer();
      await this.producer.disconnect();
    }
  }
}

/**
 * Factory function to create or cache a logger instance for a service
 */
const loggerInstances = new Map();

function createLogger(serviceName) {
  if (!loggerInstances.has(serviceName)) {
    loggerInstances.set(serviceName, new StructuredLogger(serviceName));
  }
  return loggerInstances.get(serviceName);
}

module.exports = {
  createLogger,
  StructuredLogger
};
