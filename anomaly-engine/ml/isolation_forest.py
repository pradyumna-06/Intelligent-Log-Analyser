"""
Optional Isolation Forest Anomaly Detector for Intelligent Log Analyzer.

Reads JSON from stdin:
{
  "trainingSamples": [[rps, errorRate, avgLatency, p95Latency, zScore], ...],
  "currentSample": [rps, errorRate, avgLatency, p95Latency, zScore],
  "contamination": 0.08,
  "minSamples": 20
}

Outputs JSON to stdout. Never generates synthetic training data; if fewer than
minSamples real observations are provided, returns status="INSUFFICIENT_DATA".
"""

import json
import sys
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler


def evaluate():
    try:
        raw = sys.stdin.read()
        if not raw or not raw.strip():
            print(json.dumps({"available": False, "status": "EMPTY_INPUT"}))
            return

        payload = json.loads(raw)
        training = payload.get("trainingSamples", [])
        current = payload.get("currentSample")
        contamination = float(payload.get("contamination", 0.08))
        min_samples = int(payload.get("minSamples", 20))

        if not isinstance(training, list) or len(training) < min_samples:
            print(json.dumps({
                "available": True,
                "status": "INSUFFICIENT_DATA",
                "isAnomaly": False,
                "trainingSamplesCount": len(training) if isinstance(training, list) else 0,
                "minSamplesRequired": min_samples,
                "message": f"Waiting for real historical samples ({len(training)}/{min_samples})."
            }))
            return

        if not isinstance(current, list) or len(current) == 0:
            print(json.dumps({"available": True, "status": "INVALID_SAMPLE", "isAnomaly": False}))
            return

        X_train = np.array(training, dtype=float)
        X_curr = np.array([current], dtype=float)

        # Clean NaN/Inf safely
        X_train = np.nan_to_num(X_train, nan=0.0, posinf=0.0, neginf=0.0)
        X_curr = np.nan_to_num(X_curr, nan=0.0, posinf=0.0, neginf=0.0)

        scaler = StandardScaler()
        X_train_scaled = scaler.fit_transform(X_train)
        X_curr_scaled = scaler.transform(X_curr)

        bounded_contamination = max(0.01, min(0.49, contamination))
        model = IsolationForest(
            n_estimators=100,
            contamination=bounded_contamination,
            random_state=42
        )
        model.fit(X_train_scaled)

        pred = int(model.predict(X_curr_scaled)[0])  # -1 = anomaly, 1 = normal
        decision_score = float(model.decision_function(X_curr_scaled)[0])

        # Convert decision_function (negative = more anomalous) to bounded [0, 1] score
        anomaly_score = float(np.clip(0.5 - decision_score, 0.0, 1.0))

        print(json.dumps({
            "available": True,
            "status": "READY",
            "model": "sklearn.ensemble.IsolationForest",
            "isAnomaly": bool(pred == -1),
            "predictionLabel": pred,
            "decisionScore": round(decision_score, 4),
            "anomalyScore": round(anomaly_score, 4),
            "trainingSamplesCount": len(training),
            "contamination": bounded_contamination
        }))
    except Exception as exc:
        print(json.dumps({
            "available": False,
            "status": "ERROR",
            "error": str(exc)
        }))


if __name__ == "__main__":
    evaluate()
