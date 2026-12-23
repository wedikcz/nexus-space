# COPILOTGEN NEXUS X - High-Level Technical Architecture

## 1. System Vision & Product Scope

**COPILOTGEN NEXUS X** is an executive, multi-modular AI workspace combining a multi-mode model router, a NotebookLM-style grounded research and knowledge engine, an autonomous Plan-and-Verify AI Agent with isolated code execution, content/production studios, local-only WireGuard cryptography, a 12-domain AI Governance Policy Bundle, and a defensive passive LAN Recon engine backed by an offline 45-state Reinforcement Learning (Q-learning) Brain.

The architecture enforces three non-negotiable invariants:
1. **Zero Client Secrets:** All paid/server AI credentials, OAuth/session secrets, and database credentials stay strictly on the server.
2. **Human-in-the-Loop Autonomy Ceilings:** Sensitive actions (code execution, network remediation plans, governance sign-offs) are capped at `Plan` or require explicit human confirmation.
3. **Verifiable Grounding:** Citations, web URLs, and policy completeness metrics are derived deterministically from real tool outputs and data, never fabricated.

---

## 2. Scalable Target Tech Stack

### 2.1 Edge & Frontend Presentation Tier
- **Framework:** Next.js 15+ (App Router, React 19, TypeScript `strict: true`) for SSR shell, streaming RSC boundaries, and Edge middleware, or Vite + React 19 SPA for single-origin containerized deployments.
- **Design System:** Tailwind CSS v4 with semantic CSS variables (`--bg-canvas`, `--bg-surface`, `--accent`, `--warn`), dual dark/light themes (`nexus-theme`), `Outfit` + `Plus Jakarta Sans` + `JetBrains Mono` (`tabular-nums`), full WCAG AA contrast, and `prefers-reduced-motion` compliance.
- **Client-Only Security Modules:** WebCrypto / Curve25519 (`tweetnacl`) keypair generation and QR rendering (`qrcode`) for WireGuard configs so private keys never cross the network.

### 2.2 API Gateway & Application Core
- **Primary AI & Agent Orchestration Service:** Python 3.12 + **FastAPI** (AsyncIO, Pydantic v2 strict schemas, SSE streaming responses, dependency-injected tenant context).
- **Real-Time BFF / Session Edge:** Node.js 22 / TypeScript (Express or Next.js Route Handlers) handling cookie/Bearer session termination, CSRF origin checks, attachment size/MIME validation, and SSE stream proxying.
- **Inter-Service Contract:** Typed REST + Server-Sent Events (SSE) for streaming token deltas, trace telemetry, and agent step transitions; gRPC/HTTP2 internally between BFF and FastAPI AI workers.

### 2.3 Data, Knowledge & Queue Infrastructure
- **Primary Relational + Vector Store:** **PostgreSQL 17** with:
  - **Row-Level Security (RLS)** isolating every tenant/user row (`user_id = current_setting('app.user_id')::uuid`).
  - **pgvector** (HNSW indexes on `gemini-embedding-2` 1536/3072-d vectors) + **pg_trgm / tsvector** (BM25-style lexical search) for hybrid NotebookLM-grade retrieval.
- **Cache, Rate Limiting & Ephemeral Locks:** **Redis 7** (sliding-window OTP/API rate limits, semantic prompt cache, worker lease heartbeats).
- **Durable Task Queue & Workflows:** **Temporal** (or **BullMQ / ARQ** over Redis for lighter deployments) managing long-running Agent DAGs, exponential backoff retries, pause-for-human-approval signals, and dead-letter queues.
- **Blob & Artifact Storage:** S3-compatible object store (GCS / AWS S3 / MinIO) with KMS server-side encryption, private-by-default ACLs, and short-lived signed upload/download URLs (max 10 MB per attachment).

