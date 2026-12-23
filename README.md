# COPILOTGEN NEXUS X

Produkční pracovní prostor se 12 integrovanými moduly, lokálně orientovaným AI směrováním (bez nutnosti placeného cloud API klíče), adaptivní politikou **RL-Thinking-Superinteligence**, full-duplex WebSocket/SSE rozhraním **API Hub V10**, registrem agentů se SHA-256 kontrolou manifestů, obrannou analýzou sítě s **MITRE ATLAS** maticí a izolovaným sandboxem.

> **Úplný návod pro začátečníky i pokročilé operátory:** Podrobné postupy krok za krokem pro všech 12 modulů, slovníček pojmů (OTP, JWT, SSE, RL-Thinking, MITRE ATLAS), kontrolní seznam rychlého startu a příručku nastavení Ollama / SMTP / Dockeru najdete v souboru **[PRUVODCE.md](./PRUVODCE.md)**.

## Rychlé spuštění (lokálně)

```bash
cp .env.example .env
npm ci
npm run dev
```

Aplikace běží na `http://localhost:3000`. Po přihlášení můžete v liště pod hlavičkou přepínat mezi režimem **Začátečník** (srozumitelná vysvětlení) a **Operátor** (technické detaily) nebo spustit interaktivní **Prohlídku pro nové uživatele** přes tlačítko **Nápověda**.

## Testy, kontrola typů a produkční build

```bash
npm run lint
npm test
npm run build
NODE_ENV=production node server.ts
```

## Produkční spuštění přes Docker Compose

```bash
cp .env.example .env
docker compose up -d --build
```

Pro volitelný self-hosted model přes Ollama:

```bash
docker compose --profile llm up -d --build
```

V souboru `.env` nastavte `AI_DEFAULT_BACKEND=self-hosted` a `LOCAL_AI_BASE_URL=http://ollama:11434/v1`.

## Bezpečnost a provozní pojistky

- **Přihlašování a SMTP OTP:** Passwordless OTP kód (HMAC-SHA256 hash, omezený počet pokusů). Při nastavení `SMTP_HOST` se kód odesílá přes nativní pure-Node SMTP adaptér (SSL/STARTTLS, ochrana proti CRLF injekci).
- **Multi-tenant prostory, RBAC a Schvalovací fronta:** Týmové pracovní prostory s rolemi `owner | admin | operator | viewer`, jednotným řízením schvalování `T1–T4` (kritické `T4` vyžaduje `admin`/`owner`) a přepínačem v hlavičce i postranním panelu.
- **Správce Ollama / vLLM modelů v UI:** Test připojení na `/api/tags` a `/v1/models` s ochranou proti SSRF, výběrem nalezených modelů a per-user profilem uloženým v SQLite.
- **Copilot Diff Sandbox & Pipeline DAG:** Interaktivní LCS porovnání kódu před a po, bezpečná oprava, stažení `.diff`, ověření původní nebo opravené verze v `Node --permission` sandboxu a vizuální DAG graf kroků v Pipeline.
- **Live diagnostika, Audit log a PWA:** Protokolové sondy pro SQLite WAL, SMTP, JWT HS256 a WebSocket Duplex v modulu *Metriky*, nezměnitelný bezpečnostní auditní log s exportem CSV/JSON a instalovatelná PWA aplikace s vlastními ikonami a Service Workerem.
- **JWT a scopované tokeny:** Vlastní HS256 JWT tokeny s rotací refresh tokenů, detekcí opakovaného použití a interní scopované tokeny (`nx_...`).
- **Ochrana serveru:** Bezpečnostní HTTP hlavičky (CSP v produkci, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy), sliding-window rate-limiting pro `/api`, CSRF ochrana na cookie mutacích a graceful shutdown (`SIGTERM`/`SIGINT`).
- **Záloha a správa účtu:** Export/import pracovního prostoru ve formátu `nexus-workspace-backup/v1` (bez tajných hašů tokenů) a trvalé kaskádové smazání účtu po potvrzení `SMAZAT`.
- **Health a Readiness:** `/api/health` (stav služeb a SMTP/AI konfigurace) a `/api/ready` (SQLite kontrola připravenosti).
