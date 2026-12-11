/**
 * Adaptive Baseline for Z-Score Anomaly Detection
 * 
 * Upgrades fixed/static Z-Score baselines into time-aware, self-adjusting
 * baselines using Exponentially Weighted Moving Statistics (EWMA & EWMVar)
 * and sliding historical windows.
 * 
 * Features:
 * - Exponential moving statistics with configurable decay/adaptation rate.
 * - Anti-contamination policy: severe anomalies (|Z| >= threshold) are excluded
 *   from baseline updates and freeze adaptation until K consecutive normal samples.
 * - Distinct, isolated baselines per service and per signal.
 * - Cold-start & readiness indicators (sample count, confidence ratio).
 * - Safe numeric handling: zero std dev clamp, NaN/Infinity protection.
 */

const config = require('@shared/config');

class AdaptiveBaseline {
  /**
   * @param {Object} options
   * @param {string} options.service Name of the microservice
   * @param {string} options.metric Metric name (e.g. error_rate, latency_avg, rps)
   * @param {number} [options.windowSize=30] Maximum historical samples kept
   * @param {number} [options.minSamples=5] Minimum samples required for READY state
   * @param {number} [options.adaptationRate=0.15] Alpha weight for EWMA update (0 < alpha <= 1)
   * @param {number} [options.freezeThreshold=3.0] |Z| threshold above which baseline update is frozen
   * @param {number} [options.recoverySamples=3] Consecutive normal samples needed to unfreeze
   * @param {number} [options.initialMean=null] Optional seed mean for warm start
   * @param {number} [options.initialStdDev=null] Optional seed std dev for warm start
   * @param {string} [options.unit=''] Display unit (%, ms, req/s)
   */
  constructor(options = {}) {
    this.service = options.service || 'unknown-service';
    this.metric = options.metric || 'unknown-metric';
    this.unit = options.unit || '';

    this.windowSize = options.windowSize || config.baseline?.windowSize || 30;
    this.minSamples = options.minSamples || config.baseline?.minSamples || 5;
    this.adaptationRate = options.adaptationRate || config.baseline?.adaptationRate || 0.15;
    this.freezeThreshold = options.freezeThreshold || config.baseline?.freezeThreshold || 3.0;
    this.recoverySamples = options.recoverySamples || config.baseline?.recoverySamples || 3;

    // Minimum standard deviation to avoid division by zero
    this.minStdDev = 0.0001;

    // Core statistical parameters
    this.mean = options.initialMean !== undefined && options.initialMean !== null ? options.initialMean : 0.0;
    this.variance = options.initialStdDev ? Math.pow(options.initialStdDev, 2) : Math.pow(this.minStdDev, 2);
    this.stdDev = Math.sqrt(this.variance);

    this.sampleCount = 0;
    this.history = [];
    this.lastObservedValue = null;
    this.lastZScore = 0.0;
    this.lastSeverity = 'NORMAL';
    this.lastUpdatedAt = null;

    // Freezing & Anomaly Exclusion State
    this.isFrozen = false;
    this.freezeReason = null;
    this.recoveryCount = 0;
    this.status = 'INITIALIZING'; // 'INITIALIZING' | 'READY' | 'FROZEN' | 'RECOVERING'
  }

  /**
   * Observe a new telemetry metric value and compute its adaptive Z-Score.
   * If the observation is a confirmed anomaly (|Z| >= freezeThreshold) and
   * the baseline is READY, baseline adaptation is frozen to prevent contamination.
   *
   * @param {number} value Observed numerical value
   * @returns {Object} Detection and baseline result
   */
  observe(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return {
        service: this.service,
        metric: this.metric,
        observedValue: value,
        expectedBaseline: this.mean,
        standardDeviation: this.stdDev,
        zScore: 0.0,
        severity: 'NORMAL',
        isAnomaly: false,
        status: this.status,
        readiness: this.getReadiness(),
        isFrozen: this.isFrozen,
        sampleCount: this.sampleCount,
        error: 'Invalid numerical value'
      };
    }

    const now = new Date().toISOString();
    this.lastObservedValue = num;
    this.lastUpdatedAt = now;

