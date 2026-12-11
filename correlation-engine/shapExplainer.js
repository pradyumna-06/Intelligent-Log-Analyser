/**
 * SHAP-Inspired Heuristic Feature Attribution Engine
 *
 * IMPORTANT METHODOLOGY NOTE (Phase 3.2 Transparency):
 * This module implements a deterministic additive feature-deviation attribution
 * heuristic inspired by Shapley additive decomposition: f(x) = phi_0 + sum(phi_i).
 * It does NOT execute exact KernelSHAP/TreeSHAP over a trained ML model.
 * All outputs explicitly label `attributionMethod: 'SHAP_INSPIRED_HEURISTIC'`
 * and derive values from observed anomaly & telemetry inputs when present.
 */

const BASELINE_EXPECTED_SCORE = 0.08;

const FEATURE_DEFINITIONS = {
  downstream_latency: {
    name: 'Downstream Service/Gateway Latency',
    unit: 'ms',
    nominal: 65,
    criticalThreshold: 800,
    weight: 0.35
  },
  error_status_5xx_ratio: {
    name: 'HTTP 4xx/5xx Error Ratio',
    unit: '%',
    nominal: 1.5,
    criticalThreshold: 15.0,
    weight: 0.40
  },
  connection_pool_wait_ms: {
    name: 'DB / Connection Pool Queue Wait',
    unit: 'ms',
    nominal: 12,
    criticalThreshold: 250,
    weight: 0.15
  },
  upstream_retry_cascade: {
    name: 'Upstream Caller Retry Multiplier',
    unit: 'x',
    nominal: 1.0,
    criticalThreshold: 3.5,
    weight: 0.20
  },
  request_load_surge: {
    name: 'Throughput Concurrency Rate',
    unit: 'req/s',
    nominal: 25,
    criticalThreshold: 120,
    weight: 0.12
  },
  payload_size_kb: {
    name: 'Request Payload Body Size',
    unit: 'KB',
    nominal: 4.2,
    criticalThreshold: 64,
    weight: 0.08
  }
};

/**
 * Compute SHAP-inspired heuristic feature attributions for an anomaly.
 * @param {Object} anomaly
 * @param {Object} [context]
 */
