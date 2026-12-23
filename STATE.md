# COPILOTGEN NEXUS X — Stav produkčního systému

## Architektura a datové vrstvy
- **Frontend & PWA:** React 19, Vite, Tailwind CSS v4 (tmavý a světlý režim `nexus-theme`, WCAG AA kontrast, `prefers-reduced-motion`), globální `ErrorBoundary`, `OfflineBanner` a plná PWA podpora (`vite-plugin-pwa`, Web App Manifest, Service Worker, `PWAInstallButton`).
- **Backend:** Express (`server.ts`) s nativním Node 22 TypeScript strip-types a built-in `node:sqlite` (`DATABASE_PATH` nebo `data/nexus.db` v WAL režimu s cizími klíči).
- **Multi-tenancy, RBAC & Schvalovací fronta:** Pracovní prostory (`workspaces`, `workspace_memberships`, `workspace_active_state`), role `owner | admin | operator | viewer`, jednotná schvalovací fronta (`approval_requests` + `agent_tasks` s `awaiting_approval`).
- **Lokální AI, Ollama Manager a RAG Grounding:** Výchozí `local-engine` funguje bez placeného cloud API klíče napříč chatem, research modulem (se zvýrazněním dotazovaných slov a rozbalením celých bloků), registry agentů i API Hubem V10. Obsahuje UI správce pro Ollama/vLLM (`/api/ai/ollama/probe` a `/api/ai/ollama/preferences`) s ochranou proti SSRF.
- **RL-Thinking-Superinteligence:** Perzistentní kontextová Q-tabulka (`rl_policy_state`, `rl_feedback_events`) s 5 strategiemi (`fast_local`, `rag_grounded`, `reflective_critique`, `deep_reasoning`, `sandbox_verified`) propojená s Chatem, Správou agentů a API Hubem V10.
- **Live diagnostika & Auditní log:** Živé protokolové testy SQLite WAL, SMTP, JWT HS256 a WebSocket Duplex (`GET /api/diagnostics/live`) + persistentní `audit_logs` s filtrováním a CSV/JSON exportem.
- **SMTP OTP a účty:** Nativní pure-Node SMTP klient (`server/smtp.ts`, SSL 465 / STARTTLS 587, CRLF sanitizace, dot-stuffing), export a import zálohy (`nexus-workspace-backup/v1` bez tajných hašů) a trvalé kaskádové smazání účtu (`DELETE /api/account` s potvrzením `SMAZAT`).
- **AI Agent, Diff & Sandbox:** Trvalá fronta úloh (`agent_tasks`) s vizuálním DAG plánovačem, oponentním QA verifikátorem, interaktivním LCS Diff editorem v Code Copilotu a izolovaným spouštěčem `Node --permission --disallow-code-generation-from-strings`.

## Produkční hardening
- Vypnutá hlavička `x-powered-by`, bezpečnostní hlavičky včetně produkční CSP.
- Globální sliding-window rate-limiter pro `/api` (`240 req/min/IP`, vyjma `/api/health` a `/api/ready`).
- Health/Readiness endpointy (`/api/health`, `/api/ready`) a graceful shutdown (`SIGTERM`/`SIGINT`) pro WebSocket hub, HTTP server i SQLite.
- CI/CD a kontejnerizace: `Dockerfile`, `docker-compose.yml` (včetně volitelného profilu `llm` pro Ollama), `.github/workflows/ci.yml` a kompletní `.env.example`.

## Databázové tabulky (`server/db.ts`)
- `users`, `otp_tokens`, `sessions`
- `workspaces`, `workspace_memberships`, `workspace_active_state`, `approval_requests`
- `user_ai_settings`, `audit_logs`
- `threads`, `messages`, `runs`
- `research_sessions`, `policy_approvals`, `studio_projects`
- `workspace_docs`, `doc_chunks`
- `agent_tasks`, `installed_agents`, `agent_executions`
- `jwt_refresh_tokens`, `api_tokens`, `duplex_events`
- `rl_policy_state`, `rl_feedback_events`

## 12 modulů aplikace
1. `chat`: Chat a model router (SSE stream + Ollama/vLLM správce + RL hodnocení)
2. `agents`: Správa agentů (registr, SHA-256, RL doporučení strategie, sebereflexní běh, sandbox)
3. `apihub`: API Hub V10 (OpenAPI 3.1.0, živé SSE streamování, WS duplex, JWT rotace, scoped tokeny, MCP JSON-RPC 2.0, OSINT nástroje, FastAPI ZIP export)
4. `script`: Scénář a monetizace
5. `shots`: Studio záběrů
6. `code`: Copilot pro kód (interaktivní LCS Diff, bezpečná oprava, .diff export, targetovatelný sandbox)
7. `pipeline`: Pipeline Titan Core (vizuální DAG tok kroků a fronta úloh)
8. `research`: Super vyhledávání a znalostní báze (RAG se zvýrazněním citací a rozbalením celých bloků)
9. `wireguard`: WireGuard tunel
10. `policy`: Policy Bundle
11. `lan`: LAN Recon a RL Brain
12. `metrics`: Metriky a výkonnost (+ Live diagnostika a Jednotný auditní log)

## Ověření a spuštění
- Vývoj: `npm run dev`
- Kontrola typů: `npm run lint`
- Testy: `npm test`
- Produkční build a start: `npm run build && NODE_ENV=production node server.ts`
- Docker Compose: `docker compose up -d --build`
