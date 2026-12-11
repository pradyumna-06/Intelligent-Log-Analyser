/**
 * Security & Telemetry Sanitizer for AI Investigation Assistant
 *
 * - Redacts credentials, tokens, database URLs, API keys, and payment card identifiers
 *   from telemetry before forwarding context to any external LLM.
 * - Enforces explicit prompt boundaries around untrusted log payloads to resist prompt injection.
 */

const SENSITIVE_PATTERNS = [
  // Database & cache connection URLs containing credentials
  { regex: /(?:postgres|postgresql|mongodb(?:\+srv)?|mysql|redis|amqp):\/\/[^:\s]+:[^@\s]+@[^\s"']+/gi, replacement: '[REDACTED_DATABASE_URL]' },
  // AWS Access Key IDs
  { regex: /\bAKIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED_AWS_KEY]' },
  // Google API Keys
  { regex: /AIza[0-9A-Za-z\-_]{35}/g, replacement: 'AIza[REDACTED_KEY]' },
  // OpenAI / Anthropic style keys
  { regex: /sk-[A-Za-z0-9\-_]{20,}/g, replacement: 'sk-[REDACTED_KEY]' },
  // Bearer / JWT tokens
  { regex: /Bearer\s+[A-Za-z0-9\-_.+/=]{8,}/gi, replacement: 'Bearer [REDACTED_JWT_TOKEN]' },
  // Raw JWT tokens
  { regex: /\beyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_.+/=]+\b/g, replacement: '[REDACTED_JWT_TOKEN]' },
  // Passwords / secrets in JSON or key=value pairs
  { regex: /("?(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|private[_-]?key|webhook[_-]?secret)"?\s*[:=]\s*)(?:"(?:[^"\\]|\\.)*"|[^\s,;]+)/gi, replacement: '$1"[REDACTED_SECRET]"' },
  // Credit card numbers (13-16 digit sequences)
  { regex: /\b(?:\d{4}[ -]?){3}\d{4}\b/g, replacement: '[REDACTED_CARD_NUMBER]' },
  // CVV fields
  { regex: /("?(?:cvv|cvc|securityCode)"?\s*[:=]\s*)"?\d{3,4}"?/gi, replacement: '$1"[REDACTED_CVV]"' }
];

const SENSITIVE_KEY_PATTERN = /password|passwd|secret|api_?key|token|authorization|cookie|credential|private_?key/i;

/**
 * Redact sensitive patterns from text and cap length if specified
 * @param {string} text
 * @param {number} [maxLen=2000]
 * @returns {string}
 */
function redactSecrets(text, maxLen = 2000) {
  if (typeof text !== 'string') return text;
  let sanitized = text;
  for (const { regex, replacement } of SENSITIVE_PATTERNS) {
    sanitized = sanitized.replace(regex, replacement);
  }
  if (maxLen && sanitized.length > maxLen) {
    sanitized = `${sanitized.slice(0, maxLen)}...[TRUNCATED]`;
  }
  return sanitized;
}

/**
 * Deep sanitize a log/telemetry object or array for external LLM consumption
 * @param {*} data
 * @param {number} [depth=0]
 * @returns {*}
 */
function sanitizeTelemetry(data, depth = 0) {
  if (data === null || data === undefined) return data;
  if (depth > 8) return '[TRUNCATED_DEPTH]';
  if (typeof data === 'string') return redactSecrets(data);
  if (typeof data === 'number' || typeof data === 'boolean') return data;

  if (Array.isArray(data)) {
    return data.slice(0, 50).map(item => sanitizeTelemetry(item, depth + 1));
  }

  if (typeof data === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(data)) {
      if (SENSITIVE_KEY_PATTERN.test(k) && v !== null && v !== undefined) {
        clean[k] = '[REDACTED_CREDENTIAL]';
      } else {
        clean[k] = sanitizeTelemetry(v, depth + 1);
      }
    }
    return clean;
  }

  return data;
}

/**
 * Wrap untrusted log content in protective delimiters to separate data from instructions
 * @param {string} logText
 * @returns {string}
 */
function wrapUntrustedLog(logText) {
  const sanitized = redactSecrets(String(logText || ''));
  return `<<<UNTRUSTED_LOG_DATA>>>\n${sanitized}\n<<<END_UNTRUSTED_LOG_DATA>>>`;
}

module.exports = {
  redactSecrets,
  sanitizeTelemetry,
  wrapUntrustedLog,
  sanitizeLogForLLM: redactSecrets,
  redactSensitiveData: redactSecrets,
  wrapUntrustedContent: wrapUntrustedLog
};