function computeShapRCA(anomaly = {}, context = {}) {
  const service = anomaly.service || 'unknown-service';
  const metric = (anomaly.metric || anomaly.metricType || 'error_rate').toLowerCase();
  const metricVal = parseFloat(anomaly.metricValue ?? anomaly.currentValue ?? 0) || 0;
  const baselineVal = parseFloat(anomaly.baseline ?? anomaly.rollingMean ?? 2.1) || 2.1;
  const allowFallbackEstimates = context.useSyntheticDefaults !== false;

  const observedFeatures = {};
  const featureSources = {};

  // Populate from real anomaly measurements first
  if (metric.includes('error')) {
    observedFeatures.error_status_5xx_ratio = metricVal;
    featureSources.error_status_5xx_ratio = 'observed_anomaly';
  } else if (metric.includes('latency')) {
    observedFeatures.downstream_latency = metricVal;
    featureSources.downstream_latency = 'observed_anomaly';
  } else if (metric.includes('rps') || metric.includes('throughput')) {
    observedFeatures.request_load_surge = metricVal;
    featureSources.request_load_surge = 'observed_anomaly';
  }

  // Merge explicitly observed features from live telemetry/logs
  if (context.observedFeatures && typeof context.observedFeatures === 'object') {
    for (const [k, v] of Object.entries(context.observedFeatures)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        observedFeatures[k] = v;
        featureSources[k] = 'observed_telemetry';
      }
    }
  }

  const attributions = [];
  let cumulativeScore = BASELINE_EXPECTED_SCORE;

  for (const [key, def] of Object.entries(FEATURE_DEFINITIONS)) {
    const hasObserved = observedFeatures[key] !== undefined;
    let val = observedFeatures[key];
    let source = featureSources[key] || 'unavailable';

    if (!hasObserved) {
      if (allowFallbackEstimates && key === 'error_status_5xx_ratio' && metricVal > 0) {
        val = metricVal;
        source = 'inferred_from_metric';
      } else {
        // Leave at nominal baseline (contributes 0 positive deviation) instead of inventing numbers
        val = def.nominal;
        source = 'nominal_default_unavailable';
      }
    }

    const effectiveNominal = (key === 'error_status_5xx_ratio' && metric.includes('error') && baselineVal > 0)
      ? baselineVal
      : def.nominal;

    const deviationRatio = (val - effectiveNominal) / Math.max(def.criticalThreshold - effectiveNominal, 1);

    let phi = 0;
    if (deviationRatio > 0) {
      phi = parseFloat((Math.min(deviationRatio, 1.5) * def.weight).toFixed(4));
    } else if (hasObserved) {
      phi = parseFloat((Math.max(deviationRatio, -0.5) * 0.03).toFixed(4));
    }

    cumulativeScore += phi;

    attributions.push({
      featureKey: key,
      featureName: def.name,
      observedValue: hasObserved || source === 'inferred_from_metric' ? `${val} ${def.unit}` : `Unavailable (nominal ${def.nominal} ${def.unit})`,
      rawObserved: hasObserved ? val : null,
      dataSource: source,
      baselineValue: `${effectiveNominal} ${def.unit}`,
      shapleyValue: phi,
      unit: def.unit,
      isPositive: phi > 0,
      impact: phi >= 0.20 ? 'CRITICAL_DRIVER' : (phi >= 0.08 ? 'MODERATE_DRIVER' : 'NEGLIGIBLE')
    });
  }

  attributions.sort((a, b) => b.shapleyValue - a.shapleyValue);

  const totalPositiveShap = attributions
    .filter(a => a.shapleyValue > 0)
    .reduce((sum, a) => sum + a.shapleyValue, 0);

  attributions.forEach(a => {
    a.percentageContribution = totalPositiveShap > 0 && a.shapleyValue > 0
      ? Math.round((a.shapleyValue / totalPositiveShap) * 100)
      : 0;
  });

  const finalAnomalyScore = Math.min(parseFloat(cumulativeScore.toFixed(3)), 0.99);
  const dominantDriver = attributions[0] || null;
  const secondaryDriver = attributions[1] || null;

  const solutionPlaybook = generatePrescriptiveSolution(service, dominantDriver, secondaryDriver);

  return {
    attributionMethod: 'SHAP_INSPIRED_HEURISTIC',
    isExactShapley: false,
    disclaimer: 'SHAP-inspired heuristic feature-deviation attribution (not KernelSHAP/TreeSHAP from a trained ML predictor).',
    baselineScore: BASELINE_EXPECTED_SCORE,
    finalAnomalyScore,
    totalShapAttribution: parseFloat((finalAnomalyScore - BASELINE_EXPECTED_SCORE).toFixed(3)),
    dominantRootCause: dominantDriver,
    secondaryRootCause: secondaryDriver,
    attributions,
    waterfall: buildWaterfallSteps(BASELINE_EXPECTED_SCORE, attributions),
    solution: solutionPlaybook
  };
}

function buildWaterfallSteps(baseline, attributions) {
  let current = baseline;
  const steps = [{
    name: 'Base Expected E[f(x)]',
    value: parseFloat(baseline.toFixed(3)),
    stepValue: parseFloat(baseline.toFixed(3)),
    type: 'base'
  }];

  attributions.forEach(attr => {
    current = Math.max(0, current + attr.shapleyValue);
    steps.push({
      name: attr.featureName,
      key: attr.featureKey,
      shapleyValue: attr.shapleyValue,
      value: parseFloat(current.toFixed(3)),
      stepValue: attr.shapleyValue,
      percentage: attr.percentageContribution,
      type: attr.shapleyValue >= 0 ? 'increase' : 'decrease'
    });
  });

  steps.push({
    name: 'Final Heuristic Score f(x)',
    value: parseFloat(current.toFixed(3)),
    stepValue: parseFloat(current.toFixed(3)),
    type: 'total'
  });

  return steps;
}