    // Handle cold-start first sample
    if (this.sampleCount === 0 && this.mean === 0 && this.variance === Math.pow(this.minStdDev, 2)) {
      this.mean = num;
      this.variance = Math.max(Math.pow(num * 0.1, 2), Math.pow(this.minStdDev, 2));
      this.stdDev = Math.sqrt(this.variance);
      this.history.push(num);
      this.sampleCount = 1;
      this.status = this.sampleCount >= this.minSamples ? 'READY' : 'INITIALIZING';

      return {
        service: this.service,
        metric: this.metric,
        observedValue: num,
        expectedBaseline: parseFloat(this.mean.toFixed(2)),
        standardDeviation: parseFloat(this.stdDev.toFixed(4)),
        zScore: 0.0,
        severity: 'NORMAL',
        isAnomaly: false,
        status: this.status,
        readiness: this.getReadiness(),
        isFrozen: this.isFrozen,
        sampleCount: this.sampleCount,
        lastUpdatedAt: now,
        unit: this.unit
      };
    }

    // 1. Calculate Z-Score using current baseline statistics
    const currentStdDev = Math.max(this.stdDev, this.minStdDev);
    const zScore = (num - this.mean) / currentStdDev;
    const absZ = Math.abs(zScore);
    const severity = this.classifySeverity(absZ);
    const isAnomaly = absZ >= this.freezeThreshold && this.status !== 'INITIALIZING';

    this.lastZScore = parseFloat(zScore.toFixed(2));
    this.lastSeverity = severity;

    // 2. Safe Baseline Update & Anti-Contamination Logic
    if (this.isFrozen) {
      // Baseline is currently frozen due to an ongoing anomaly
      if (absZ < 2.0) {
        // Value returned to normal range
        this.recoveryCount++;
        this.status = 'RECOVERING';

        if (this.recoveryCount >= this.recoverySamples) {
          // System stabilized: unfreeze and adapt with this normal sample
          this.isFrozen = false;
          this.freezeReason = null;
          this.recoveryCount = 0;
          this.status = 'READY';
          this.updateStatistics(num);
        }
      } else {
        // Still abnormal: reset recovery counter and stay frozen
        this.recoveryCount = 0;
        this.status = 'FROZEN';
      }
    } else {
      // Baseline is not frozen
      if (isAnomaly) {
        // Severe deviation detected: FREEZE to prevent baseline contamination!
        this.isFrozen = true;
        this.freezeReason = `ANOMALY_EXCLUSION: |Z|=${absZ.toFixed(2)} >= ${this.freezeThreshold} threshold`;
        this.status = 'FROZEN';
        this.recoveryCount = 0;
        // DO NOT incorporate this anomaly value into mean and variance!
      } else {
        // Nominal or mild fluctuation: safely incorporate into baseline
        this.updateStatistics(num);
        if (this.sampleCount >= this.minSamples && this.status === 'INITIALIZING') {
          this.status = 'READY';
        }
      }
    }

