const { initOpenTelemetry, annotateActiveSpan } = require('@shared/otel');
initOpenTelemetry('inventory-service');

const express = require('express');
const cors = require('cors');
const { correlationMiddleware } = require('@shared/correlation');
const { createLogger } = require('@shared/logger');

const app = express();
const PORT = 4004;
const logger = createLogger('inventory-service');

app.use(cors());
app.use(express.json());
app.use(correlationMiddleware);
app.use(logger.httpMiddleware());

let faultConfig = {
  outOfStockRate: 0.01,
  latencyMs: 45
};

app.get('/health', (req, res) => {
  res.json({
    status: 'UP',
    service: 'inventory-service',
    port: PORT,
    faultConfig,
    timestamp: new Date().toISOString()
  });
});

app.post('/api/simulation/fault', (req, res) => {
  const { outOfStockRate, latencyMs } = req.body;
  if (outOfStockRate !== undefined) faultConfig.outOfStockRate = parseFloat(outOfStockRate);
  if (latencyMs !== undefined) faultConfig.latencyMs = parseInt(latencyMs, 10);

  logger.warn(`Updated inventory fault configuration`, { metadata: { faultConfig } });
  res.json({ success: true, faultConfig });
});

// Reserve Inventory
app.post('/api/inventory/reserve', async (req, res) => {
  const { userId, orderId, items = [{ productId: 'PROD-991', quantity: 2 }], simulateFault } = req.body;
  const reservationId = `RES-${Math.floor(10000 + Math.random() * 90000)}`;

  const delayMs = faultConfig.latencyMs + Math.floor(Math.random() * 20);
  await new Promise(resolve => setTimeout(resolve, delayMs));

  const shouldFail = simulateFault === 'inventory_stockout' || Math.random() < faultConfig.outOfStockRate;

  if (shouldFail) {
    const errorMsg = `Insufficient stock available for SKU ${items[0]?.productId || 'PROD-991'}`;
    annotateActiveSpan({ 'error.type': 'InsufficientInventoryException', 'http.status_code': 409 }, new Error(errorMsg));
    logger.error(errorMsg, {
      userId,
      orderId,
      statusCode: 409,
      errorType: 'InsufficientInventoryException',
      durationMs: delayMs,
      stackTrace: `Error: ${errorMsg}\n  at InventoryRepository.reserveStock (c:/services/inventory-service/stock.js:89:15)`
    });

    return res.status(409).json({
      success: false,
      error: errorMsg,
      errorType: 'InsufficientInventoryException',
      durationMs: delayMs
    });
  }

  logger.info(`Stock reserved successfully for order ${orderId}`, {
    userId,
    orderId,
    statusCode: 200,
    durationMs: delayMs,
    metadata: { reservationId, itemsCount: items.length }
  });

  res.json({
    success: true,
    reservationId,
    orderId,
    status: 'RESERVED',
    durationMs: delayMs
  });
});

app.listen(PORT, () => {
  console.log(`[inventory-service] Running on http://localhost:${PORT}`);
});
