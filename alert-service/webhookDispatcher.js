const axios = require('axios');
const crypto = require('crypto');
const config = require('@shared/config');

/**
 * Dispatch Webhook payload with exponential backoff retries and HMAC signature
 */
async function dispatchWebhook(webhook, payload) {
  const maxRetries = webhook.retryConfig?.maxRetries || config.webhook.maxRetries || 5;
  const initialBackoff = webhook.retryConfig?.initialBackoffMs || config.webhook.initialBackoffMs || 1000;
  const secret = webhook.secret || config.webhook.secret;

  const serializedBody = JSON.stringify(payload);
  const signature = crypto
    .createHmac('sha256', secret)
    .update(serializedBody)
    .digest('hex');

  const headers = {
    'Content-Type': 'application/json',
    'X-Observability-Signature': `sha256=${signature}`,
    'X-Observability-Event': payload.eventType || 'anomaly.alert',
    'User-Agent': 'Enterprise-Log-Platform-WebhookDispatcher/1.0'
  };

  let attempt = 0;
  let lastError = null;
  let responseStatus = null;

  while (attempt < maxRetries) {
    attempt++;
    const attemptTime = new Date().toISOString();

    try {
      // console.log(`[WebhookDispatcher] Sending alert to ${webhook.url} (Attempt ${attempt}/${maxRetries})...`);
      
      const response = await axios.post(webhook.url, payload, {
        headers,
        timeout: 5000
      });

      responseStatus = response.status;
      return {
        success: true,
        attempts: attempt,
        responseStatus,
        lastAttempt: attemptTime,
        message: 'Delivered successfully'
      };
    } catch (err) {
      lastError = err.message;
      responseStatus = err.response ? err.response.status : (err.code || 'TIMEOUT');

      if (attempt < maxRetries) {
        const backoffMs = initialBackoff * Math.pow(2, attempt - 1);
        // console.warn(`[WebhookDispatcher] Attempt ${attempt} failed: ${lastError}. Retrying in ${backoffMs}ms...`);
        await new Promise(r => setTimeout(r, backoffMs));
      }
    }
  }

  return {
    success: false,
    attempts: attempt,
    responseStatus,
    lastAttempt: new Date().toISOString(),
    error: lastError || 'Max retries exhausted'
  };
}

module.exports = {
  dispatchWebhook
};