    return {
      service: this.service,
      metric: this.metric,
      observedValue: parseFloat(num.toFixed(2)),
      expectedBaseline: parseFloat(this.mean.toFixed(2)),
      standardDeviation: parseFloat(this.stdDev.toFixed(4)),
      zScore: this.lastZScore,
      severity,
      isAnomaly,
      status: this.status,
      readiness: this.getReadiness(),
      isFrozen: this.isFrozen,
      freezeReason: this.freezeReason,
      sampleCount: this.sampleCount,
      lastUpdatedAt: now,
      unit: this.unit
    };
  }

  /**
   * Internal statistical update using EWMA & Welford-like variance adjustment
   * @param {number} num 
   */
  updateStatistics(num) {
    this.history.push(num);
    if (this.history.length > this.windowSize) {
      this.history.shift();
    }
    this.sampleCount++;

    if (this.sampleCount <= this.minSamples) {
      // In early samples, use direct sample mean & variance for rapid calibration
      const sum = this.history.reduce((a, b) => a + b, 0);
      this.mean = sum / this.history.length;
      if (this.history.length > 1) {
        const sumSquareDiff = this.history.reduce((acc, v) => acc + Math.pow(v - this.mean, 2), 0);
        this.variance = sumSquareDiff / (this.history.length - 1);
      } else {
        this.variance = Math.max(Math.pow(this.mean * 0.1, 2), Math.pow(this.minStdDev, 2));
      }
    } else {
      // Exponentially Weighted Moving Statistics (EWMA & EWMVar)
      const alpha = this.adaptationRate;
      const delta = num - this.mean;
      this.mean = this.mean + alpha * delta;
      // Update variance with the new mean
      this.variance = (1 - alpha) * this.variance + alpha * delta * (num - this.mean);
    }

    // Ensure non-negative variance and minimum std dev threshold
    this.variance = Math.max(this.variance, Math.pow(this.minStdDev, 2));
    this.stdDev = Math.sqrt(this.variance);
  }

  /**
   * Calculate readiness score [0.0 - 1.0] based on sample maturity and variance stability
   */
  getReadiness() {
    if (this.sampleCount >= this.minSamples) return 1.0;
    return parseFloat((this.sampleCount / Math.max(this.minSamples, 1)).toFixed(2));
  }

  /**
   * Severity classification according to project standard
   * @param {number} absZ 
   */
  classifySeverity(absZ) {
    if (absZ >= 7.0) return 'CRITICAL';
    if (absZ >= 4.5) return 'HIGH';
    if (absZ >= 3.0) return 'MEDIUM';
    if (absZ >= 2.0) return 'LOW';
    return 'NORMAL';
  }

  /**
   * Return a serializable snapshot of the baseline state
   */
  toJSON() {
    return {
      service: this.service,
      metric: this.metric,
      unit: this.unit,
      mean: parseFloat(this.mean.toFixed(2)),
      stdDev: parseFloat(this.stdDev.toFixed(4)),
      variance: parseFloat(this.variance.toFixed(4)),
      sampleCount: this.sampleCount,
      readiness: this.getReadiness(),
      status: this.status,
      isFrozen: this.isFrozen,
      freezeReason: this.freezeReason,
      recoveryCount: this.recoveryCount,
      lastObservedValue: this.lastObservedValue,
      lastZScore: this.lastZScore,
      lastSeverity: this.lastSeverity,
      lastUpdatedAt: this.lastUpdatedAt,
      historyLength: this.history.length,
      recentHistory: this.history.slice(-10)
    };
  }

  /**
   * Explicitly freeze baseline adaptation (e.g. during an ongoing incident or manual lock)
   * @param {string} [reason]
   */
  freeze(reason = 'MANUAL_FREEZE') {
    this.isFrozen = true;
    this.freezeReason = reason;
    this.status = 'FROZEN';
    this.recoveryCount = 0;
  }

  /**
   * Explicitly unfreeze baseline adaptation to resume learning
   */
  unfreeze() {
    this.isFrozen = false;
    this.freezeReason = null;
    this.recoveryCount = 0;
    this.status = this.sampleCount >= this.minSamples ? 'READY' : 'INITIALIZING';
  }

  /**
   * Restore baseline state from JSON/Redis snapshot
   * @param {Object} data 
   */
  fromJSON(data) {
    if (!data) return;
    if (data.mean !== undefined) this.mean = Number(data.mean);
    if (data.variance !== undefined) this.variance = Number(data.variance);
    if (data.stdDev !== undefined) this.stdDev = Number(data.stdDev);
    if (data.sampleCount !== undefined) this.sampleCount = Number(data.sampleCount);
    if (data.status) this.status = data.status;
    if (data.isFrozen !== undefined) this.isFrozen = Boolean(data.isFrozen);
    if (data.freezeReason !== undefined) this.freezeReason = data.freezeReason;
    if (data.recoveryCount !== undefined) this.recoveryCount = Number(data.recoveryCount);
    if (data.lastObservedValue !== undefined) this.lastObservedValue = Number(data.lastObservedValue);
    if (data.lastZScore !== undefined) this.lastZScore = Number(data.lastZScore);
    if (data.lastSeverity) this.lastSeverity = data.lastSeverity;
    if (data.lastUpdatedAt) this.lastUpdatedAt = data.lastUpdatedAt;
    if (Array.isArray(data.recentHistory)) this.history = [...data.recentHistory];
  }
}

/**
 * ServiceBaselineManager
 * Manages separate, isolated adaptive baselines across all microservices and signals.
 */
class ServiceBaselineManager {
  constructor() {
    // Map: `${service}:${metric}` -> AdaptiveBaseline
    this.baselines = new Map();
    this.seedNominalBaselines();
  }

  getKey(service, metric) {
    return `${service}:${metric}`;
  }