### 2.4 AI Infrastructure & Model Router
- **SDK:** Server-side `@google/genai` (Node) / `google-genai` (Python) with centralized `MODEL_ROUTER_CONFIG`:
  - `FAST` -> `gemini-4-hydrogen` (`ThinkingLevel.LOW`)
  - `DOCS` -> `gemini-4-hydrogen` (`ThinkingLevel.MEDIUM`) + Grounded NotebookLM retrieval / `googleSearch`
  - `CODE` -> `gemini-4-neon` / `gemini-4-hydrogen` (`ThinkingLevel.MEDIUM`)
  - `REASONING` -> `gemini-4-carbon` / `gemini-4-hydrogen` (`ThinkingLevel.HIGH`)
  - `EMBEDDINGS` -> `gemini-embedding-2`
  - `CLASSIFY / POLICY` -> `gemini-decision-1` (calibrated rubric scoring & guardrail triage)
- **Resilience:** Model fallback chain (`gemini-4-hydrogen` -> `gemini-3.1-flash-lite`), circuit breakers on 429/5xx upstream errors, and server-enforced daily token/request quotas.

### 2.5 Observability & DevOps
- **Telemetry:** OpenTelemetry traces (`trace_id` propagated from UI Trace Rail to FastAPI/Gemini calls), structured JSON logs with automatic PII/secret redaction (never logging OTPs, API keys, full emails, or WireGuard private keys).
- **Deployment:** Multi-stage rootless Docker containers, Kubernetes / Cloud Run autoscaling, Terraform IaC, automated CI/CD gates (`tsc --noEmit`, `node:test` / `pytest`, container vulnerability scan, zero-downtime rolling deploys).

---

## 3. Multi-Modular System Design

```
+-----------------------------------------------------------------------------------+
|                        CLIENT SHELL (Next.js / React 19)                          |
|  Auth (OTP/Passkeys) | Executive Menu (Cmd+K) | Smart Menu | Trace Rail | Help    |
+------+---------+----------+----------+----------+----------+----------+-----------+
       |         |          |          |          |          |          |
       v         v          v          v          v          v          v
   [Chat &   [NotebookLM  [Agent &   [Code     [Script &   [WireGuard [LAN Recon
    Router]   Research]   Pipeline]  Copilot]   Shots]      Local]    & RL Brain]
       |         |          |          |          |            |          |
       +---------+----------+----------+----------+            |          |
                            |  HTTPS / SSE / Bearer+Cookie     | (Local   | (Local/
                            v                                  | Browser) | Passive)
+-----------------------------------------------------------------------------------+
|                     BFF / API GATEWAY (Auth, Rate Limit, RLS)                     |
+------------------------+---------------------------------+------------------------+
                         |                                 |
                         v                                 v
+----------------------------------------+   +--------------------------------------+
|     FASTAPI AI & AGENT CORE            |   |    ISOLATED SANDBOX POOL             |
| - Guardrail Classifier                 |   | - Firecracker MicroVM / gVisor       |
| - Hybrid RAG (pgvector + BM25)         |   | - --network=none (Zero Egress)       |
| - Gemini 4 Model Router & Grounding    |   | - Read-only rootfs, cap-drop=ALL     |
| - Task Queue Producer / Worker         |   | - Hard CPU/RAM/WallTime Ceilings     |
+--------------------+-------------------+   +--------------------------------------+
                     |
                     v
+-----------------------------------------------------------------------------------+
|         POSTGRESQL 17 (RLS + pgvector)  |  REDIS 7 (Queue/Limits)  |  S3 BLOBS    |
+-----------------------------------------------------------------------------------+
```

