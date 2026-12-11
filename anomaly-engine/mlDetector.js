/**
 * Node.js Bridge for Optional Isolation Forest ML Anomaly Detector
 *
 * - Collects ONLY actual observed service telemetry vectors (never synthetic data).
 * - Requires minimum historical sample count before scoring.
 * - Compares ML predictions side-by-side with statistical Adaptive Z-Score & Multi-Signal.
 * - Optional and configurable via ML_DETECTOR_ENABLED=true in .env.
 */

const { spawn } = require('child_process');
const path = require('path');
const config = require('@shared/config');

const SCRIPT_PATH = path.resolve(__dirname, 'ml/isolation_forest.py');

class IsolationForestDetector {
  constructor(options = {}) {
    this.pythonCmd = options.pythonCommand || config.ml?.pythonCommand || 'python';
    this.minSamples = options.minTrainingSamples || config.ml?.minTrainingSamples || 20;
    this.contamination = options.contamination || config.ml?.contamination || 0.08;
    this.historyByService = new Map(); // service -> Array<[rps, errorRate, avgLatency, p95Latency, zScore]>
    this.maxHistory = 200;
  }

  isEnabled() {
    return Boolean(config.ml?.enabled);
  }

  toVector(telemetry = {}) {
    return [
      Number(telemetry.currentRps) || 0,
      Number(telemetry.currentErrorRate) || 0,
      Number(telemetry.currentLatency) || 0,
      Number(telemetry.p95Latency ?? telemetry.currentLatency) || 0,
      Math.abs(Number(telemetry.zScore) || 0)
    ];
  }

  /**
   * Append a genuine telemetry observation for a service (excluding extreme confirmed spikes if desired)
   */
  recordObservation(service, telemetry, excludeFromTraining = false) {
    if (!service || excludeFromTraining) return;
    if (!this.historyByService.has(service)) {
      this.historyByService.set(service, []);
    }
    const list = this.historyByService.get(service);
    list.push(this.toVector(telemetry));
    if (list.length > this.maxHistory) list.shift();
  }

  getTrainingSampleCount(service) {
    return (this.historyByService.get(service) || []).length;
  }

  /**
   * Evaluate current telemetry vector against historical observations via Python sklearn IsolationForest.
   */
  evaluate(service, telemetry = {}, options = {}) {
    const enabled = options.forceEvaluate ? true : this.isEnabled();
    const trainingSamples = this.historyByService.get(service) || [];
    const currentSample = this.toVector(telemetry);

    if (!enabled) {
      return Promise.resolve({
        enabled: false,
        status: 'DISABLED',
        trainingSamplesCount: trainingSamples.length,
        minSamplesRequired: this.minSamples,
        message: 'Optional ML detector is disabled (set ML_DETECTOR_ENABLED=true to enable).'
      });
    }

    if (trainingSamples.length < this.minSamples) {
      return Promise.resolve({
        enabled: true,
        status: 'INSUFFICIENT_DATA',
        isAnomaly: false,
        trainingSamplesCount: trainingSamples.length,
        minSamplesRequired: this.minSamples,
        message: `Collecting real baseline observations (${trainingSamples.length}/${this.minSamples}) before ML training.`
      });
    }

    return new Promise((resolve) => {
      const proc = spawn(this.pythonCmd, [SCRIPT_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { proc.kill(); } catch (e) {}
          resolve({ enabled: true, status: 'TIMEOUT', isAnomaly: false, error: 'Python ML process timed out' });
        }
      }, options.timeoutMs || 5000);

      proc.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
      proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

      proc.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve({ enabled: true, status: 'UNAVAILABLE', isAnomaly: false, error: err.message });
        }
      });

      proc.on('close', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          const parsed = JSON.parse(stdout.trim() || '{}');
          resolve({ enabled: true, ...parsed });
        } catch (err) {
          resolve({
            enabled: true,
            status: 'PARSE_ERROR',
            isAnomaly: false,
            error: stderr || err.message
          });
        }
      });

      proc.stdin.write(JSON.stringify({
        trainingSamples,
        currentSample,
        contamination: this.contamination,
        minSamples: this.minSamples
      }));
      proc.stdin.end();
    });
  }
}

const mlDetector = new IsolationForestDetector();

module.exports = {
  IsolationForestDetector,
  mlDetector
};