  /**
   * Get or create an adaptive baseline for a given service and metric
   * @param {string} service 
   * @param {string} metric 
   * @param {Object} [options] 
   * @returns {AdaptiveBaseline}
   */
  getOrCreateBaseline(service, metric, options = {}) {
    const key = this.getKey(service, metric);
    if (!this.baselines.has(key)) {
      this.baselines.set(key, new AdaptiveBaseline({
        service,
        metric,
        ...options
      }));
    }
    return this.baselines.get(key);
  }

  /**
   * Observe a telemetry metric and update its adaptive baseline
   * @param {string} service 
   * @param {string} metric 
   * @param {number} value 
   * @param {Object} [options] 
   */
  observe(service, metric, value, options = {}) {
    const baseline = this.getOrCreateBaseline(service, metric, options);
    return baseline.observe(value);
  }

  /**
   * Retrieve all baselines, optionally filtered by service
   * @param {string} [serviceFilter] 
   */
  getAllBaselines(serviceFilter = null) {
    const results = [];
    for (const [key, baseline] of this.baselines.entries()) {
      if (!serviceFilter || baseline.service === serviceFilter) {
        results.push(baseline.toJSON());
      }
    }
    return results;
  }

  /**
   * Retrieve baseline for a specific service and metric
   * @param {string} service 
   * @param {string} metric 
   */
  getBaseline(service, metric) {
    const key = this.getKey(service, metric);
    return this.baselines.get(key)?.toJSON() || null;
  }

  /**
   * Seed realistic healthy nominal baselines for default microservices
   */
  seedNominalBaselines() {
    const defaultServices = [
      'login-service',
      'order-service',
      'payment-service',
      'inventory-service',
      'shipping-service'
    ];

    const metricProfiles = {
      error_rate: { initialMean: 2.1, initialStdDev: 0.35, unit: '%' },
      latency_avg: { initialMean: 48, initialStdDev: 6.5, unit: 'ms' },
      latency_p95: { initialMean: 68, initialStdDev: 9.0, unit: 'ms' },
      latency_p99: { initialMean: 95, initialStdDev: 14.0, unit: 'ms' },
      rps: { initialMean: 32, initialStdDev: 4.8, unit: 'req/s' },
      exception_count: { initialMean: 0.2, initialStdDev: 0.1, unit: 'err/min' }
    };

    for (const service of defaultServices) {
      for (const [metric, profile] of Object.entries(metricProfiles)) {
        const bl = this.getOrCreateBaseline(service, metric, {
          initialMean: profile.initialMean,
          initialStdDev: profile.initialStdDev,
          unit: profile.unit
        });
        
        // Seed initial history samples so baseline starts in READY state
        bl.history = [
          profile.initialMean * 0.95,
          profile.initialMean * 1.02,
          profile.initialMean * 0.98,
          profile.initialMean * 1.04,
          profile.initialMean * 1.01,
          profile.initialMean * 0.97
        ];
        bl.sampleCount = bl.history.length;
        bl.status = 'READY';
        bl.lastUpdatedAt = new Date().toISOString();
      }
    }
  }

  /**
   * Persist active baselines to Redis
   * @param {Object} redisClient 
   */
  async syncToRedis(redisClient) {
    if (!redisClient) return;
    try {
      const pipeline = redisClient.pipeline();
      for (const [key, bl] of this.baselines.entries()) {
        const redisKey = `adaptive_baseline:${key}`;
        pipeline.set(redisKey, JSON.stringify(bl.toJSON()), 'EX', 86400 * 7);
      }
      await pipeline.exec();
    } catch (err) {
      // Non-blocking sync error
    }
  }

  /**
   * Restore baselines from Redis
   * @param {Object} redisClient 
   */
  async loadFromRedis(redisClient) {
    if (!redisClient) return;
    try {
      const keys = await redisClient.keys('adaptive_baseline:*');
      if (!keys || keys.length === 0) return;

      const pipeline = redisClient.pipeline();
      keys.forEach(k => pipeline.get(k));
      const results = await pipeline.exec();

      for (const [err, raw] of results) {
        if (!err && raw) {
          const data = JSON.parse(raw);
          const bl = this.getOrCreateBaseline(data.service, data.metric, { unit: data.unit });
          bl.fromJSON(data);
        }
      }
    } catch (err) {
      // Non-blocking load error
    }
  }
}

// Export singleton instance as well as classes
const globalBaselineManager = new ServiceBaselineManager();

module.exports = {
  AdaptiveBaseline,
  ServiceBaselineManager,
  baselineManager: globalBaselineManager
};
