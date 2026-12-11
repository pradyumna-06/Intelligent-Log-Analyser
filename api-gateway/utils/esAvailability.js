/**
 * Fast circuit breaker for Elasticsearch availability.
 * Prevents 1.4s+ connection-timeout stalls on every API request when ES is offline.
 */
const COOLDOWN_MS = 5 * 60 * 1000;
let nextProbeAt = 0;

function shouldTryEs() {
  return Date.now() >= nextProbeAt;
}

function markEsDown() {
  nextProbeAt = Date.now() + COOLDOWN_MS;
}

function markEsUp() {
  nextProbeAt = 0;
}

module.exports = {
  shouldTryEs,
  markEsDown,
  markEsUp
};
