const { initOpenTelemetry, annotateActiveSpan } = require('@shared/otel');
initOpenTelemetry('payment-service');

const express = require('express');
const cors = require('cors');
const { correlationMiddleware } = require('@shared/correlation');
const { createLogger } = require('@shared/logger');

const app = express();
const PORT = 4003;
const logger = createLogger('payment-service');

app.use(cors());
app.use(express.json());
app.use(correlationMiddleware);
app.use(logger.httpMiddleware());

// In-memory simulation config
let faultConfig = {
  paymentTimeout: false,
  errorRate: 0.02, // 2% normal baseline failure rate
  latencyMs: 80,   // 80ms normal latency
  failureMode: null // 'PaymentGatewayTimeout', 'CardDeclined', 'DatabaseTimeout'
};

app.get('/health', (req, res) => {
  res.json({
    status: 'UP',
    service: 'payment-service',
    port: PORT,
    faultConfig,
    timestamp: new Date().toISOString()
  });
});

// Configure fault simulation dynamically
app.post('/api/simulation/fault', (req, res) => {
  const { paymentTimeout, errorRate, latencyMs, failureMode } = req.body;
  if (paymentTimeout !== undefined) faultConfig.paymentTimeout = Boolean(paymentTimeout);
  if (errorRate !== undefined) faultConfig.errorRate = parseFloat(errorRate);
  if (latencyMs !== undefined) faultConfig.latencyMs = parseInt(latencyMs, 10);
  if (failureMode !== undefined) faultConfig.failureMode = failureMode;

  logger.warn(`Updated payment fault simulation configuration`, {
    metadata: { faultConfig }
  });

  res.json({ success: true, faultConfig });
});

// Process Payment
app.post('/api/payment/process', async (req, res) => {
  const { userId, orderId, amount = 100, simulateFault } = req.body;
  const transactionId = `TXN-${Math.floor(100000 + Math.random() * 900000)}`;

  // Determine if this request should fail
  const isTimeout = simulateFault === 'timeout' || faultConfig.paymentTimeout;
  const randomFail = Math.random() < faultConfig.errorRate;
  const shouldFail = isTimeout || randomFail || simulateFault === 'error';

  const delayMs = isTimeout ? 2400 : (faultConfig.latencyMs + Math.floor(Math.random() * 40));

  logger.info(`Processing payment authorization for $${amount} on order ${orderId}`, {
    userId,
    orderId,
    endpoint: '/api/payment/process',
    method: 'POST',
    metadata: { amount, transactionId }
  });

  // Simulate gateway latency
  await new Promise(resolve => setTimeout(resolve, delayMs));

  if (shouldFail) {
    const errorType = isTimeout ? 'PaymentGatewayTimeout' : (faultConfig.failureMode || 'PaymentProcessingException');
    const statusCode = isTimeout ? 504 : 500;
    const errorMsg = isTimeout 
      ? `Payment gateway timed out after ${delayMs}ms communicating with Stripe/Visa processor`
      : `Payment transaction ${transactionId} rejected by acquiring bank`;

    annotateActiveSpan({ 'error.type': errorType, 'http.status_code': statusCode }, new Error(errorMsg));
    logger.error(errorMsg, {
      userId,
      orderId,
      statusCode,
      errorType,
      durationMs: delayMs,
      stackTrace: `Error: ${errorMsg}\n  at PaymentGatewayClient.processTransaction (c:/services/payment-service/gateway.js:42:12)\n  at processPayment (c:/services/payment-service/index.js:58:9)`
    });

    return res.status(statusCode).json({
      success: false,
      error: errorMsg,
      errorType,
      transactionId,
      durationMs: delayMs
    });
  }

  logger.info(`Payment authorized successfully for order ${orderId}`, {
    userId,
    orderId,
    statusCode: 200,
    durationMs: delayMs,
    metadata: { transactionId, status: 'APPROVED' }
  });

  res.json({
    success: true,
    transactionId,
    orderId,
    amount,
    status: 'COMPLETED',
    durationMs: delayMs
  });
});

app.listen(PORT, () => {
  console.log(`[payment-service] Running on http://localhost:${PORT}`);
});
