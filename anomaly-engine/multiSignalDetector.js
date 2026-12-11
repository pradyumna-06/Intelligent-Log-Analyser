/**
 * Multi-Signal Anomaly Detection Engine
 *
 * Synthesizes 5 complementary telemetry signals:
 * 1. Adaptive Z-Score deviation
 * 2. Error-rate surge (%)
 * 3. Average / P95 Latency degradation (ms)
 * 4. Request throughput (RPS) drop or overload
 * 5. Microservice health status
 *
 * Handles missing/null/NaN inputs safely by re-normalizing weights across
 * available signals so absent metrics never silently distort the composite score.
 */

const config = require('@shared/config');

class MultiSignalDetector {
  constructor(options = {}) {
    this.customWeights = options.weights || null;
    this.customThresholds = options.thresholds || null;
  }

  get weights() {
    return this.customWeights || {
      zScore: config.multiSignal?.weights?.zScore ?? 0.35,
      errorRate: config.multiSignal?.weights?.errorRate ?? 0.25,
      latency: config.multiSignal?.weights?.latency ?? 0.20,
      rps: config.multiSignal?.weights?.rps ?? 0.10,
      health: config.multiSignal?.weights?.health ?? 0.10
    };
  }

  get thresholds() {
    return this.customThresholds || {
      critical: config.multiSignal?.thresholds?.critical ?? 85.0,
      high: config.multiSignal?.thresholds?.high ?? 70.0,
      medium: config.multiSignal?.thresholds?.medium ?? 50.0,
      low: config.multiSignal?.thresholds?.low ?? 30.0
    };
  }

  isFiniteMetric(val) {
    return val !== null && val !== undefined && typeof val !== 'boolean' && Number.isFinite(Number(val));
  }

  normalizeZScore(absZ) {
    if (!this.isFiniteMetric(absZ) || Number(absZ) <= 0) return 0;
    const z = Number(absZ);
    if (z < 1.0) return (z / 1.0) * 15;
    if (z < 2.0) return 15 + ((z - 1.0) / 1.0) * 15;
    if (z < 3.0) return 30 + ((z - 2.0) / 1.0) * 20;
    if (z < 4.5) return 50 + ((z - 3.0) / 1.5) * 25;
    if (z < 7.0) return 75 + ((z - 4.5) / 2.5) * 15;
    return Math.min(90 + ((z - 7.0) / 5.0) * 10, 100);
  }

  normalizeErrorRate(errorRate, baselineError = 2.0) {
    if (!this.isFiniteMetric(errorRate) || Number(errorRate) <= 0) return 0;
    const err = Math.min(Math.max(Number(errorRate), 0), 100);
    const effectiveBase = Math.max(this.isFiniteMetric(baselineError) ? Number(baselineError) : 2.0, 0.5);

    if (err <= effectiveBase) {
      return (err / effectiveBase) * 15;
    }

    const excess = err - effectiveBase;
    if (excess < 3.0) {
      return 15 + (excess / 3.0) * 25;
    }
    if (excess < 10.0) {
      return 40 + ((excess - 3.0) / 7.0) * 35;
    }
    return Math.min(75 + ((excess - 10.0) / 20.0) * 25, 100);
  }

  normalizeLatency(observedLatency, baselineLatency = 50, p95Latency = null) {
    const hasLat = this.isFiniteMetric(observedLatency) && Number(observedLatency) > 0;
    const hasP95 = this.isFiniteMetric(p95Latency) && Number(p95Latency) > 0;
    if (!hasLat && !hasP95) return 0;

    const obs = hasLat ? Number(observedLatency) : 0;
    const p95 = hasP95 ? Number(p95Latency) : 0;
    const base = Math.max(this.isFiniteMetric(baselineLatency) ? Number(baselineLatency) : 50, 10);
    const effectiveObserved = Math.max(obs, p95);

    const ratio = effectiveObserved / base;
    if (ratio <= 1.1) return Math.min(ratio * 10, 15);
    if (ratio <= 2.0) return 15 + ((ratio - 1.1) / 0.9) * 25;
    if (ratio <= 4.0) return 40 + ((ratio - 2.0) / 2.0) * 35;
    return Math.min(75 + ((ratio - 4.0) / 4.0) * 25, 100);
  }