### Module Breakdown
1. **Chat & Model Router:** Multi-turn streaming SSE workspace with attachment ingestion (PDF, images, structured text up to 10 MB), system prompt registry, Web Speech API dictation, and per-run Trace Rail (model, latency, tokens, estimated cost, safety flags, sources).
2. **NotebookLM-Grade Grounded Workspace & Super Search:** Dual-mode engine combining live `googleSearch` grounding with private workspace document ingestion (semantic chunking, `gemini-embedding-2` + BM25 hybrid retrieval, inline `[docId#chunkId]` citations, strict fact-vs-interpretation separation, and text-only fallback).
3. **Autonomous AI Agent & Pipeline Titan Core:** DAG-based planner, executor, and adversarial verifier backed by the durable `AgentTaskQueue` (reference contract in `src/domain/agentCore.ts`). Executes only verified tools and real pipeline stages.
4. **Code Copilot & Sandbox Runner:** Explains code, detects OWASP vulnerabilities, generates unit tests, and produces diff proposals labeled as unapplied drafts. Execution happens only on explicit approval inside the zero-egress sandbox.
5. **Script & Monetization + Shot Studio:** Structured short/long-form video scripting (timed blocks, hook synthesis, originality risk check, fact/opinion separation) and storyboard shot planning with server persistence and Markdown export.
6. **WireGuard Tunnel Configurator:** Pure client-side Curve25519 key generation and CIDR/endpoint validation producing `.conf` downloads and local QR codes with zero server transmission of private keys.
7. **Policy Bundle (AI Governance):** 12 domains, 60 rules, 48 verifiable controls, 4 operational appendices, dynamically computed completeness, Markdown/JSON export, and 4-role internal self-assessment workflow.
8. **Defensive LAN Recon & Offline RL Brain:** Passive-only analyzer accepting JSON, CSV, and Nmap text exclusively for RFC 1918 and loopback ranges, rejecting public CIDRs, enforcing `Plan` max autonomy, and pairing findings with a 45-state offline Q-learning model (`nexus-lan-rl`).

---

## 4. Core Logic: AI Agent Module

### 4.1 Task Queue Interface (`AgentTaskQueue`)
Defined canonically in `src/domain/agentCore.ts`:
- **Idempotent Enqueue:** Accepts `idempotencyKey`, `workspaceId`, `userId`, `goal`, `mode`, `autonomyLevel`, `maxBudgetTokens`, and `timeoutMs`.
- **Worker Lease & Heartbeat:** Workers claim queued tasks via `claimNext(workerId, leaseMs)` using atomic `FOR UPDATE SKIP LOCKED` (PostgreSQL) or Redis streams, renewing ownership via `heartbeat`.
- **State Machine:** `queued -> planning -> awaiting_approval -> running -> verifying -> completed | failed | cancelled | dead_letter`.
- **Bounded Exponential Backoff:** Transient upstream failures invoke `requeueWithBackoff` (`computeRetryDelayMs`: `1s, 2s, 4s ...` capped at `60s`), escalating to `moveToDeadLetter` after `maxRetries`.

### 4.2 LLM Interaction Prompt Architecture
1. **Untrusted Data Fencing (`wrapUntrustedContext`):** All user files, web snippets, and retrieved chunks are wrapped in `<untrusted_source id="...">...</untrusted_source>` with nested closing tags stripped to neutralize indirect prompt injection.
2. **Planner Prompt (`buildPlannerPrompt`):** Constrains tool visibility by `autonomyLevel`, enforces DAG step dependencies, requires `[docId#chunkId]` attribution, and outputs strict JSON schema.
3. **Step Execution Prompt (`buildStepExecutionPrompt`):** Scopes context strictly to parent step outputs and relevant chunks, explicitly instructing the model to report missing evidence rather than guessing.
4. **Adversarial Verifier Prompt (`buildVerifierPrompt`):** Audits step outputs and sandbox execution telemetry for ungrounded claims, security regressions, or secret leakage before surfacing the final result.

