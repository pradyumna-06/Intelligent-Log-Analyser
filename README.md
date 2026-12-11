# Intelligent Log Analyzer — Enterprise Observability & AI-Powered Log Intelligence

An enterprise-grade, distributed log intelligence, statistical anomaly detection, failure propagation, and AI-assisted incident investigation platform for microservice architectures.

The platform collects structured JSON logs and distributed spans via **OpenTelemetry SDK** + W3C Trace Context headers from distributed microservices, streams events through **Apache Kafka**, aggregates real-time sliding windows in **Kafka Streams** and **Redis**, indexes searchable documents in **Elasticsearch**, detects deviations using **Adaptive EWMA Baselines**, **Multi-Signal Composite Scoring**, and an optional **scikit-learn Isolation Forest** side-by-side detector, explains incidents using **SHAP-Inspired Heuristic Feature Attribution** and **Topological Failure Propagation Analysis**, dispatches **HMAC-signed Webhooks**, and generates evidence-grounded 13-section root-cause reports persisted in **MongoDB** through an **AI Investigation Assistant** (with **Google Gemini `gemini-2.5-flash`** as primary LLM, **OpenAI** as alternative, and a built-in zero-credential **Deterministic Evidence Engine** fallback).

> **Zero-Dependency Windows Resilience**: Every telemetry endpoint, simulation scenario, anomaly detector, DAG analyzer, and investigation workflow automatically falls back to an in-memory observability store (`api-gateway/memoryStore.js`) when Kafka, Elasticsearch, Redis, or MongoDB are not running locally.

---

## Table of Contents