  normalizeRps(observedRps, baselineRps = 30) {
    if (!this.isFiniteMetric(observedRps) || !this.isFiniteMetric(baselineRps) || Number(baselineRps) <= 0) {
      return 0;
    }
    const obs = Math.max(Number(observedRps), 0);
    const base = Number(baselineRps);

    if (obs < base) {
      const dropRatio = (base - obs) / base;
      if (dropRatio < 0.3) return dropRatio * 30;
      if (dropRatio < 0.7) return 15 + ((dropRatio - 0.3) / 0.4) * 45;
      return 60 + ((dropRatio - 0.7) / 0.3) * 40;
    }

    const surgeRatio = (obs - base) / base;
    if (surgeRatio < 0.5) return (surgeRatio / 0.5) * 25;
    if (surgeRatio < 1.5) return 25 + ((surgeRatio - 0.5) / 1.0) * 35;
    return Math.min(60 + ((surgeRatio - 1.5) / 2.0) * 40, 100);
  }

  normalizeHealth(status) {
    switch ((status || '').toUpperCase()) {
      case 'CRITICAL': return 95;
      case 'DEGRADED': return 55;
      default: return 0;
    }
  }

  /**
   * Evaluate multi-signal composite score with safe handling of missing metrics.
   */
  detect(telemetry = {}) {
    const {
      service = 'unknown-service',
      currentErrorRate = null,
      baselineErrorRate = 2.1,
      currentLatency = null,
      p95Latency = null,
      baselineLatency = 50,
      zScore = null,
      currentRps = null,
      baselineRps = 30,
      healthStatus = null
    } = telemetry;

    const weights = this.weights;
    const thresholds = this.thresholds;

    const hasZScore = this.isFiniteMetric(zScore);
    const hasErrorRate = this.isFiniteMetric(currentErrorRate);
    const hasLatency = (this.isFiniteMetric(currentLatency) && Number(currentLatency) > 0) ||
                       (this.isFiniteMetric(p95Latency) && Number(p95Latency) > 0);
    const hasRps = this.isFiniteMetric(currentRps);
    const hasHealth = Boolean(healthStatus && ['HEALTHY', 'DEGRADED', 'CRITICAL'].includes(String(healthStatus).toUpperCase()));

    const absZ = hasZScore ? Math.abs(Number(zScore)) : 0;
    const errVal = hasErrorRate ? Number(currentErrorRate) : 0;
    const baseErr = this.isFiniteMetric(baselineErrorRate) ? Number(baselineErrorRate) : 2.1;
    const latVal = this.isFiniteMetric(currentLatency) ? Number(currentLatency) : 0;
    const p95Val = this.isFiniteMetric(p95Latency) ? Number(p95Latency) : null;
    const baseLat = this.isFiniteMetric(baselineLatency) ? Number(baselineLatency) : 50;
    const rpsVal = hasRps ? Number(currentRps) : 0;
    const baseRps = this.isFiniteMetric(baselineRps) ? Number(baselineRps) : 30;

    const rawSignals = [
      {
        name: 'Statistical Z-Score Deviation',
        key: 'zScore',
        available: hasZScore,
        observed: hasZScore ? `${absZ.toFixed(2)}` : 'Unavailable',
        expected: '0.00',
        unit: 'σ',
        subScore: hasZScore ? parseFloat(this.normalizeZScore(absZ).toFixed(1)) : 0,
        weight: weights.zScore
      },
      {
        name: 'HTTP Error Rate Surge',
        key: 'errorRate',
        available: hasErrorRate,
        observed: hasErrorRate ? `${errVal.toFixed(1)}%` : 'Unavailable',
        expected: `${baseErr.toFixed(1)}%`,
        unit: '%',
        subScore: hasErrorRate ? parseFloat(this.normalizeErrorRate(errVal, baseErr).toFixed(1)) : 0,
        weight: weights.errorRate
      },
      {
        name: 'Latency Degradation & SLA Breach',
        key: 'latency',
        available: hasLatency,
        observed: hasLatency ? `${p95Val ? Math.round(p95Val) : Math.round(latVal)}ms` : 'Unavailable',
        expected: `${Math.round(baseLat)}ms`,
        unit: 'ms',
        subScore: hasLatency ? parseFloat(this.normalizeLatency(latVal, baseLat, p95Val).toFixed(1)) : 0,
        weight: weights.latency
      },
      {
        name: 'Request Throughput Velocity (RPS)',
        key: 'rps',
        available: hasRps,
        observed: hasRps ? `${rpsVal.toFixed(1)} req/s` : 'Unavailable',
        expected: `${baseRps.toFixed(1)} req/s`,
        unit: 'req/s',
        subScore: hasRps ? parseFloat(this.normalizeRps(rpsVal, baseRps).toFixed(1)) : 0,
        weight: weights.rps
      },
      {
        name: 'Service Health & Dependency State',
        key: 'health',
        available: hasHealth,
        observed: hasHealth ? String(healthStatus).toUpperCase() : 'UNKNOWN',
        expected: 'HEALTHY',
        unit: '',
        subScore: hasHealth ? this.normalizeHealth(healthStatus) : 0,
        weight: weights.health
      }
    ];

    const availableSignals = rawSignals.filter(s => s.available);
    const missingSignals = rawSignals.filter(s => !s.available).map(s => s.key);
    const activeWeightSum = availableSignals.reduce((sum, s) => sum + s.weight, 0);

    let weightedSum = 0;
    availableSignals.forEach(s => {
      weightedSum += s.subScore * s.weight;
    });

    let compositeScore = activeWeightSum > 0 ? weightedSum / activeWeightSum : 0;

    // Multi-signal synergy boost only when >= 3 independent available signals are simultaneously elevated
    const elevatedSignalCount = availableSignals.filter(s => s.subScore >= 40).length;
    if (elevatedSignalCount >= 3) {
      compositeScore = Math.min(compositeScore * 1.15, 100);
    }

    compositeScore = parseFloat(Math.min(Math.max(compositeScore, 0), 100).toFixed(1));

    let severity = 'NORMAL';
    if (compositeScore >= thresholds.critical) severity = 'CRITICAL';
    else if (compositeScore >= thresholds.high) severity = 'HIGH';
    else if (compositeScore >= thresholds.medium) severity = 'MEDIUM';
    else if (compositeScore >= thresholds.low) severity = 'LOW';

    const isAnomaly = compositeScore >= thresholds.medium && availableSignals.length > 0;
    const evidenceCoverageRatio = parseFloat((availableSignals.length / rawSignals.length).toFixed(2));

    const contributingSignals = rawSignals
      .map(s => ({
        ...s,
        normalizedWeight: activeWeightSum > 0 && s.available ? parseFloat((s.weight / activeWeightSum).toFixed(3)) : 0,
        effectiveContribution: activeWeightSum > 0 && s.available
          ? parseFloat((s.subScore * (s.weight / activeWeightSum)).toFixed(1))
          : 0
      }))
      .sort((a, b) => b.effectiveContribution - a.effectiveContribution);

    const primaryTriggers = contributingSignals.filter(s => s.available && s.subScore >= 35);

    let summaryRationale = `Nominal operation on ${service}. Composite score ${compositeScore}/100 is below threshold (${thresholds.medium}).`;
    if (availableSignals.length === 0) {
      summaryRationale = `No valid telemetry signals available for ${service}.`;
    } else if (isAnomaly) {
      const top2 = contributingSignals
        .filter(s => s.available)
        .slice(0, 2)
        .map(s => `${s.name} (${s.observed} vs expected ${s.expected})`);
      summaryRationale = `Multi-signal incident on ${service} (Score: ${compositeScore}/100 [${severity}], signal coverage ${availableSignals.length}/5). Primary drivers: ${top2.join(', ')}.`;
    }

    return {
      service,
      compositeScore,
      severity,
      isAnomaly,
      detectionMethod: 'MULTI_SIGNAL_COMPOSITE',
      detectedAt: new Date().toISOString(),
      summaryRationale,
      signals: contributingSignals,
      primaryTriggers,
      elevatedSignalCount,
      availableSignalCount: availableSignals.length,
      missingSignals,
      evidenceCoverageRatio,
      thresholdsApplied: thresholds
    };
  }
}

const multiSignalDetector = new MultiSignalDetector();

module.exports = {
  MultiSignalDetector,
  multiSignalDetector
};
