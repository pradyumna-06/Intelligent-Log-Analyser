const { initOpenTelemetry, annotateActiveSpan } = require('@shared/otel');
initOpenTelemetry('order-service');

const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { correlationMiddleware, getDownstreamHeaders } = require('@shared/correlation');
const { createLogger } = require('@shared/logger');

const app = express();
const PORT = 4002;
const logger = createLogger('order-service');

app.use(cors());
app.use(express.json());
app.use(correlationMiddleware);
app.use(logger.httpMiddleware());

app.get('/health', (req, res) => {
  res.json({ status: 'UP', service: 'order-service', port: PORT, timestamp: new Date().toISOString() });
});

// Create Order -> Calls Payment -> Inventory -> Shipping
app.post('/api/orders', async (req, res) => {
  const { userId, orderId, items, totalAmount, simulateFault } = req.body;

  logger.info(`Received order creation request for ${orderId}`, {
    userId,
    orderId,
    endpoint: '/api/orders',
    method: 'POST'
  });

  try {
    // 1. Process Payment (Port 4003)
    logger.info(`Delegating payment processing to payment-service for ${orderId}`, { userId, orderId });
    const paymentHeaders = getDownstreamHeaders({ 'x-user-id': userId, 'x-order-id': orderId });
    
    const paymentRes = await axios.post('http://localhost:4003/api/payment/process', {
      userId,
      orderId,
      amount: totalAmount,
      simulateFault
    }, { headers: paymentHeaders, timeout: 5000 });

    const paymentData = paymentRes.data;
    logger.info(`Payment verified for order ${orderId}, txn: ${paymentData.transactionId}`, { userId, orderId });

    // 2. Reserve Inventory (Port 4004)
    logger.info(`Reserving inventory for ${orderId}`, { userId, orderId });
    const inventoryHeaders = getDownstreamHeaders({ 'x-user-id': userId, 'x-order-id': orderId });
    
    const inventoryRes = await axios.post('http://localhost:4004/api/inventory/reserve', {
      userId,
      orderId,
      items,
      simulateFault
    }, { headers: inventoryHeaders, timeout: 4000 });

    logger.info(`Inventory reserved successfully for ${orderId}`, { userId, orderId });

    // 3. Dispatch Shipping (Port 4005)
    logger.info(`Requesting fulfillment dispatch for ${orderId}`, { userId, orderId });
    const shippingHeaders = getDownstreamHeaders({ 'x-user-id': userId, 'x-order-id': orderId });
    
    const shippingRes = await axios.post('http://localhost:4005/api/shipping/dispatch', {
      userId,
      orderId,
      address: '742 Evergreen Terrace, Springfield',
      simulateFault
    }, { headers: shippingHeaders, timeout: 4000 });

    logger.info(`Order ${orderId} successfully completed and dispatched`, {
      userId,
      orderId,
      statusCode: 201,
      metadata: {
        trackingNumber: shippingRes.data.trackingNumber,
        paymentId: paymentData.transactionId
      }
    });

    res.status(201).json({
      success: true,
      orderId,
      status: 'CONFIRMED',
      payment: paymentData,
      inventory: inventoryRes.data,
      shipping: shippingRes.data
    });

  } catch (err) {
    const statusCode = err.response ? err.response.status : 500;
    const errorDetails = err.response ? err.response.data : { message: err.message };

    annotateActiveSpan({ 'error.type': (errorDetails && errorDetails.errorType) || 'OrderPipelineFailure' }, err);
    logger.error(`Order processing pipeline failed for ${orderId}: ${err.message}`, {
      userId,
      orderId,
      statusCode,
      errorType: (errorDetails && errorDetails.errorType) || 'OrderPipelineFailure',
      stackTrace: err.stack
    });

    res.status(statusCode).json({
      success: false,
      error: 'Order processing failed',
      details: errorDetails
    });
  }
});

app.listen(PORT, () => {
  console.log(`[order-service] Running on http://localhost:${PORT}`);
});
