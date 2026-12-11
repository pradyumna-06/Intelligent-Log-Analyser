const { initOpenTelemetry, annotateActiveSpan } = require('@shared/otel');
initOpenTelemetry('login-service');

const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { correlationMiddleware, getDownstreamHeaders } = require('@shared/correlation');
const { createLogger } = require('@shared/logger');

const app = express();
const PORT = 4001;
const logger = createLogger('login-service');

app.use(cors());
app.use(express.json());
app.use(correlationMiddleware);
app.use(logger.httpMiddleware());

// Health Check
app.get('/health', (req, res) => {
  res.json({ status: 'UP', service: 'login-service', port: PORT, timestamp: new Date().toISOString() });
});

// Login Endpoint
app.post('/api/auth/login', (req, res) => {
  const { username = 'developer@enterprise.io', password } = req.body;
  const userId = req.body.userId || `U${Math.floor(10000 + Math.random() * 90000)}`;

  logger.info(`User authentication attempt for ${username}`, { userId });

  // Simulate authentication validation
  if (password === 'invalid') {
    logger.warn(`Failed login attempt for user: ${username}`, {
      userId,
      errorType: 'InvalidCredentialsException',
      statusCode: 401
    });
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = `jwt-demo-${Buffer.from(JSON.stringify({ userId, username, exp: Date.now() + 86400000 })).toString('base64')}`;
  logger.info(`Authentication successful for ${username}`, { userId, statusCode: 200 });

  res.json({
    success: true,
    token,
    user: { id: userId, username, role: 'DEVELOPER' }
  });
});

// User Checkout Orchestrator (Login -> Order -> Payment -> Inventory -> Shipping)
app.post('/api/user/checkout', async (req, res) => {
  const userId = req.body.userId || `U${Math.floor(10000 + Math.random() * 90000)}`;
  const orderId = req.body.orderId || `ORD${Math.floor(1000 + Math.random() * 9000)}`;
  const items = req.body.items || [{ productId: 'PROD-991', quantity: 2, price: 120 }];
  const totalAmount = req.body.totalAmount || 240;

  logger.info(`Initiating complete checkout transaction for user ${userId}`, {
    userId,
    orderId,
    metadata: { itemsCount: items.length, totalAmount }
  });

  try {
    // Call downstream order-service (Port 4002)
    const headers = getDownstreamHeaders({ 'x-user-id': userId, 'x-order-id': orderId });
    
    const orderResponse = await axios.post('http://localhost:4002/api/orders', {
      userId,
      orderId,
      items,
      totalAmount,
      simulateFault: req.body.simulateFault
    }, { headers, timeout: 6000 });

    logger.info(`Checkout transaction completed successfully for ${orderId}`, {
      userId,
      orderId,
      statusCode: 200
    });

    res.json({
      success: true,
      orderId,
      order: orderResponse.data
    });
  } catch (err) {
    const statusCode = err.response ? err.response.status : 500;
    const errorDetails = err.response ? err.response.data : { message: err.message };

    annotateActiveSpan({ 'error.type': (errorDetails && errorDetails.errorType) || 'CheckoutOrchestrationError' }, err);
    logger.error(`Checkout transaction failed for ${orderId}: ${err.message}`, {
      userId,
      orderId,
      statusCode,
      errorType: (errorDetails && errorDetails.errorType) || 'CheckoutOrchestrationError',
      stackTrace: err.stack
    });

    res.status(statusCode).json({
      success: false,
      error: 'Checkout failed',
      details: errorDetails
    });
  }
});

app.listen(PORT, () => {
  console.log(`[login-service] Running on http://localhost:${PORT}`);
});