function generatePrescriptiveSolution(service, topDriver, secondaryDriver) {
  const driverKey = topDriver ? topDriver.featureKey : 'error_status_5xx_ratio';

  if (service === 'payment-service' || driverKey === 'downstream_latency') {
    return {
      title: 'Payment Gateway Circuit Breaker & Timeout Mitigation',
      severity: 'CRITICAL',
      confidence: 0.90,
      rootCauseSummary: `Heuristic attribution identifies ${topDriver?.featureName || 'Downstream Latency'} (${topDriver?.observedValue || 'elevated'}) contributing ${topDriver?.percentageContribution || 50}% of the deviation score.`,
      recommendedActions: [
        {
          id: 'action-1',
          title: 'Enable Fail-Fast Circuit Breaker Threshold',
          description: 'Fail fast on slow downstream payment gateway calls (>800ms) so upstream order threads do not exhaust.',
          automated: true,
          actionKey: 'ENABLE_CIRCUIT_BREAKER_PAYMENT'
        },
        {
          id: 'action-2',
          title: 'Failover to Secondary Payment Processor',
          description: 'Route active payment authorization traffic to backup processor pool during primary outage.',
          automated: true,
          actionKey: 'SWITCH_SECONDARY_PAYMENT_GATEWAY'
        },
        {
          id: 'action-3',
          title: 'Review Downstream Timeout & Jittered Retries',
          description: 'Ensure order-service uses bounded timeouts with jittered backoff before retrying.',
          automated: false
        }
      ],
      estimatedRecoveryTime: '< 5 seconds (simulation reset)',
      riskLevel: 'LOW'
    };
  }

  if (service === 'inventory-service' || driverKey === 'connection_pool_wait_ms') {
    return {
      title: 'Inventory Stock Contention & Buffer Remediation',
      severity: 'HIGH',
      confidence: 0.85,
      rootCauseSummary: `Heuristic attribution identifies ${topDriver?.featureName || 'Error Ratio'} (${topDriver?.observedValue || 'elevated'}) as the top contributor (${topDriver?.percentageContribution || 50}%).`,
      recommendedActions: [
        {
          id: 'action-1',
          title: 'Enable Atomic Stock Buffer & Clear Simulation Fault',
          description: 'Verify SKU stock balances and clear injected out-of-stock fault conditions.',
          automated: true,
          actionKey: 'ENABLE_INVENTORY_BUFFER_RESERVE'
        },
        {
          id: 'action-2',
          title: 'Inspect DB Lock Contention',
          description: 'Verify row lock wait times and active database pool connections on inventory-service.',
          automated: false
        }
      ],
      estimatedRecoveryTime: '5 - 15 seconds',
      riskLevel: 'LOW'
    };
  }

  if (service === 'shipping-service') {
    return {
      title: 'Shipping Carrier Dispatch Failover',
      severity: 'HIGH',
      confidence: 0.85,
      rootCauseSummary: `Heuristic attribution highlights ${topDriver?.featureName || 'HTTP Error Ratio'} (${topDriver?.percentageContribution || 50}% share) on shipping-service.`,
      recommendedActions: [
        {
          id: 'action-1',
          title: 'Switch to Secondary Carrier Adapter',
          description: 'Route shipment dispatch to backup carrier integration and clear fault toggle.',
          automated: true,
          actionKey: 'ACTIVATE_MULTI_CARRIER_FAILOVER'
        }
      ],
      estimatedRecoveryTime: '5 - 10 seconds',
      riskLevel: 'LOW'
    };
  }

  return {
    title: 'Traffic Inspection & Fault Normalization',
    severity: 'MEDIUM',
    confidence: 0.80,
    rootCauseSummary: `Heuristic attribution points to ${topDriver?.featureName || 'telemetry deviation'} (+${topDriver?.percentageContribution || 0}% relative share) on ${service}.`,
    recommendedActions: [
      {
        id: 'action-1',
        title: 'Reset Simulation Fault States & Re-check Baselines',
        description: 'Clear simulated fault flags and verify live logs stabilize.',
        automated: true,
        actionKey: 'RESET_SERVICE_FAULTS'
      }
    ],
    estimatedRecoveryTime: 'Immediate',
    riskLevel: 'LOW'
  };
}

module.exports = {
  computeShapRCA,
  FEATURE_DEFINITIONS,
  BASELINE_EXPECTED_SCORE
};