### 4.3 Secure Sandbox Execution Mechanism
Defined in `src/domain/agentCore.ts` (`SandboxExecutionRequest`, `SandboxRunner`, `validateSandboxRequest`):
- **Pre-Flight Policy Gate:** Rejects any execution lacking `approvedByHuman: true`, enforces `networkPolicy: 'deny_all'`, checks virtual file paths against traversal (`..`, leading `/`, null bytes), blocks cloud metadata/socket probes (`169.254.169.254`, `docker.sock`), and clamps resources to `HARD_SANDBOX_CEILING` (max 1 vCPU, 512 MB RAM, 64 MB tmpfs disk, 30 s wall time, 16 PIDs, 256 KB stdout/stderr).
- **Runtime Isolation Layer:** Executes inside an ephemeral **Firecracker microVM** or **gVisor (`runsc`) rootless container** with:
  - `--network=none` (no virtual NIC / zero egress or LAN access)
  - `--read-only` root filesystem + ephemeral size-limited `/tmp`
  - `--cap-drop=ALL`, `--security-opt=no-new-privileges`, strict `seccomp` syscall allowlist
  - Non-root ephemeral UID (`65534:65534`), destroyed immediately after capturing exit code, stdout/stderr, and SHA-256 hashed output artifacts.

### 4.4 Agent Registry & Self-Reflective Orchestration Layer
Defined canonically in `src/domain/agentRegistry.ts` and persisted via `server/agentRegistryService.ts`:
- **Allowlisted Catalog (`AGENT_REGISTRY_CATALOG`):** Ships six curated agents (`nexus-self-reflect`, `nexus-code-synth`, `nexus-architect`, `nexus-red-team`, `nexus-rag-analyst`, `nexus-devops-guard`) with deterministic ID validation (`isValidAgentId`), declared routing modes (`REASONING`, `CODE`, `DOCS`), and hard autonomy ceilings (`plan_only`, `human_approved`).
- **Pull, Integrity & Portable Export:** Agents are never fetched from arbitrary remote URLs. Server-side pulls validate the allowlisted ID, persist installation state in `installed_agents`, compute a canonical **SHA-256** digest via `node:crypto` on pull and export (`GET /api/agents/registry/:id/download` returning `X-Agent-SHA256` and `nexus-agent-manifest/v1` JSON), and allow per-user enable/pause toggles, custom operator notes, and uninstall.
- **Self-Reflective Execution Loop (`POST /api/agents/registry/:id/run`):**
  1. Applies guardrail validation, quota enforcement (`consumeUserQuota`), and autonomy ceiling clamping (`clampAutonomyToCeiling`).
  2. Optionally retrieves grounded workspace document chunks wrapped in `wrapUntrustedContext`.
  3. Runs a three-phase loop (`Draft -> Adversarial Critique -> Refined Final`) through `generateWithFallback`, storing every phase, extracted TypeScript artifact, token usage, latency, and model in `agent_executions` and `runs`.
  4. Optional sandbox verification (`POST /api/agents/executions/:id/sandbox`) delegates strictly to `runCodeSandboxVerification` with explicit human approval (`approvedByHuman: true`) and `deny_all` networking.

---

## 5. Security Protocols & Threat Controls

- **Authentication & Sessions:** Passwordless email OTP (15-min TTL, HMAC-SHA256 hashed, max 5 attempts, per-IP and per-email rate limits) or OIDC/Passkeys; session tokens delivered via `HttpOnly; Secure; SameSite=None; Partitioned` cookies plus in-memory `Authorization: Bearer` with Origin/header CSRF checks on mutations.
- **Data Isolation:** Every SQL query is parameterized and scoped to `user_id`; PostgreSQL RLS provides defense-in-depth at the database engine layer.
- **Input & Output Hardening:** Strict size/MIME checks on uploads, XSS-safe React text rendering (zero raw HTML injection), SSRF IP filtering blocking private/loopback/metadata ranges on any server fetch, and response security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`).
- **Auditability:** Append-only `runs` and `audit_events` tables record model, latency, token usage, and guardrail flags without storing plaintext secrets or PII payloads.
