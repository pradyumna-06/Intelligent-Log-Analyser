/**
 * Statistical Z-Score Anomaly Detection Library
 * Formula: Z = (x - mean) / standardDeviation
 */

function calculateMean(numbers) {
  if (!numbers || numbers.length === 0) return 0;
  const sum = numbers.reduce((acc, val) => acc + val, 0);
  return sum / numbers.length;
}

function calculateStandardDeviation(numbers, mean) {
  if (!numbers || numbers.length <= 1) return 0.0001; // Avoid division by zero
  const calculatedMean = mean !== undefined ? mean : calculateMean(numbers);
  const variance = numbers.reduce((acc, val) => acc + Math.pow(val - calculatedMean, 2), 0) / (numbers.length - 1);
  const stdDev = Math.sqrt(variance);
  return stdDev === 0 ? 0.0001 : stdDev;
}

function calculateZScore(currentValue, historicalSamples) {
  if (!historicalSamples || historicalSamples.length === 0) {
    return {
      zScore: 0,
      mean: currentValue,
      stdDev: 0.0001,
      isAnomaly: false,
      severity: 'NORMAL'
    };
  }

  const mean = calculateMean(historicalSamples);
  const stdDev = calculateStandardDeviation(historicalSamples, mean);
  const zScore = (currentValue - mean) / stdDev;
  const absZ = Math.abs(zScore);

  return {
    zScore: parseFloat(zScore.toFixed(2)),
    absZ: parseFloat(absZ.toFixed(2)),
    mean: parseFloat(mean.toFixed(2)),
    stdDev: parseFloat(stdDev.toFixed(4)),
    isAnomaly: absZ >= 3.0,
    severity: getSeverity(absZ)
  };
}

function getSeverity(absZ) {
  if (absZ >= 7.0) return 'CRITICAL';
  if (absZ >= 4.5) return 'HIGH';
  if (absZ >= 3.0) return 'MEDIUM';
  if (absZ >= 2.0) return 'LOW';
  return 'NORMAL';
}

const { AdaptiveBaseline, ServiceBaselineManager, baselineManager } = require('./adaptiveBaseline');

module.exports = {
  calculateMean,
  calculateStandardDeviation,
  calculateZScore,
  getSeverity,
  AdaptiveBaseline,
  ServiceBaselineManager,
  baselineManager
};

