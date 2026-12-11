const { initOpenTelemetry, annotateActiveSpan } = require('@shared/otel');
initOpenTelemetry('shipping-service');

const express = require('express');
const cors = require('cors');
const { correlationMiddleware } = require('@shared/correlation');
const { createLogger } = require('@shared/logger');

const app = express();
const PORT = 4005;
const logger = createLogger('shipping-service');

app.use(cors());
app.use(express.json());
app.use(correlationMiddleware);
app.use(logger.httpMiddleware());

let faultConfig = {
  carrierFailureRate: 0.01,
  latencyMs: 35
};

app.get('/health', (req, res) => {
  res.json({
    status: 'UP',
    service: 'shipping-service',
    port: PORT,
    faultConfig,
    timestamp: new Date().toISOString()
  });
});

app.post('/api/simulation/fault', (req, res) => {
  const { carrierFailureRate, latencyMs } = req.body;
  if (carrierFailureRate !== undefined) faultConfig.carrierFailureRate = parseFloat(carrierFailureRate);
  if (latencyMs !== undefined) faultConfig.latencyMs = parseInt(latencyMs, 10);

  logger.warn(`Updated shipping fault configuration`, { metadata: { faultConfig } });
  res.json({ success: true, faultConfig });
});

// Dispatch Shipping
app.post('/api/shipping/dispatch', async (req, res) => {
  const { userId, orderId, address = '742 Evergreen Terrace, Springfield', simulateFault } = req.body;
  const trackingNumber = `TRK-${Math.floor(10000000 + Math.random() * 90000000)}`;

  const delayMs = faultConfig.latencyMs + Math.floor(Math.random() * 15);
  await new Promise(resolve => setTimeout(resolve, delayMs));

  const shouldFail = simulateFault === 'shipping_carrier_failure' || Math.random() < faultConfig.carrierFailureRate;

  if (shouldFail) {
    const errorMsg = `Carrier API connection timeout when generating label for ${orderId}`;
    annotateActiveSpan({ 'error.type': 'CarrierServiceUnavailableException', 'http.status_code': 502 }, new Error(errorMsg));
    logger.error(errorMsg, {
      userId,
      orderId,
      statusCode: 502,
      errorType: 'CarrierServiceUnavailableException',
      durationMs: delayMs,
      stackTrace: `Error: ${errorMsg}\n  at FedExCarrierAdapter.createLabel (c:/services/shipping-service/fedex.js:52:19)`
    });

    return res.status(502).json({
      success: false,
      error: errorMsg,
      errorType: 'CarrierServiceUnavailableException',
      durationMs: delayMs
    });
  }

  logger.info(`Shipping label generated & package queued for dispatch: ${trackingNumber}`, {
    userId,
    orderId,
    statusCode: 200,
    durationMs: delayMs,
    metadata: { trackingNumber, address, carrier: 'FedEx Priority' }
  });

  res.json({
    success: true,
    trackingNumber,
    orderId,
    status: 'DISPATCHED',
    carrier: 'FedEx Priority',
    durationMs: delayMs
  });
});

app.listen(PORT, () => {
  console.log(`[shipping-service] Running on http://localhost:${PORT}`);
});