1. [High-Level Architecture & Complete Data Pipeline](#1-high-level-architecture--complete-data-pipeline)
2. [How the Entire Project Works (End-to-End Lifecycle)](#2-how-the-entire-project-works-end-to-end-lifecycle)
3. [Repository Structure & Module Responsibilities](#3-repository-structure--module-responsibilities)
4. [Technology Stack & Port Reference](#4-technology-stack--port-reference)
5. [Complete UI Guide — How Every Component & Page Works](#5-complete-ui-guide--how-every-component--page-works)
   - [5.1 Persistent Chrome: Sidebar & Top Header](#51-persistent-chrome-sidebar--top-header)
   - [5.2 Cluster Overview (`/` — `Overview.jsx`)](#52-cluster-overview---overviewjsx)
   - [5.3 Microservices Inventory (`/services` — `Services.jsx`)](#53-microservices-inventory-services--servicesjsx)
   - [5.4 Log Explorer (`/logs` — `LogExplorer.jsx` & `JsonViewer.jsx`)](#54-log-explorer-logs--logexplorerjsx--jsonviewerjsx)
   - [5.5 Trace Waterfalls (`/traces` — `TraceExplorer.jsx`)](#55-trace-waterfalls-traces--traceexplorerjsx)
   - [5.6 Multi-Signal Anomalies (`/anomalies` — `Anomalies.jsx`)](#56-multi-signal-anomalies-anomalies--anomaliesjsx)
   - [5.7 Root Cause Evidence Modal (`EvidenceModal.jsx`)](#57-root-cause-evidence-modal-evidencemodaljsx)
   - [5.8 Failure Propagation DAG (`/propagation` — `FailurePropagation.jsx`)](#58-failure-propagation-dag-propagation--failurepropagationjsx)
   - [5.9 AI Incident Copilot (`/investigation` — `InvestigationAssistant.jsx`)](#59-ai-incident-copilot-investigation--investigationassistantjsx)
   - [5.10 Error Signatures (`/errors` — `ErrorIntelligence.jsx`)](#510-error-signatures-errors--errorintelligencejsx)
   - [5.11 Alerts & Incidents (`/alerts` — `Alerts.jsx`)](#511-alerts--incidents-alerts--alertsjsx)
   - [5.12 Metrics Analytics (`/analytics` — `Analytics.jsx`)](#512-metrics-analytics-analytics--analyticsjsx)
   - [5.13 Chaos Lab & Simulator (`/settings` — `Settings.jsx`)](#513-chaos-lab--simulator-settings--settingsjsx)
   - [5.14 OpenTelemetry SDK & Setup Guide (`/setup-guide` — `SetupGuide.jsx`)](#514-opentelemetry-sdk--setup-guide-setup-guide--setupguidejsx)
6. [Core Intelligence & Statistical Engines Deep Dive](#6-core-intelligence--statistical-engines-deep-dive)
   - [6.1 Adaptive Baseline for Z-Score & Anti-Contamination](#61-adaptive-baseline-for-z-score--anti-contamination)
   - [6.2 Failure Propagation Analysis & Root-Cause Ranking](#62-failure-propagation-analysis--root-cause-ranking)
   - [6.3 Multi-Signal Composite Anomaly Detection](#63-multi-signal-composite-anomaly-detection)
   - [6.4 SHAP-Inspired Heuristic Feature Attribution (`shapExplainer.js`)](#64-shap-inspired-heuristic-feature-attribution-shapexplainerjs)
   - [6.5 Optional ML Isolation Forest Detector (`mlDetector.js` & `isolation_forest.py`)](#65-optional-ml-isolation-forest-detector-mldetectorjs--isolation_forestpy)
   - [6.6 AI Investigation Assistant, Telemetry Sanitizer & Fallback](#66-ai-investigation-assistant-telemetry-sanitizer--fallback)
7. [Installation, Configuration (`.env`) & Running the Project](#7-installation-configuration-env--running-the-project)
8. [Complete REST API Reference](#8-complete-rest-api-reference)
9. [Automated Verification & Test Suites](#9-automated-verification--test-suites)
10. [End-to-End Live Demonstration Walkthrough](#10-end-to-end-live-demonstration-walkthrough)
11. [Security & Known Considerations](#11-security--known-considerations)

---

## 1. High-Level Architecture & Complete Data Pipeline

```
                        [ Client / Load Generator / UI Simulator ]
                                             │
                                             ▼  POST /api/user/checkout
                      ┌─────────────────────────────────────────────┐
                      │        login-service (Port 4001)            │
                      └──────────────────────┬──────────────────────┘
                                             │  HTTP + x-trace-id / x-correlation-id / x-span-id
                                             ▼  POST /api/orders
                      ┌─────────────────────────────────────────────┐
                      │        order-service (Port 4002)            │
                      └───┬──────────────────┬──────────────────┬───┘
                          │                  │                  │
            POST /process │    POST /reserve │   POST /dispatch │
                          ▼                  ▼                  ▼
        ┌───────────────────┐ ┌─────────────────────┐ ┌─────────────────────┐
        │  payment-service  │ │  inventory-service  │ │  shipping-service   │
        │    (Port 4003)    │ │     (Port 4004)     │ │     (Port 4005)     │
        └─────────┬─────────┘ └──────────┬──────────┘ └──────────┬──────────┘
                  │                      │                       │
                  └──────────────────────┼───────────────────────┘
                                         │ StructuredLogger (200ms batch flush)
                                         ▼
                        ┌─────────────────────────────────┐
                        │   Apache Kafka (Port 9092)      │
                        │   Topic: application-logs       │
                        └────────────────┬────────────────┘
                                         │
                 ┌───────────────────────┴───────────────────────┐
                 ▼                                               ▼
┌─────────────────────────────────┐             ┌─────────────────────────────────┐
│    Kafka Streams (Java)         │             │   Log Collector Service         │
│  • 5m Tumbling Window Aggregate │             │  • Validates & Normalizes Logs  │
│  • Emits stream-metrics         │             │  • ES Bulk Index (50 docs/500ms)│
│  • Flags SUSPICIOUS windows     │             │  • Redis 1m Buckets & Latencies │
└────────────────┬────────────────┘             └────────┬───────────────┬────────┘
                 │                                       │               │
                 │                                       ▼               ▼
                 │                        ┌──────────────────┐ ┌──────────────────┐
                 │                        │   Redis (6379)   │ │ Elasticsearch    │
                 │                        │ • metrics:*      │ │ (Port 9200)      │
                 │                        │ • latencies:*    │ │ application-logs │
                 │                        │ • errors:*       │ └────────┬─────────┘
                 │                        │ • baseline:*     │          │
                 │                        └────────┬─────────┘          │
                 │                                 │                    │
                 ▼                                 ▼                    │
┌──────────────────────────────────────────────────────────┐            │
│       Statistical & Multi-Signal Anomaly Engine          │            │
│  • Evaluates every 3s across all registered services     │            │
│  • Updates Adaptive EWMA Baselines (Anti-Contam Freeze)  │            │
│  • Runs MultiSignalDetector (0–100 Composite Score)      │            │
│  • Deduplicates triggers (20s window per service:metric) │            │
└──────────────────────────┬───────────────────────────────┘            │
                           │ Publishes to Kafka: anomaly-events         │
                           │ & caches in Redis: recent_anomalies        │
           ┌───────────────┴───────────────┐                            │
           ▼                               ▼                            ▼
┌──────────────────────────────┐  ┌─────────────────────────────────────────────────┐
│   Alert & Webhook Service    │  │             Correlation Engine                  │
│ • Consumes anomaly-events    │  │ • Correlates ES time-window logs & traces       │
│ • Falls back to Redis poll   │  │ • Computes SHAP Feature Attributions f(x)=φ₀+∑φᵢ│
│ • Stores ACTIVE alerts       │  │ • Runs PropagationAnalyzer (DAG + Root Cause)   │
│ • Dispatches HMAC-SHA256     │  │ • Normalizes Error Fingerprints                 │
│   webhooks (5x exp backoff)  │  └────────────────────────┬────────────────────────┘
└──────────────┬───────────────┘                           │
               │                                           │
               └─────────────────────┬─────────────────────┘
                                     ▼
                  ┌──────────────────────────────────────┐
                  │       Express API Gateway            │
                  │            (Port 5000)               │
                  │ • REST Endpoints (/api/*)            │
                  │ • MongoDB (Users, AlertRules, Hooks) │
                  │ • Hybrid MemoryStore Fallback        │
                  │ • AI Investigation Orchestrator      │
                  └──────────────────┬───────────────────┘
                                     │ Vite /api proxy
                                     ▼
                  ┌──────────────────────────────────────┐
                  │     React 18 UI Dashboard            │
                  │            (Port 3001)               │
                  │  12 Pages • Recharts • SVG DAG       │
                  │  SHAP Modal • AI SRE Copilot         │
                  └──────────────────────────────────────┘
```

---

## 2. How the Entire Project Works (End-to-End Lifecycle)

Below is the step-by-step lifecycle of telemetry from generation to AI-assisted incident resolution:

1. **Request Execution & OpenTelemetry Header Propagation (`shared/correlation/index.js`)**:
   - When a checkout transaction hits `login-service` (`POST /api/user/checkout` on port `4001`), Express invokes `correlationMiddleware`.
   - It reads or creates `x-correlation-id` (`req-...`), `x-trace-id` (`trace-...`), `x-span-id` (`span-...`), and `x-parent-span-id` inside a Node.js `AsyncLocalStorage` context.
   - `login-service` calls `order-service` (`4002`), which sequentially calls `payment-service` (`4003`), `inventory-service` (`4004`), and `shipping-service` (`4005`). Each outbound Axios request attaches `getDownstreamHeaders()`, creating a child `spanId` linked via `x-parent-span-id` while keeping the root `traceId` and `correlationId` intact.
2. **Structured Log Emission (`shared/logger/index.js`, `shared/schemas/index.js`)**:
   - Every microservice wraps HTTP requests with `logger.httpMiddleware()` and calls `logger.info/warn/error(...)`.
   - Logs are automatically enriched with the active `AsyncLocalStorage` trace fields, normalized via `normalizeLog()`, printed to stdout, queued into an in-memory batch buffer, and flushed every `200ms` to Apache Kafka topic `application-logs`.
3. **Dual Stream Processing**:
   - **Java Kafka Streams (`LogStreamProcessor.java`)**: Groups incoming `application-logs` by `service` into 5-minute tumbling windows (`TimeWindows.ofSizeWithNoGrace(Duration.ofMinutes(5))`), tracks request/error counts and latency via `MetricAggregate`, outputs summaries to `stream-metrics`, and forwards `SUSPICIOUS` windows to `anomaly-events`.
   - **Node.js Log Collector (`services/log-collector/index.js`)**: Consumes `application-logs`, validates records against `validateLog()`, bulk-indexes batches of 50 logs (or every 500ms) into Elasticsearch index `application-logs`, and runs Redis pipelines updating 1-minute rolling counters (`metrics:{service}:{minuteBucket}`), latency lists (capped at 500 per minute), error histograms (`errors:{service}`), and `registered_services`.
4. **Adaptive Baseline & Multi-Signal Anomaly Detection (`anomaly-engine/`)**:
   - Every `3000ms`, `anomaly-engine/index.js` reads the active minute's metrics and latency samples from Redis.
   - It feeds observed `error_rate` and `latency_avg` into `ServiceBaselineManager` (`adaptiveBaseline.js`). Each service+metric baseline uses Exponentially Weighted Moving Average (EWMA) and EWMVar to compute `Z = (x - μ) / σ`. If `|Z| >= 3.0` on a mature (`READY`) baseline, adaptation freezes (`FROZEN`) so the spike does not corrupt the learned baseline.
   - It simultaneously passes Z-score, error rate, average/P95 latency, RPS, and health status into `MultiSignalDetector.detect()`, producing a `[0–100]` composite score (`MULTI_SIGNAL_COMPOSITE`).
   - If the composite score crosses threshold (`>= 50.0`) or individual Z-score triggers (`|Z| >= 3.0`), `triggerAnomaly()` suppresses duplicates within a 20-second deduplication window, stores the anomaly in Redis (`recent_anomalies`, `anomaly:{id}`), and publishes to Kafka topic `anomaly-events`.
5. **Cross-Service Correlation, SHAP & Propagation (`correlation-engine/`)**:
   - When an engineer inspects an anomaly or opens the Propagation / Investigation view, the Correlation Engine queries Elasticsearch/memoryStore for the surrounding ±5-minute window:
     - `correlateAnomalyEvidence()` gathers supporting error logs, timeout counts, shared traces, and downstream impact.
     - `computeShapRCA()` computes additive Shapley contributions across 6 operational features (`downstream_latency`, `error_status_5xx_ratio`, `connection_pool_wait_ms`, `upstream_retry_cascade`, `request_load_surge`, `payload_size_kb`) and attaches actionable remediation playbooks.
     - `propagationAnalyzer.analyzePropagation()` combines the static architecture topology with dynamic `parentSpanId -> spanId` relationships from trace logs to determine the `ORIGIN` root cause candidate, `DIRECT_IMPACT` callers, `INDIRECT_IMPACT` hops, chronological cascade sequence, and confidence score.
6. **Alerting & HMAC Webhook Dispatch (`alert-service/`)**:
   - Consumes `anomaly-events` from Kafka (or falls back to polling Redis `recent_anomalies` every 2s if Kafka is unreachable).
   - Creates `ACTIVE` alert records (`ALT-...`) stored in Redis (`alerts_list`) and delivers JSON payloads to registered webhooks (defaulting to `/api/webhooks/test-receiver` when none are registered) signed with `X-Observability-Signature: sha256=...` using exponential backoff retries (up to 5 attempts).
7. **API Gateway & Hybrid In-Memory Store (`api-gateway/server.js`, `memoryStore.js`)**:
   - Runs on port `5000`, exposes all REST endpoints under `/api/*`, connects to MongoDB (for `User`, `AlertRule`, `Webhook` models), Redis, and Elasticsearch.
   - Whenever infrastructure services are offline—or when triggering traffic via the UI **Simulate Traffic** / **Chaos Lab** buttons (`simulationController.js`)—`memoryStore.js` acts as a high-speed in-memory database (up to 2,000 logs, indexed by `traceId` and `correlationId`, 1-minute traffic buckets, service latency percentiles, error fingerprints, and anomalies).
8. **AI Investigation Orchestrator (`api-gateway/investigation/`)**:
   - Gathers anomaly record, recent service/error logs, SHAP attributions, propagation analysis, live service telemetry, and adaptive baseline snapshot.
   - Redacts passwords, database URLs, JWTs, credit cards, and AWS keys via `sanitizer.js`, and executes the configured provider (`GeminiProvider`, `OpenAIProvider`, or `DeterministicFallbackProvider`) to generate a structured incident report and answer interactive SRE follow-up questions.

---

## 3. Repository Structure & Module Responsibilities

```text
Intelligent_Log_Analyzer/
├── .env                              # Local active environment config
├── .env.example                      # Documented template for all config variables
├── package.json                      # NPM workspaces & orchestration scripts
├── README.md                         # Complete system & UI documentation
│
├── shared/                           # Shared workspace packages (@shared/*)
│   ├── config/index.js               # Centralized dotenv loader & typed config defaults
│   ├── correlation/index.js          # AsyncLocalStorage trace/correlation propagation
│   ├── logger/index.js               # Kafka-backed StructuredLogger & Express HTTP middleware
│   └── schemas/index.js              # Log schema validation & Elasticsearch normalization
│
├── services/                         # Instrumented microservices + collector worker
│   ├── login-service/index.js        # Port 4001 — Auth & checkout entry orchestrator
│   ├── order-service/index.js        # Port 4002 — Calls payment -> inventory -> shipping
│   ├── payment-service/index.js      # Port 4003 — Payment charge + timeout fault injection
│   ├── inventory-service/index.js    # Port 4004 — Stock reservation + HTTP 409 fault injection
│   ├── shipping-service/index.js     # Port 4005 — Carrier dispatch + HTTP 502 fault injection
│   └── log-collector/index.js        # Kafka -> ES bulk indexer & Redis 1-minute aggregator
│
├── kafka-streams/                    # Java Apache Kafka Streams processor
│   ├── pom.xml                       # Maven build config (Java 17/21, Kafka Streams)
│   ├── run.bat / setup.js            # Build/launch helpers
│   └── src/main/java/io/enterprise/observability/
│       ├── LogStreamProcessor.java   # 5-minute tumbling window stream processor
│       └── MetricAggregate.java      # Windowed aggregate metrics & SUSPICIOUS classifier
│
├── anomaly-engine/                   # Real-time detection & adaptive baseline engine
│   ├── index.js                      # 3s polling loop -> Redis metrics -> Kafka anomaly-events
│   ├── zscore.js                     # Classic Z-score math + exports adaptive baseline module
│   ├── adaptiveBaseline.js           # EWMA/EWMVar, readiness & anti-contamination freeze
│   └── multiSignalDetector.js        # 5-signal composite anomaly scorer & synergy booster
│
├── correlation-engine/               # Root cause, SHAP XAI & propagation graph engine
│   ├── index.js                      # ES window correlation & error fingerprint generator
│   ├── shapExplainer.js              # Game-theoretic SHAP attribution + remediation playbooks
│   └── propagationAnalyzer.js        # Service dependency DAG builder & root-cause ranker
│
├── alert-service/                    # Incident alerting & webhook delivery engine
│   ├── index.js                      # Kafka/Redis anomaly consumer & alert state manager
│   └── webhookDispatcher.js          # HMAC SHA-256 signer & exponential backoff retries
│
├── api-gateway/                      # Unified REST API server (Port 5000)
│   ├── server.js                     # Express app, Helmet, CORS, rate limiting, routes
│   ├── memoryStore.js                # In-memory log, trace, bucket & anomaly fallback store
│   ├── middleware/auth.js            # JWT authentication & role authorization middleware
│   ├── models/                       # Mongoose schemas (User, AlertRule, Webhook)
│   ├── controllers/                  # 10 REST controllers (logs, traces, services, baselines,
│   │                                 #   propagation, investigation, anomalies, alerts,
│   │                                 #   analytics, simulation)
│   └── investigation/                # AI Investigation Assistant subsystem
│       ├── orchestrator.js           # Context assembler, report cache & Q&A conversation manager
│       ├── providers.js              # DeterministicFallbackProvider, GeminiProvider, OpenAIProvider
│       └── sanitizer.js              # Secret/JWT/DB/card redactor & prompt-injection delimiters
│
├── frontend/                         # React 18 Observability Dashboard (Port 3001)
│   ├── vite.config.js                # Vite server on 127.0.0.1:3001 proxying /api -> :5000
│   ├── tailwind.config.js            # Dark observability palette, custom shadows & surfaces
│   └── src/
│       ├── App.jsx                   # BrowserRouter with 12 routes
│       ├── index.css                 # Grid backgrounds, glass headers & card styles
│       ├── services/api.js           # Centralized Axios client (/api)
│       ├── components/               # Sidebar, Header, EvidenceModal, JsonViewer
│       └── pages/                    # Overview, Services, LogExplorer, TraceExplorer,
│                                     #   Anomalies, FailurePropagation, InvestigationAssistant,
│                                     #   ErrorIntelligence, Alerts, Analytics, Settings, SetupGuide
│
└── scripts/                          # Operational, startup, load & test automation scripts
    ├── start-all.ps1 / start-all.bat # Launch all 6 runtime processes in separate windows
    ├── start-microservices.js        # Forks all 5 microservices (ports 4001–4005)
    ├── generate-load.js              # CLI load generator targeting login-service
    ├── init-elasticsearch.js         # Creates ES index mapping for application-logs
    ├── test-enhancements.js          # 38-test suite for all 4 major enhancements
    ├── test-pipeline.js              # Z-score, fingerprinting & live endpoint checks
    └── verify-endpoints.js           # HTTP 200 smoke verification across Gateway APIs
```

---

## 4. Technology Stack & Port Reference

### Technology Stack

| Layer | Technology | Actual Role in Codebase |
|---|---|---|
| **Frontend UI** | React 18, Vite 5, Tailwind CSS, Recharts, Lucide React, Axios | 12-page observability dashboard, interactive SVG DAG, Recharts visualizations, Evidence modal, AI Investigation chat |
| **API Gateway** | Node.js, Express 4, Helmet, Express Rate Limit (`1000 req/15m`), JWT, Mongoose | Unified REST API, request routing, MongoDB persistence, hybrid Redis/ES/memoryStore aggregation |
| **Microservices** | Node.js, Express, Axios, `@shared/*` | 5 interconnected e-commerce domain services with trace header propagation & fault injection endpoints |
| **Streaming** | Apache Kafka (`kafkajs`), Java Kafka Streams | Pub/sub log bus (`application-logs`), 5m tumbling window metric aggregation (`stream-metrics`), `anomaly-events` |
| **Search** | Elasticsearch 8.x (`@elastic/elasticsearch`) | Full-text multi-match log search, percentile/histogram analytics, anomaly window correlation |
| **Real-Time State** | Redis 7.x (`ioredis`) | 1-minute metric/latency buckets, adaptive baseline persistence, anomaly & alert queues |
| **Persistence** | MongoDB 7.x (`mongoose`) | Users (`ADMIN`/`DEVELOPER`), custom `AlertRule` thresholds, `Webhook` destinations |
| **AI Providers** | Google Gemini REST API, OpenAI Chat Completions REST API, Built-in Deterministic Engine | Incident report generation & grounded interactive follow-up Q&A |

### Port Reference

| Process / Service | Port | Health / Access URL |
|---|---|---|
| **React Frontend Dashboard** | `3001` | `http://localhost:3001` (or `http://127.0.0.1:3001`) |
| **API Gateway** | `5000` | `http://localhost:5000/health` |
| **login-service** | `4001` | `http://localhost:4001/health` |
| **order-service** | `4002` | `http://localhost:4002/health` |
| **payment-service** | `4003` | `http://localhost:4003/health` |
| **inventory-service** | `4004` | `http://localhost:4004/health` |
| **shipping-service** | `4005` | `http://localhost:4005/health` |
| **Apache Kafka Broker** *(optional)* | `9092` | `localhost:9092` |
| **Elasticsearch** *(optional)* | `9200` | `http://localhost:9200` |
| **Redis** *(optional)* | `6379` | `redis://localhost:6379` |
| **MongoDB** *(optional)* | `27017` | `mongodb://localhost:27017/log_intelligence` |

---

## 5. Complete UI Guide — How Every Component & Page Works

Every page inside the React dashboard (`frontend/src/`) talks exclusively to the API Gateway via `/api/*` (`frontend/src/services/api.js`, proxied by Vite from port `3001` to `5000`).

### 5.1 Persistent Chrome: Sidebar & Top Header

#### Sidebar (`frontend/src/components/Sidebar.jsx`)
Always pinned on the left (`w-72`), providing navigation and cluster context:
- **Platform Brand Header**: Displays `LOG INTELLIGENCE PRO` and live status indicator.
- **Cluster Pill**: Shows active environment label (`k8s-prod-us-east-1`, `5 nodes • 30 pods`).
- **3 Grouped Navigation Sections (12 routes)**:
  - *Telemetry & Fleet*: `Cluster Overview` (`/`), `Microservices` (`/services`), `Log Explorer` (`/logs`), `Trace Waterfalls` (`/traces`).
  - *Intelligence & Anomaly Engine*: `Multi-Signal Anomalies` (`/anomalies`, badge `Adaptive`), `Failure Propagation DAG` (`/propagation`, badge `Topology`), `AI Incident Copilot` (`/investigation`, badge `AI Gen`), `Error Signatures` (`/errors`).
  - *Operations & Chaos Lab*: `Alerts & Incidents` (`/alerts`), `Metrics Analytics` (`/analytics`), `Chaos Lab & Simulator` (`/settings`), `OpenTelemetry SDK` (`/setup-guide`).
- **Enterprise Telemetry Footer**: Displays pipeline health status strips (`KAFKA`, `ELASTIC`, `REDIS`).

#### Top Header (`frontend/src/components/Header.jsx`)
Sticky translucent top bar rendered on every page:
- **Page Title, Subtitle & `LIVE FEED` Indicator**: Context for the current screen.
- **Global Quick Search Bar**: Press `Enter` (`↵`) with any keyword (e.g., `timeout`, `ORD1234`, `Stripe`) to immediately navigate to `/logs?q=...`.
- **Time Window Selector (`15m`, `1h`, `6h`, `24h`)**: Quick time-range toggle pills.
- **Live Clock**: Updates every second in local time.
- **`Simulate Traffic` Button**: Fires `POST /api/test/generate-load` with `{ requestsPerSecond: 20, duration: 15 }` (300 distributed multi-hop transactions) to establish healthy baselines across all 5 services.
- **`Inject Chaos Fault` Button**: Fires `POST /api/simulation/payment-timeout` (`errorRate: 0.40`, `latencyMs: 2400`) followed by `POST /api/test/generate-load` (`25 RPS` for `15s`) to immediately trigger a cascading failure, freeze the payment baseline, and generate anomaly/SHAP/propagation/AI records.
- **Refresh Button**: Manually invokes the active page's `onRefresh` data loader.

---

### 5.2 Cluster Overview (`/` — `Overview.jsx`)

The main operational cockpit polls 6 APIs every **3.5 seconds** (`analytics/overview`, `analytics/traffic`, `services`, `anomalies`, `analytics/errors`, `baselines`):

1. **Cluster Health Ribbon**: Displays fleet status and provides one-click jump buttons to **Trace DAG** (`/propagation`) and **AI Copilot** (`/investigation`).
2. **Critical Anomaly Alert Banner**: Automatically appears at the top whenever `anomalies.length > 0`. Shows the latest anomaly's severity, service, Z-Score (`Z=...σ`), Multi-Signal composite score (`/100`), deviation description, and two buttons:
   - **`DAG Impact`**: Opens `/propagation?service=...`.
   - **`View Evidence`**: Calls `GET /api/anomalies/:id` and opens the 5-tab [`EvidenceModal`](#57-root-cause-evidence-modal-evidencemodaljsx).
3. **4 Real-Time KPI Cards**:
   - *Ingestion Volume*: Total logs indexed + live `req/s` throughput.
   - *Cluster Error Rate*: Current percentage error rate, dynamically colored Emerald (`<= 2.5%`), Amber (`> 2.5%`), or Rose (`> 5.0%` `BREACHED`).
   - *P95 Tail Latency*: Highest 95th-percentile latency across services alongside cluster average latency.
   - *Adaptive Anomalies*: Active anomaly count with EWMA anti-contamination guard status.
4. **Chaos Engineering & Simulation Control Deck**: 4 interactive cards directly on the dashboard:
   - *Payment Timeout Spike*: Injects 2400ms delay & 35% failure rate on `payment-service` + 25 RPS load.
   - *Inventory Stockout Spike*: Injects 40% HTTP 409 failures on `inventory-service` + load.
   - *Shipping Carrier Outage*: Injects 35% HTTP 502 failures on `shipping-service` + load.
   - *Reset All to Healthy*: Calls `POST /api/simulation/reset`, clearing faults on ports `4003–4005` and calling `baselineManager.seedNominalBaselines()`.
5. **Real-Time Ingestion Volume Chart**: Recharts stacked/overlay `AreaChart` displaying log volume (Indigo) vs errors (Rose) across 1-minute buckets. Includes a **Service Dropdown Filter** (`All 5 Services` or any individual microservice).
6. **Fleet Health Grid**: Shows all 5 microservices with live status dot, port, RPS, error rate %, P95 latency, and baseline lock indicator. Clicking any row navigates to `/services`.
7. **Active Anomaly Detections & Clustered Exception Signatures**: Bottom two panels showing the latest 3 anomalies (with **`SHAP RCA`** button opening `EvidenceModal`) and top 3 exception clusters.

---

### 5.3 Microservices Inventory (`/services` — `Services.jsx`)

Polls `GET /api/services` and `GET /api/baselines` every **3.5 seconds** and renders a responsive grid of cards for all 5 microservices:
- **Header & Status Badge**: Service name, architecture role (`Core Auth`, `Order Processing`, `Financial Gateway`, `Warehouse & Stock`, `Fulfillment & Logistics`), port, and live status badge (`HEALTHY`, `DEGRADED` if `errorRate > 4%` or `p95 > 500ms`, `CRITICAL` if `errorRate > 10%` or `p95 > 1500ms`).
- **4-Cell Telemetry Matrix**: Throughput (`req/s` & minute count), Error Rate (`%` & total errors), P95 Latency (`ms` & Avg), and P99 Latency (`ms`).
- **Adaptive Baseline Panel**: Shows whether the baseline is `READY`, `CALIBRATING`, or `FROZEN (CONTAM-LOCK)` along with expected mean ($\mu$) and std dev ($\sigma$). *(Note: `GET /api/baselines` returns a `baselines` array of per-service metrics; see controller `baselineController.js`.)*
- **Card Quick Actions**: Direct links to **Logs** (`/logs?service=...`), **DAG** (`/propagation?service=...`), **AI Investigate** (`/investigation?service=...`), and **Anomalies** (`/anomalies`).

---

### 5.4 Log Explorer (`/logs` — `LogExplorer.jsx` & `JsonViewer.jsx`)

Backed by `GET /api/logs/search` (queries Elasticsearch first, then seamlessly falls back to `memoryStore.searchLogs`):
- **Multi-Filter Query Bar**:
  - Full-text message/endpoint/errorType search (`q`).
  - `Service` dropdown, `Log Level` dropdown (`ALL`, `INFO`, `WARN`, `ERROR`, `DEBUG`), `Trace ID`, and `Correlation ID` inputs.
  - Supports URL query parameters (e.g., `/logs?service=payment-service&q=timeout`).
- **Structured Telemetry Table**: Shows up to 100 matching logs sorted newest-first with color-coded level badges, message preview, clickable `traceId` / `correlationId`, request `durationMs`, and HTTP status code badges (`2xx` Emerald, `4xx` Amber, `5xx` Rose).
- **Log Document Details Side Drawer + `JsonViewer.jsx`**: Clicking any table row slides open a right-side drawer displaying Service/Level/Duration summary cards, highlighted Stack Trace block (if present), and the complete JSON payload rendered by `JsonViewer` with a one-click copy button.

---

### 5.5 Trace Waterfalls (`/traces` — `TraceExplorer.jsx`)

Reconstructs end-to-end distributed request execution across services using `GET /api/traces/:traceId` or `GET /api/traces/correlation/:correlationId`:
- **Search & Recent Traces Bar**: Auto-loads the most recent trace on visit and shows 3 clickable `Recent` trace pills for instant inspection, plus manual search by either `traceId` (`trace-...`) or `correlationId` (`req-...`).
- **Trace Header & Service Chain Breadcrumb**: Shows overall trace outcome (`SUCCESS` vs `FAILED`), `correlationId`, `totalDurationMs`, and horizontal hop flow (`login-service → order-service → payment-service → ...`).
- **Proportional Waterfall Bars**: For each span, calculates horizontal start offset (`offsetMs / totalDurationMs`) and bar width (`durationMs / totalDurationMs`). Color-codes failed spans in Rose, flags bottleneck spans with a **`SLOWEST SPAN`** badge in Amber, and highlights healthy spans in Indigo.
- **Span Attributes Inspector**: Clicking any span in the waterfall populates the right panel with operation name, `spanId`, duration, `errorType` box (if failed), and full span JSON via `JsonViewer`.

---

### 5.6 Multi-Signal Anomalies (`/anomalies` — `Anomalies.jsx`)

Polls `GET /api/anomalies` every **3 seconds** (combining Redis `recent_anomalies` and `memoryStore` anomalies, enriched in real time with `MultiSignalDetector`, `AdaptiveBaseline`, and `computeShapRCA`):
- **Statistical Engine Formula Header**: Explains `Z = (Current - Mean) / StdDev` and `|Z| >= 3.0` trigger policy.
- **Anomaly Cards**:
  - Header with service name, severity badge (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`), detection method pill (`Multi-Signal` vs `Adaptive Z-Score`), window (`5m`), and Adaptive Baseline status tag (`READY` / `Frozen Anti-Contamination`).
  - **Multi-Signal Composite Score Bar**: Animated `0–100` bar colored Rose (`>= 80`), Amber (`>= 50`), or Indigo (`< 50`).
  - **3-Column Deviation Grid**: `Observed` value, `Adaptive Mean`, and `Z-Score`.
  - **SHAP Driver Banner**: Displays the #1 Shapley feature driver and `%` contribution.
  - **Mitigation Status**: Displays an Emerald confirmation banner if automated remediation has been executed (`status === 'MITIGATED'`).
  - **Action Footer**: **`Evidence & SHAP`** (opens `EvidenceModal`), **`AI Assist`** (`/investigation?anomalyId=...`), **`Propagation`** (`/propagation?anomalyId=...`), and a quick-jump icon to service logs.

---

### 5.7 Root Cause Evidence Modal (`EvidenceModal.jsx`)

Opened whenever clicking **`View Evidence`**, **`SHAP RCA`**, or **`Evidence & SHAP`**, fetching full correlated data from `GET /api/anomalies/:id`:
- **Tab 1 — `SHAP Root Cause & Solution`**:
  - Visualizes the additive explanation `f(x) = φ₀ + ∑ φᵢ` (Base Score `φ₀`, Total Attribution `∑ φᵢ`, Final Anomaly Score `f(x) / 1.0`).
  - Highlights the **#1 Primary Root Cause** with observed vs baseline value, Shapley value `φ`, and `%` contribution.
  - Renders the **Feature Importance Attribution Waterfall** across features (`Downstream Service/Gateway Latency`, `HTTP 5xx Server Error Ratio`, `DB / Connection Pool Queue Wait`, `Upstream Caller Retry Multiplier`, etc.).
  - Lists **Prescriptive Solution & Remediation Playbook** steps; automated playbooks include an **`Execute Action`** button calling `POST /api/anomalies/:id/remediate` (which marks the anomaly `MITIGATED` and resets simulated faults).
- **Tab 2 — `Multi-Signal Breakdown`**: Shows composite score `/ 100`, severity category, Adaptive Baseline sample count & freeze state, and per-signal breakdown rows (Weight %, Observed vs Expected, sub-score `/ 100` meter).
- **Tab 3 — `Failure Propagation`**: Summarizes suspected root cause candidate + confidence %, lists chronological hops (`ROOT_CAUSE_ORIGIN`, `DIRECT_DOWNSTREAM`, `INDIRECT_CASCADE`), and includes **`Open Full Interactive DAG`**.
- **Tab 4 — `Telemetry Evidence & Logs`**: Displays Observed/Mean/Z-Score/Threshold cards, bulleted evidence from `correlateAnomalyEvidence()`, and raw timestamped logs from the anomaly window.
- **Tab 5 — `Correlated Traces`**: Lists trace IDs caught during the incident window with **`Waterfall`** buttons linking straight to `/traces?traceId=...`.
- **Footer Actions**: Jump straight to `/logs?service=...` or **`Launch AI Investigation →`** (`/investigation?anomalyId=...&service=...`).

---

### 5.8 Failure Propagation DAG (`/propagation` — `FailurePropagation.jsx`)

Polls `GET /api/propagation/graph`, `GET /api/propagation/analysis`, and `GET /api/anomalies` every **5 seconds**:
- **Incident Summary & Selector Banner**: Displays propagation state (`ACTIVE_CASCADE` vs `ISOLATED_INCIDENT`), confidence percentage, textual causality summary, dropdown to switch between `Latest Incident Cascade` or any detected anomaly, and an **`AI Investigation →`** button.
- **Interactive SVG Dependency Graph (Left 2/3)**:
  - Plots the microservice architecture (`login-service` $\to$ `order-service` $\to$ `payment-service` / `inventory-service` / `shipping-service`) using directed SVG edges labeled with real average call latency (`ms`).
  - Impaction styling: Dashed animated Crimson arrows for failed paths; pulsing Crimson ring + dark Crimson card on the `ROOT CAUSE` origin node; Amber styling on `AFFECTED` upstream/downstream services; Slate styling on `HEALTHY` nodes.
  - Clicking any node selects it for inspection.
- **Node Telemetry Inspection Card (Right 1/3)**: Shows selected node's port, tier, role badge (`ROOT CAUSE ORIGIN`, `DIRECT DOWNSTREAM`, `INDIRECT CASCADE`, `INDEPENDENT ANOMALY`, `HEALTHY`), Error Rate, P95 Latency, Throughput, Service Health, explanation of its causal role, and 3 quick buttons (**`Logs`**, **`Traces`**, **`AI Investigate`**).
- **Observed Chronological Failure Cascade Chain**: Bottom 3-column grid of hop cards (`Hop 1`, `Hop 2`, `Hop 3`) displaying timestamp, role badge, primary error type, latency, narrative description, and log link.

---

### 5.9 AI Incident Copilot (`/investigation` — `InvestigationAssistant.jsx`)

Integrates with `GET /api/investigation/config`, `POST /api/investigation/analyze`, `POST /api/investigation/query`, and `POST /api/anomalies/:id/remediate`:
- **Provider & Incident Selector Bar**: Displays the active backend engine badge (`Deterministic Evidence Engine (Rule & Graph Fallback)` in Amber when no external LLM key is configured, or `Google Gemini` / `OpenAI` in Emerald when active), notice text explaining configuration status without leaking any secret keys, incident selector dropdown, and **`Propagation DAG`** button.
- **Left Panel (Structured SRE Investigation Report)**:
  1. *Incident Summary & Operational Impact*: Severity pill, executive summary, operational impact callout, and `Suspected Origin` / `Direct Downstream` pills.
  2. *Ranked Root-Cause Hypotheses*: Ordered candidate list with confidence %, hypothesis narrative, primary evidence box, and supporting data bullets.
  3. *Incident Event Timeline*: Chronological log sequence with service, timestamp, errorType, message, and trace ID.
  4. *Recommended Remediation Options*: Lists `AUTOMATED` and `MANUAL` advisory actions; `AUTOMATED` actions require an explicit click on **`Apply Action`** before invoking `/api/anomalies/:id/remediate`.
- **Right Panel (Interactive Investigation Dialogue)**:
  - Conversational SRE chat interface initialized with incident context.
  - Shows dialogue history with user prompts, grounded AI responses, and clickable **relevant UI links** (`relevantLinks` routing to `/propagation`, `/traces`, `/logs`, `/analytics`, `/anomalies`).
  - Includes **7 One-Click Preset Question Chips** at the bottom of the chat (*"What caused this anomaly?"*, *"Which service appears to have failed first?"*, *"How did the failure propagate?"*, *"Which logs support this hypothesis?"*, *"Which traces should I inspect next?"*, *"What changed compared with the normal baseline?"*, *"What should I check before attempting remediation?"*) plus a custom input box.

---

### 5.10 Error Signatures (`/errors` — `ErrorIntelligence.jsx`)

Polls `GET /api/analytics/errors` every **5 seconds**:
- Groups raw failures by `service` and `errorType` (generated via Elasticsearch aggregations or `memoryStore.getErrorGroups()`).
- Each accordion row displays the service pill, exception name (e.g., `PaymentGatewayTimeout`), sample error message, total occurrence count, last seen timestamp, and a **`Logs`** jump button (`/logs?service=...&errorType=...`).
- Clicking any row expands its drawer showing the full normalized **Stack Trace**, `First Recorded` timestamp, and `Fingerprint ID`.

---

### 5.11 Alerts & Incidents (`/alerts` — `Alerts.jsx`)

Polls `GET /api/alerts`, `GET /api/alerts/rules`, `GET /api/webhooks`, and `GET /api/webhooks/deliveries` every **4 seconds**, organized into 3 tabs:
1. **Active Alerts Tab**: Displays alert cards (`ACTIVE` with Rose border or `RESOLVED` dimmed) showing Alert ID, metric, current value vs baseline mean, Z-Score, webhook delivery indicator (`Delivered` vs `Queued/Simulated`), and a **`Resolve`** button (`PUT /api/alerts/:id/resolve`).
2. **Alert Rules Tab**: Displays rules stored in MongoDB `AlertRule` collection (with 3 built-in default rules when MongoDB is disconnected). Includes **`New Rule`** modal (`POST /api/alerts/rules`) to define custom service/metric/Z-score threshold rules and trash icon delete buttons (`DELETE /api/alerts/rules/:id`).
3. **Webhooks & Deliveries Tab**: Manages registered webhook targets (defaulting to `http://localhost:5000/api/webhooks/test-receiver` when none are added) with **`Add Webhook`** modal (`POST /api/webhooks`) and displays the live **Webhook Delivery Log** showing HTTP response status, attempt count (up to 5 exponential backoff retries), target URL, and timestamp.

---

### 5.12 Metrics Analytics (`/analytics` — `Analytics.jsx`)

Interactive Recharts analytics dashboard with `15m`, `1h`, `6h`, `24h` time window buttons, querying `analytics/traffic`, `analytics/latency`, `services`, and `analytics/errors`:
- **Traffic Distribution by Microservice**: Stacked `AreaChart` plotting per-service request volume (`login-service`, `order-service`, `payment-service`, `inventory-service`, `shipping-service`) over time.
- **Latency Percentiles (P50, P95, P99)**: Multi-series `LineChart` tracking median (`P50` Emerald), tail (`P95` Amber), and extreme (`P99` Red) millisecond latency.
- **Service Error Rate Comparison**: `BarChart` comparing percentage of failed requests across each microservice.
- **Top Exception Signatures**: Ranked summary list of the top 4 error groups and total occurrences.

---

### 5.13 Chaos Lab & Simulator (`/settings` — `Settings.jsx`)

Dedicated engineering test harness page with 3 configuration cards:
1. **Synthetic Traffic Load Generator**: Inputs for `Requests Per Second (RPS)` (1–100, default 20) and `Duration (Seconds)` (5–300, default 30) with **`Start Load Generator`** (`POST /api/test/generate-load`) and **`Stop`** (`POST /api/test/stop-load`) buttons plus live generation badge.
2. **Controlled Failure Scenarios**: Dedicated trigger cards for Scenario 1 (`Payment Gateway Timeout` on `4003`), Scenario 2 (`Inventory Stockout Spike` HTTP 409 on `4004`), Scenario 3 (`Shipping Carrier Outage` HTTP 502 on `4005`), and **`Reset All Microservices to Normal Baseline`** (`POST /api/simulation/reset`).
3. **Statistical Thresholds & Window Settings**: UI inputs displaying the Z-Score trigger threshold (`3.0` default) and sliding window duration (`5` minutes default). *(Runtime engine thresholds are read from `.env` via `shared/config/index.js`.)*

---

### 5.14 OpenTelemetry SDK & Setup Guide (`/setup-guide` — `SetupGuide.jsx`)

Developer onboarding portal for integrating external services into this platform:
- **Kafka & HTTP Ingest Hero Banner**: Highlights Kafka broker (`localhost:9092`) and HTTP ingest endpoint (`localhost:5000/api/logs/ingest`).
- **Interactive Multi-Language Integration Examples**: Tabbed code viewer with one-click copy for **Node.js (KafkaJS)**, **Python (`confluent-kafka`)**, **Java / Spring (`logback-kafka-appender`)**, **HTTP / cURL**, and **Filebeat**.
- **Live Ingestion Tester**: Form allowing any developer to type a custom `service`, `level`, and `message` and click **`Send Test Log from Real Project`**. Dispatches an actual `POST /api/logs/ingest` request with generated `correlationId`, `traceId`, and `spanId`, saves into `memoryStore` + Elasticsearch, and previews the ingested JSON payload in `JsonViewer`.
- **OpenTelemetry Header Propagation Table**: Documents `x-correlation-id`, `x-trace-id`, `x-span-id`, and `x-parent-span-id`.

---

## 6. Core Intelligence & Statistical Engines Deep Dive

### 6.1 Adaptive Baseline for Z-Score & Anti-Contamination

Implemented in [`anomaly-engine/adaptiveBaseline.js`](anomaly-engine/adaptiveBaseline.js) (`AdaptiveBaseline` & `ServiceBaselineManager`):

- **Per-Service, Per-Metric Isolation**: Every `${service}:${metric}` pair maintains independent statistical state (`error_rate`, `latency_avg`, `latency_p95`, `latency_p99`, `rps`) so traffic spikes in `login-service` never distort `payment-service` baselines.
- **Initialization / Cold Start**: Tracks `sampleCount` vs `minSamples` (default `5`). Computes sample mean & sample variance during initialization (`status: 'INITIALIZING'`, `readiness = sampleCount / minSamples`). Once `sampleCount >= minSamples`, switches to `READY` (`readiness = 1.0`).
- **EWMA Adaptation (`alpha = 0.15` default)**:
  $$\mu_t = \mu_{t-1} + \alpha (x_t - \mu_{t-1})$$
  $$\sigma^2_t = (1 - \alpha)\sigma^2_{t-1} + \alpha (x_t - \mu_{t-1})(x_t - \mu_t)$$
  $$\sigma_t = \max\left(\sqrt{\sigma^2_t},\ 0.0001\right)$$
  $$Z = \frac{x_t - \mu_{t-1}}{\sigma_{t-1}}$$
  *(Zero-variance protection clamps standard deviation at `>= 0.0001`, and non-finite inputs `NaN`/`Infinity` are safely rejected.)*
- **Anti-Contamination Freezing State Machine**:
  - When a `READY` baseline observes `|Z| >= freezeThreshold` (`3.0` default), it sets `isFrozen = true`, `status = 'FROZEN'`, records `freezeReason`, and **excludes** the anomalous observation from updating `mean`, `variance`, and `history`.
  - When observations return to normal (`|Z| < 2.0`), it enters `RECOVERING` and increments `recoveryCount`. Only after `recoverySamples` (`3` consecutive normal observations) does it unfreeze back to `READY` and resume EWMA updates.
- **Severity Thresholds**: `|Z| >= 7.0` $\to$ `CRITICAL`, `>= 4.5` $\to$ `HIGH`, `>= 3.0` $\to$ `MEDIUM`, `>= 2.0` $\to$ `LOW`, `< 2.0` $\to$ `NORMAL`.
- **Redis Persistence**: `ServiceBaselineManager.syncToRedis()` / `loadFromRedis()` stores baseline JSON snapshots in Redis hash `adaptive_baselines` (48h TTL).

### 6.2 Failure Propagation Analysis & Root-Cause Ranking

Implemented in [`correlation-engine/propagationAnalyzer.js`](correlation-engine/propagationAnalyzer.js):

- **Dependency Graph Construction (`buildDependencyGraph`)**:
  - Starts with known structural topology edges (`login-service -> order-service`, `order-service -> payment-service`, `order-service -> inventory-service`, `order-service -> shipping-service`).
  - Scans distributed trace logs grouping by `traceId`, links `parentSpanId` service $\to$ child `service`, dynamically discovers additional cross-service edges, and accumulates `callCount`, `errorCount`, and `avgDurationMs`.
- **Causal Inference (`analyzePropagation`)**:
  - Collects unhealthy services from error/slow logs (`statusCode >= 400`, `level === 'ERROR'`, or `durationMs > 800`), live service telemetries, and active anomaly records.
  - Separates the **Origin** (`ORIGIN` — earliest failure timestamp combined with leaf-dependency/downstream topology heuristic and highest observed error/latency impact), **Direct Callers** (`DIRECT_IMPACT` — immediate upstream callers in `upstreamMap`), **Indirect Cascades** (`INDIRECT_IMPACT` — 2nd-hop callers), and **Independent Anomalies** (`INDEPENDENT` — unhealthy services with no causal graph edge to origin).
  - Cross-references shared `traceId` spans across affected services and builds `propagationChain` (`Hop 1` $\to$ `Hop 2` $\to$ `Hop 3`).
  - Ranks confidence (`confidence` `[0.50 – 0.96]`, `evidenceStrength`: `HIGH` / `MEDIUM` / `LOW_UNCERTAIN`) and lists `alternativeExplanations` when multiple services degrade simultaneously.

### 6.3 Multi-Signal Composite Anomaly Detection

Implemented in [`anomaly-engine/multiSignalDetector.js`](anomaly-engine/multiSignalDetector.js):

- **5 Normalized Sub-Scores (`0–100`)**:
  1. `zScore` (default weight `0.35`): Piecewise normalization mapping `|Z|` from `0` up to `100` (`>= 7.0σ -> 90–100`).
  2. `errorRate` (default weight `0.25`): Evaluates excess error rate over expected baseline error rate.
  3. `latency` (default weight `0.20`): Uses P95 or average latency ratio (`effectiveObserved / baselineLatency`, `>= 4x -> 75–100`).
  4. `rps` (default weight `0.10`): Detects both throughput collapse (`observedRps < baselineRps`) and extreme overload surges.
  5. `health` (default weight `0.10`): `CRITICAL -> 95`, `DEGRADED -> 55`, `HEALTHY -> 0`.
- **Correlation Damping & Synergy Boost**:
  - Computes weighted average `compositeScore = ∑(subScore_i * weight_i) / ∑weight_i`.
  - Prevents blind inflation from single metrics while applying a **1.15x synergy boost** (capped at `100`) when **3 or more** distinct signals simultaneously score `>= 40` ("multiple moderate deviations").
- **Severity Classification & Deduplication**:
  - `>= 85` $\to$ `CRITICAL`, `>= 70` $\to$ `HIGH`, `>= 50` $\to$ `MEDIUM` (`isAnomaly = true`), `>= 30` $\to$ `LOW`, `< 30` $\to$ `NORMAL`.
  - In `anomaly-engine/index.js`, `triggerAnomaly()` enforces a 20-second cooldown (`recentAnomalyDedupe`) per `service:metric` key so repeated polling intervals do not flood Kafka or Redis with duplicate alert events.

### 6.4 SHAP-Inspired Heuristic Feature Attribution (`shapExplainer.js`)

Implemented in [`correlation-engine/shapExplainer.js`](correlation-engine/shapExplainer.js):

- Explicitly self-identifies as `attributionMethod: "SHAP_INSPIRED_HEURISTIC"` (`isExactShapley: false`) — a weighted feature-deviation heuristic calibrated over baseline expected risk $\phi_0 = 0.08$ (`f(x) = φ₀ + ∑ φᵢ`) across 6 normalized telemetry features (`downstream_latency`, `error_status_5xx_ratio`, `connection_pool_wait_ms`, `upstream_retry_cascade`, `request_load_surge`, `payload_size_kb`). It is **not** TreeSHAP/KernelSHAP over a trained ML classifier.
- Never falls back to hardcoded synthetic latency values when `useSyntheticDefaults: false`. Pairs `dominantRootCause` with prescriptive remediation playbooks when telemetry evidence is present.

### 6.5 Optional ML Isolation Forest Detector (`mlDetector.js` & `isolation_forest.py`)

Implemented in [`anomaly-engine/mlDetector.js`](anomaly-engine/mlDetector.js) and [`anomaly-engine/ml/isolation_forest.py`](anomaly-engine/ml/isolation_forest.py):

- Optional Python `scikit-learn` (`IsolationForest` + `StandardScaler`) companion detector enabled via `ML_DETECTOR_ENABLED=true` (or toggled cleanly from Settings).
- **Zero Fabricated Training Data**: Collects exclusively live observed feature vectors `[rps, errorRate, avgLatency, p95Latency, zScore]` per service and returns `INSUFFICIENT_DATA` until at least `ML_MIN_TRAINING_SAMPLES` (`20`) genuine observations exist.
- Runs side-by-side (`mlComparison` field on anomalies) and never silently replaces the statistical Adaptive Z-Score or Multi-Signal detectors.

### 6.6 AI Investigation Assistant, Telemetry Sanitizer & Fallback

Implemented in [`api-gateway/investigation/`](api-gateway/investigation/):

- **Telemetry Sanitizer (`sanitizer.js`)**:
  - Redacts database URLs with credentials (`[REDACTED_DATABASE_URL]`), AWS access keys (`[REDACTED_AWS_KEY]`), JWT/Bearer tokens (`Bearer [REDACTED_JWT_TOKEN]`), JSON/query passwords/secrets (`"[REDACTED_SECRET]"`), OpenAI/Gemini API key patterns, credit card numbers, and CVVs.
  - Recursively scrubs credential-named keys (`password`, `secret`, `key`, `token`, `authorization`, `credential`) in nested telemetry objects via `sanitizeTelemetry()`.
  - Fences raw untrusted log text inside `<<<UNTRUSTED_LOG_DATA>>> ... <<<END_UNTRUSTED_LOG_DATA>>>` markers and instructs LLM prompts to treat all log bodies strictly as untrusted data.
- **Provider Abstraction (`providers.js`)**:
  - `GeminiProvider` (**Primary Recommended LLM**): Configured via `AI_PROVIDER=gemini` and `AI_API_KEY` (`AI_MODEL=gemini-2.5-flash` default; sent cleanly via `x-goog-api-key` header, never query URLs). Classifies HTTP `401`/`403`/`404`/`429` and timeouts, falling back cleanly if unreachable.
  - `OpenAIProvider` (**Optional Alternative**): Connects to OpenAI (or compatible `/chat/completions` endpoints via `AI_ENDPOINT`) when `AI_PROVIDER=openai`.
  - `DeterministicFallbackProvider`: Automatic offline fallback whenever `AI_API_KEY` is missing or the LLM request fails. Produces all 13 structured report sections with strict epistemic separation (`Observed Facts`, `Calculated Statistics`, `Hypotheses`, `Recommended Actions`), evidence coverage score, missing evidence notices, and transparent `isFallback: true` attribution—zero credentials required.
- **Orchestrator & MongoDB Persistence (`orchestrator.js` & `models/Investigation.js`)**:
  - Strictly resolves genuine anomalies (returns `HTTP 404` `AnomalyNotFoundError` when an anomaly ID does not exist—never fabricates fake `payment-service` records).
  - Retrieves time-windowed structured logs and OpenTelemetry traces, persists investigations + multi-turn follow-up conversation threads to MongoDB `Investigations` (backed by in-memory cache), and exposes safe configuration metadata via `/api/investigation/config` without leaking keys to the browser.

#### Configuring the Google Gemini API Key Securely
1. Obtain a Gemini API key from Google AI Studio.
2. Open `Intelligent_Log_Analyzer/.env` (never commit `.env` to Git) and set:
   ```ini
   AI_PROVIDER=gemini
   AI_API_KEY=your_gemini_api_key_here
   AI_MODEL=gemini-2.5-flash
   ```
3. Restart `api-gateway` (`node api-gateway/server.js`). On startup, `config.validateConfig()` validates provider readiness without printing secrets, and `/api/investigation/config` displays `Live LLM: Google Gemini (gemini-2.5-flash)`.

---

## 7. Installation, Configuration (`.env`) & Running the Project

### Prerequisites

- **Required**: **Node.js** (v18+ recommended; tested on Node v24) and **npm**
- **Optional (Full Streaming Infrastructure)**:
  - Apache Kafka 3.x (port `9092`) + Java JDK 17+ / Maven (for Kafka Streams in `kafka-streams/`)
  - Elasticsearch 8.x (port `9200`)
  - Redis 7.x / Memurai (port `6379`)
  - MongoDB Community Server 7.x (port `27017`)

### Step 1: Install Dependencies

From `Intelligent_Log_Analyzer\Intelligent_Log_Analyzer`:

```powershell
# 1. Install root + backend workspace dependencies (links @shared/* packages)
npm install

# 2. Install React frontend dependencies
npm --prefix frontend install
```

### Step 2: Configure Environment Variables (`.env`)

Copy `.env.example` to `.env` if you don't already have one:

```powershell
copy .env.example .env
```

All configuration keys defined in [`shared/config/index.js`](shared/config/index.js) and [`.env.example`](.env.example):

| Category | Variable | Default | Description |
|---|---|---|---|
| **Server** | `PORT` | `5000` | API Gateway HTTP port |
| | `NODE_ENV` | `development` | Runtime environment |
| **Stores** | `MONGODB_URI` | `mongodb://localhost:27017/log_intelligence` | MongoDB URI for users, rules & webhooks |
| | `REDIS_URL` | `redis://localhost:6379` | Redis URL for 1m metric buckets & baselines |
| **Kafka** | `KAFKA_BROKERS` | `localhost:9092` | Comma-separated Kafka broker hosts |
| | `KAFKA_CLIENT_ID` | `enterprise-log-platform` | Kafka producer/consumer client ID prefix |
| | `KAFKA_TOPIC_LOGS` | `application-logs` | Topic for raw microservice logs |
| | `KAFKA_TOPIC_ANOMALIES` | `anomaly-events` | Topic for triggered anomalies |
| | `KAFKA_TOPIC_ALERTS` | `alert-events` | Topic for alert events |
| **Elasticsearch** | `ELASTICSEARCH_URL` | `http://localhost:9200` | Elasticsearch node URL |
| | `ELASTICSEARCH_USERNAME` / `PASSWORD` | *(empty)* | Optional basic auth credentials |
| | `ELASTICSEARCH_INDEX` | `application-logs` | Target log index name |
| **Auth** | `JWT_SECRET` | *(placeholder)* | Signing key for JWT login tokens |
| | `JWT_EXPIRES_IN` | `24h` | Token lifetime |
| | `AUTH_REQUIRED_FOR_MUTATIONS` | `true` | Enforce JWT auth & RBAC on write/admin endpoints |
| | `ALLOWED_ORIGINS` | `http://localhost:3001,http://127.0.0.1:3001` | CORS allowlist for browser origins |
| **Z-Score** | `Z_SCORE_THRESHOLD` | `3.0` | Statistical anomaly Z-score threshold |
| | `ANOMALY_WINDOW_MINUTES` | `5` | Correlation lookback window (minutes) |
| | `ANOMALY_MIN_SAMPLE_SIZE` | `5` | Minimum samples before Z-score alerting |
| **Adaptive Baseline** | `BASELINE_WINDOW_SIZE` | `30` | Rolling history cap per metric |
| | `BASELINE_MIN_SAMPLES` | `5` | Minimum observations for `READY` state |
| | `BASELINE_ADAPTATION_RATE` | `0.15` | EWMA smoothing factor ($\alpha$) |
| | `BASELINE_FREEZE_THRESHOLD` | `3.0` | `\|Z\|` threshold that triggers `FROZEN` lock |
| | `BASELINE_RECOVERY_SAMPLES` | `3` | Normal observations required to unfreeze |
| | `BASELINE_UPDATE_INTERVAL_MS` | `3000` | Baseline update cadence |
| **Propagation** | `PROPAGATION_MAX_DEPTH` | `4` | Max DAG traversal hops |
| | `PROPAGATION_TIME_WINDOW_MS` | `300000` | Temporal window (`5m`) for trace linking |
| **Multi-Signal** | `MULTI_SIGNAL_WEIGHT_ZSCORE` | `0.35` | Weight for Adaptive Z-Score signal |
| | `MULTI_SIGNAL_WEIGHT_ERROR_RATE` | `0.25` | Weight for Error Rate signal |
| | `MULTI_SIGNAL_WEIGHT_LATENCY` | `0.20` | Weight for Average/P95 Latency signal |
| | `MULTI_SIGNAL_WEIGHT_RPS` | `0.10` | Weight for Throughput (RPS) shift signal |
| | `MULTI_SIGNAL_WEIGHT_HEALTH` | `0.10` | Weight for Service Health state signal |
| | `MULTI_SIGNAL_CRITICAL_THRESHOLD` | `85.0` | Composite score threshold for `CRITICAL` |
| | `MULTI_SIGNAL_HIGH_THRESHOLD` | `70.0` | Composite score threshold for `HIGH` |
| | `MULTI_SIGNAL_MEDIUM_THRESHOLD` | `50.0` | Composite score threshold for `MEDIUM` / alert |
| | `MULTI_SIGNAL_LOW_THRESHOLD` | `30.0` | Composite score threshold for `LOW` |
| | `MULTI_SIGNAL_DEDUPE_MS` | `20000` | Cooldown window suppressing duplicate alerts |
| **ML Detector** | `ML_DETECTOR_ENABLED` | `false` | Enable optional Python Isolation Forest companion |
| | `ML_CONTAMINATION` | `0.1` | Expected outlier ratio for IsolationForest |
| | `ML_MIN_TRAINING_SAMPLES` | `20` | Min real telemetry samples before training |
| | `ML_MAX_HISTORY` | `200` | Sliding buffer cap per service |
| **AI Assistant** | `AI_PROVIDER` | `gemini` | `gemini` (primary), `openai`, or `deterministic` |
| | `AI_API_KEY` | *(empty)* | Provider secret (never exposed to browser) |
| | `AI_MODEL` | `gemini-2.5-flash` | Model identifier (`gemini-2.5-flash`, `gpt-4o-mini`, etc.) |
| | `AI_ENDPOINT` | *(empty)* | Optional custom endpoint override |
| | `AI_TIMEOUT_MS` | `20000` | HTTP request timeout before fallback |
| | `AI_MAX_LOG_SAMPLES` | `15` | Max logs included in investigation context |
| **OpenTelemetry** | `OTEL_ENABLED` | `true` | Enable Node.js OTel SDK & Express auto-instrumentation |
| | `OTEL_GATEWAY_INGEST_URL` | `http://127.0.0.1:5000/api/traces/ingest` | Local Gateway span bridge URL |
| | `OTEL_EXPORTER_OTLP_ENDPOINT` | *(empty)* | Optional OTLP HTTP collector URL (e.g. Jaeger/OTel Collector) |
| **Webhooks** | `WEBHOOK_MAX_RETRIES` | `5` | Max exponential backoff attempts |
| | `WEBHOOK_INITIAL_BACKOFF_MS` | `1000` | Initial retry delay (1s, 2s, 4s, 8s...) |
| | `WEBHOOK_SECRET` | *(placeholder)* | Default HMAC SHA-256 signing secret |

### Step 3: *(Optional)* Initialize Infrastructure & Elasticsearch

If running full infrastructure locally on Windows:
1. Start Kafka (`.\bin\windows\kafka-server-start.bat .\config\kraft\server.properties`), Elasticsearch (`.\bin\elasticsearch.bat`), Redis (`redis-server`), and MongoDB (`mongod --dbpath C:\data\db`).
2. Initialize Elasticsearch mappings:
   ```powershell
   npm run init:es
   ```
3. *(Optional)* Start the Java Kafka Streams processor:
   ```powershell
   .\kafka-streams\run.bat
   ```

### Step 4: Start the Platform

#### Option A — One-Click Multi-Window Launch (Windows)
```powershell
npm run start:all
# Or directly:
powershell -ExecutionPolicy Bypass -File .\scripts\start-all.ps1
# Or via Command Prompt:
.\scripts\start-all.bat
```
This opens 6 windows: 5 Microservices (`4001–4005`), Log Collector, Anomaly Engine, Alert Service, API Gateway (`5000`), and Frontend (`3001`).

#### Option B — Individual Terminals
```powershell
npm run start:microservices   # Ports 4001-4005
npm run start:gateway         # API Gateway on port 5000
npm run start:frontend        # Vite React Dashboard on http://127.0.0.1:3001
npm run start:collector       # Optional worker (requires Kafka/ES/Redis)
npm run start:anomaly         # Optional worker (requires Redis/Kafka)
npm run start:alert           # Optional worker (requires Redis/Kafka)
```

Open **`http://localhost:3001`** in your browser.

---

## 8. Complete REST API Reference

Verified directly against [`api-gateway/server.js`](api-gateway/server.js):

### Authentication & Health
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/health`, `/api/health` | API Gateway liveness probe (`{ status: "UP" }`) |
| `POST` | `/api/auth/register` | Create MongoDB user & return JWT token |
| `POST` | `/api/auth/login` | Authenticate user & mint JWT (`ADMIN` / `DEVELOPER`) |

### Logs & Distributed Traces
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/logs/ingest` | Ingest single JSON log or array of logs into memoryStore + Elasticsearch |
| `GET` | `/api/logs/search` | Search logs (`service`, `level`, `traceId`, `spanId`, `correlationId`, `orderId`, `userId`, `errorType`, `q`, `from`, `size`, `startTime`, `endTime`) |
| `GET` | `/api/logs/:id` | Retrieve single raw log document by ID |
| `GET` | `/api/logs/trace/:traceId` | Fetch all log records sharing a `traceId` |
| `GET` | `/api/logs/correlation/:correlationId` | Fetch all log records sharing a `correlationId` |
| `GET` | `/api/traces/:traceId` | Reconstruct chronological span waterfall (`spans`, `slowestSpan`, `totalDurationMs`, `hasError`) |
| `GET` | `/api/traces/correlation/:correlationId` | Reconstruct distributed waterfall using a `correlationId` |

### Services & Analytics
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/services` | Live health, RPS, error rate, Avg/P95/P99 latency for all 5 services |
| `GET` | `/api/services/:serviceName` | Detailed service status & top exception counts |
| `GET` | `/api/services/:serviceName/health` | Alias of service health detail |
| `GET` | `/api/analytics/overview` | Cluster-wide KPIs (`totalRequests`, `requestsPerSecond`, `errorRate`, `averageLatencyMs`, `p95LatencyMs`, `activeAlerts`, `activeAnomalies`) |
| `GET` | `/api/analytics/traffic?window=1h` | 1-minute time-series traffic & error buckets |
| `GET` | `/api/analytics/latency` | Time-series `avg`, `p50`, `p95`, `p99` latencies |
| `GET` | `/api/analytics/errors` | Grouped exception signatures with sample message & stack trace |

### Anomalies, Adaptive Baselines & SHAP XAI
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/anomalies` | Recent anomalies enriched with `multiSignal`, `baselineInfo`, `shapTopDriver`, and `solutionTitle` |
| `GET` | `/api/anomalies/multi-signal` | Real-time 5-signal evaluation across every microservice |
| `GET` | `/api/anomalies/:id` | Full correlation evidence, SHAP waterfall, Multi-Signal breakdown, Propagation analysis, and prescriptive solution |
| `GET` | `/api/anomalies/:id/shap` | Dedicated SHAP-inspired heuristic feature attribution & remediation endpoint (`404` if missing) |
| `POST` | `/api/anomalies/:id/remediate` | Apply remediation (**JWT Protected** — `ADMIN` / `DEVELOPER`), mark anomaly `MITIGATED`, reset fault flags |
| `GET` | `/api/baselines` | All adaptive EWMA baselines (`?service=` filter optional), overall readiness & adaptation policy |
| `GET` | `/api/baselines/:service` | All signal baselines for a specific microservice |
| `GET` | `/api/baselines/:service/:metric` | Single baseline snapshot (`error_rate`, `latency_avg`, `latency_p95`, `latency_p99`, `rps`) |
| `POST` | `/api/traces/ingest` | Receive serialized OpenTelemetry spans from instrumented Node.js microservices |
| `GET` | `/api/auth/me` | Return authenticated operator identity (**JWT Protected**) |

### Failure Propagation Analysis
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/propagation/graph` | Static + dynamic trace-inferred microservice dependency DAG (`nodes`, `edges`) |
| `GET` | `/api/propagation/analysis` | Active incident propagation analysis (`?service=`, `?anomalyId=`) with root cause, hops & confidence |
| `GET` | `/api/propagation/analysis/:anomalyId` | Propagation cascade analysis scoped to a specific anomaly ID |

### AI Investigation Assistant
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/investigation/analyze` | Generate or retrieve MongoDB-persisted 13-section incident report (`404` if missing — never fabricated) |
| `POST` | `/api/investigation/query` | Ask a natural-language SRE follow-up question (`{ anomalyId, investigationId, question }`) |
| `GET` | `/api/investigation/config` | Safe AI provider status (`activeProvider`, `displayName`, `model`, `isFallback`, `notice` — no API keys exposed) |
| `GET` | `/api/investigation/history` | List previous investigation sessions from MongoDB & cache |
| `GET` | `/api/investigation/:id` | Retrieve a single persisted investigation and conversation history |

### Alerts, Rules, Webhooks, Settings & Simulation
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/alerts` | List triggered alerts from Redis |
| `GET` | `/api/alerts/:id` | Fetch single alert by ID |
| `PUT` | `/api/alerts/:id/resolve` | Mark alert status `RESOLVED` (**JWT Protected**) |
| `GET` / `POST` | `/api/alerts/rules` | List (`GET`) or create anomaly alert rules (`POST`, **JWT Protected**) |
| `PUT` / `DELETE` | `/api/alerts/rules/:id` | Update (`DEVELOPER`/`ADMIN`) or delete (`ADMIN` only) an alert rule (**JWT Protected**) |
| `GET` / `POST` | `/api/webhooks` | List (`secret` redacted) or register webhook endpoints (`POST`, **JWT Protected**) |
| `DELETE` | `/api/webhooks/:id` | Delete a registered webhook (`ADMIN` only, **JWT Protected**) |
| `POST` | `/api/webhooks/test-receiver` | Built-in HTTP 200 receiver for testing signed webhook payloads |
| `GET` | `/api/webhooks/deliveries` | Delivery attempt logs & received test payloads |
| `GET` / `PUT` | `/api/settings` | Read or persist (`PUT`, **JWT Protected**) statistical/EWMA/ML settings to MongoDB & Redis |
| `POST` | `/api/test/generate-load` | Start background load (`{ requestsPerSecond, duration }`) |
| `POST` | `/api/test/stop-load` | Stop active load generator |
| `POST` | `/api/simulation/payment-timeout` | Toggle payment timeout fault (`{ enabled, errorRate, latencyMs }`) |
| `POST` | `/api/simulation/inventory-stockout` | Toggle inventory HTTP 409 fault (`{ enabled, outOfStockRate }`) |
| `POST` | `/api/simulation/carrier-failure` | Toggle shipping HTTP 502 fault (`{ enabled, carrierFailureRate }`) |
| `POST` | `/api/simulation/reset` | Clear all active chaos faults |
| `GET` | `/api/simulation/status` | Live state of Chaos Lab faults (`activeFaults`) and load generator |

---

## 9. Automated Verification & Test Suites

```powershell
# Run Phase 2-10 verification suite (27 assertions: Gemini/fallback, 404 safety, MongoDB, ML, OTel, Auth/RBAC)
node scripts/test-phase2-10.js

# Run the live E2E pipeline integration script (requires Gateway on :5000 + microservices + frontend)
node scripts/test-e2e-live.js

# Run the 4-feature enhancement suite (38 assertions)
npm run test:enhancements

# Run only the original Z-score & endpoint health script
node scripts/test-pipeline.js

# Smoke-test all live API Gateway endpoints (requires Gateway running on port 5000)
node scripts/verify-endpoints.js

# Build production frontend bundle
npm --prefix frontend run build
```

---

## 10. End-to-End Live Demonstration Walkthrough

1. **Generate Nominal Baseline Traffic**:
   - Open `http://localhost:3001` and click **`Simulate Traffic`** in the top header.
   - Verify on **Cluster Overview** (`/`) and **Metrics Analytics** (`/analytics`) that throughput rises, cluster error rate stays around ~0–2%, and all 5 services remain `HEALTHY`.
2. **Trigger a Cascading Payment Outage**:
   - Click **`Inject Chaos Fault`** in the top header (or **`Payment Timeout Spike`** in the Overview Chaos Deck / `/settings`).
   - Synthetic traffic begins hitting `payment-service` timeouts (`2400ms` latency, HTTP `504` `PaymentGatewayTimeout`).
3. **Inspect Multi-Signal Anomaly & SHAP Attribution**:
   - Click **`View Evidence`** on the Overview Critical Alert Banner (or open `/anomalies` $\to$ **`Evidence & SHAP`**).
   - Inspect the `f(x) = φ₀ + ∑ φᵢ` Shapley waterfall, Multi-Signal Breakdown tab (`/100` score), and Failure Propagation tab.
4. **Explore the Dependency Graph & Trace Waterfall**:
   - Open **Failure Propagation DAG** (`/propagation`) to view the animated dependency edges highlighting `payment-service` as `ROOT CAUSE ORIGIN` alongside downstream propagation hops.
   - Open **Trace Waterfalls** (`/traces`) and select a recent failed trace to view exact span offsets and the **`SLOWEST SPAN`** indicator.
5. **Run AI Incident Investigation**:
   - Click **`AI Investigate`** (or navigate to `/investigation`) to review the structured incident report and click preset questions like *"Which service appears to have failed first?"* or *"How did the failure propagate?"*.
6. **Remediate & Recover**:
   - Click **`Execute Action`** inside `EvidenceModal` (or **`Apply Action`** in `/investigation` / **`Reset All to Healthy`** on `/`) to restore nominal behavior and reset fault flags.

---

## 11. Security & Known Considerations

- **AI Secret Isolation**: `AI_API_KEY` is read exclusively by Node.js in `api-gateway` (`shared/config/index.js`) and sent via `x-goog-api-key` header (never query URLs); it is never bundled or returned to browsers. Log payloads are redacted for DB URLs, JWTs, AWS keys, Gemini/OpenAI tokens, and card numbers before leaving `api-gateway/investigation/sanitizer.js`.
- **Advisory Remediation Safety**: Recommended remediation steps inside AI reports require an explicit operator action and authenticated JWT session.
- **JWT Authentication & RBAC**: `POST /api/auth/login` verifies bcrypt hashes against MongoDB `Users` (seeded with `developer` / `devpassword123` (`DEVELOPER`) and `admin` / `adminpassword123` (`ADMIN`)). Sensitive mutations (`PUT /api/settings`, `POST/PUT/DELETE /api/alerts/rules`, `POST/DELETE /api/webhooks`, `PUT /api/alerts/:id/resolve`, `POST /api/anomalies/:id/remediate`) enforce `authenticate` and `authorize` middleware. Browser CORS is restricted via `ALLOWED_ORIGINS`.
- **AI Provider Scope**: `GeminiProvider` (`gemini-2.5-flash` primary), `OpenAIProvider` (`gpt-4o-mini` alternative), and `DeterministicFallbackProvider` are implemented. Invalid or unset API keys fall back transparently to `DeterministicFallbackProvider` without fabricating AI output.
- **Kafka Streams & Optional Infrastructure**: Java Kafka Streams (`kafka-streams/LogStreamProcessor.java`) runs separately via `.\kafka-streams\run.bat` and requires JDK 17+, Maven, and Kafka (`localhost:9092`). When Redis/Kafka/Elasticsearch are offline locally, the gateway operates on live ingested in-process memory + MongoDB persistence cleanly without fabricating startup traffic or missing anomalies.

---

## License

Licensed under the **ISC License**.
