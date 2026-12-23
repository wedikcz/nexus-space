# Průvodce COPILOTGEN NEXUS X pro začátečníky i operátory

Vítejte v kompletním průvodci pracovním prostorem **COPILOTGEN NEXUS X**. Tento dokument je navržen tak, aby mu rozuměl i úplný začátečník bez předchozích zkušeností s terminálem nebo umělou inteligencí, a zároveň aby v sekcích **Pro pokročilé operátory** nabídl přesné technické parametry, koncové body API a bezpečnostní postupy.

---

## 1. Rychlý start pro začátečníky (Kontrolní seznam)

Chcete-li aplikaci hned bezpečně vyzkoušet, projděte si těchto 5 kroků (stejný interaktivní seznam najdete také v aplikaci pod tlačítkem **Nápověda** vpravo nahoře):

- [ ] **1. Přihlášení bez hesla (OTP):** Zadejte svůj e-mail. V lokálním vývojovém režimu se jednorázový 6místný kód zobrazí přímo na obrazovce; při nastavení SMTP přijde e-mailem.
- [ ] **2. Přepnutí úrovně výkladu:** Hned pod horní lištou si zvolte režim **Začátečník** (lidská vysvětlení krok za krokem) nebo **Operátor** (technické detaily a API).
- [ ] **3. První konverzace a hodnocení (+1 / -1):** Napište v modulu *Chat a router* svůj první dotaz a odpověď ohodnoťte tlačítkem `+1` nebo `-1`. Učíte tím systém **RL-Thinking**, jaký styl vám vyhovuje.
- [ ] **4. Stažení a spuštění prvního agenta:** Otevřete *Správa agentů*, stáhněte *Sebereflexního orchestrátora*, klikněte na **Použít optimální heuristiku** a spusťte ukázkovou úlohu.
- [ ] **5. Měření sítě a záloha dat:** V modulu *LAN Recon a RL Brain* vyzkoušejte **Test latence a packet-loss** a dole vlevo pod tlačítkem **Účet** si stáhněte bezpečnou zálohu pracovního prostoru.

---

## 2. Návody krok za krokem pro všech 12 modulů

### 01. Chat a router
- **Pro začátečníky:** Hlavní okno pro povídání s AI. Nahoře nebo nad textovým polem vyberete profil: `FAST` (rychlá stručná odpověď), `DOCS` (práce s nahranými dokumenty), `CODE` (psaní programů), `REASONING` (hlubší přemýšlení). Po odeslání vidíte odpověď živě po slovech.
- **Kroky:**
  1. Vyberte profil podle typu úkolu.
  2. Napište otázku a stiskněte `Enter`.
  3. Kliknutím na `+1` / `-1` u odpovědi upravíte budoucí chování doporučovače RL-Thinking.
- **Pro pokročilé operátory:** Využívá serverový `POST /api/chat/stream` (SSE) nad výchozím `local-engine` nebo self-hosted Ollama/vLLM. Vstup i výstup procházejí deterministickými `guardrails`. Panel **Trace běhu** vpravo ukazuje model, RTT latenci, vstupní/výstupní tokeny a případné zdroje.

### 02. Správa agentů (+ RL-Thinking-Superinteligence heuristika)
- **Pro začátečníky:** Místo jednoho obecného chatu zde máte specializované pomocníky (na kód, architekturu, bezpečnost nebo dokumenty). Navíc každý agent umí sám sebe zkontrolovat (smyčka *Návrh -> Kritika -> Finální verze*).
- **Kroky:**
  1. V horním panelu **RL-THINKING-SUPERINTELIGENCE heuristika** klikněte na **Použít optimální heuristiku**.
  2. Vyberte agenta a klikněte na **Stáhnout agenta**.
  3. Vyplňte zadání (nebo klikněte na **Vyplnit ukázkové zadání**) a stiskněte **Spustit agenta**.
- **Pro pokročilé operátory:** Manifesty jsou chráněny SHA-256 kontrolou integrity a stropem autonomie (`human_approved` / `plan_only`). Panel RL heuristiky živě počítá Softmax pravděpodobnosti z perzistentní SQLite Q-tabulky (`GET /api/rl/state`) a dovoluje ladit teplotu a zobrazit matici 12 stavů. Vygenerovaný TypeScript kód lze izolovaně ověřit v sandboxu (`node --permission` bez sítě) až po zaškrtnutí souhlasu člověkem.

### 03. API Hub V10
- **Pro začátečníky:** Propojení této aplikace s jinými programy nebo vlastními skripty. Pokud s API začínáte, nemusíte nic psát ručně — aplikace vám sama vygeneruje hotový kód pro Python, TypeScript i terminál (cURL).
- **Kroky:**
  1. Vytvořte nový přístupový token v horní části.
  2. Vyberte endpoint ze seznamu vlevo (např. `/api/v10/rl/state` nebo `/api/v10/router/stream`).
  3. Klikněte na **Odeslat živý dotaz** a vyberte záložku s ukázkou kódu (`cURL`, `TypeScript`, `Python`).
- **Pro pokročilé operátory:** Kompletní OpenAPI 3.1 explorer, vlastní HS256 JWT + refresh rotace s detekcí znovupoužití, interní scoped tokeny (`nx_...`), živá SSE konzole, full-duplex WebSocket (`/ws/v10/duplex`), MCP JSON-RPC nástroje a export kompletního Python FastAPI V10 balíčku v ZIPu (včetně Dockerfile a testů).

### 04. Scénář a monetizace
- **Pro začátečníky:** Vytvoří strukturovaný scénář pro video, podcast nebo školení a rovnou navrhne, jak obsah rozdělit na kapitoly a nabídnout posluchačům.
- **Kroky:**
  1. Zadejte téma, publikum a přibližnou délku.
  2. Spusťte návrh a prohlédněte si úvodní hook, hlavní bloky i závěr.
  3. Výsledek uložte nebo zkopírujte pro další zpracování.
- **Pro pokročilé operátory:** Generuje časované bloky s kontrolou tónu a ukládá projektový stav do SQLite databáze vlastněné konkrétním uživatelem.

### 05. Studio záběrů
- **Pro začátečníky:** Přepíše myšlenku nebo scénář na seznam konkrétních filmových záběrů (co je v obraze, z jakého úhlu zabírá kamera a jaké je osvětlení).
- **Kroky:**
  1. Popište scénu nebo vložte krátký text ze Scénáře.
  2. Zvolte požadovaný styl a spuštění.
  3. Použijte vygenerovanou tabulku záběrů při natáčení nebo tvorbě grafiky.
- **Pro pokročilé operátory:** Deterministický storyboard rozklad na sekvence, ohniskové vzdálenosti, pohyb kamery a přechody, perzistovaný v tabulce projektů.

### 06. Copilot pro kód
- **Pro začátečníky:** Chytrý pomocník pro psaní a vysvětlení programového kódu. Vysvětlí chyby a navrhne bezpečné řešení bez toho, aby sám něco rozbil na vašem počítači.
- **Kroky:**
  1. Popište funkci nebo vložte úryvek kódu ke kontrole.
  2. Prostudujte navržené řešení i vysvětlení jednotlivých řádků.
  3. Zkopírujte hotový kód tlačítkem do svého editoru.
- **Pro pokročilé operátory:** Zaměřuje se na striktní TypeScript/Python, validaci vstupů a prevenci OWASP Top 10. Nikdy neprovádí neautorizované zápisy mimo explicitní akci operátora.

### 07. Pipeline Titan Core
- **Pro začátečníky:** Pokud máte složitý úkol, který má více kroků (nejdřív vymyslet plán, pak zkontrolovat rizika a nakonec napsat výsledek), tento modul to rozdělí za vás.
- **Kroky:**
  1. Zadejte hlavní cíl projektu.
  2. Spusťte pipeline a sledujte postup jednotlivých kroků.
  3. Výslednou zprávu si zkontrolujte v Trace panelu vpravo.
- **Pro pokročilé operátory:** Vícestupňová deterministická orchestrace bez falešných časovačů; každý krok měří reálný čas zpracování a spotřebu tokenů.

### 08. Super vyhledávání
- **Pro začátečníky:** Modul zaměřený na práci s ověřenými fakty a vlastními dokumenty. Jasně oddělí to, co je opravdu napsáno v podkladech, od toho, co AI jen odhaduje.
- **Kroky:**
  1. Nahrajte nebo vložte podkladový text do znalostní báze.
  2. Položte konkrétní otázku k dokumentu.
  3. V Trace panelu zkontrolujte přesné citace zdrojů.
- **Pro pokročilé operátory:** RAG vyhledávání s XML fencingem nedůvěryhodného obsahu (`wrapUntrustedContext`) proti nepřímé prompt injection a s přesnými odkazy `[docId#chunkId]`.

### 09. WireGuard tunel
- **Pro začátečníky:** Vytvoří bezpečné propojení (VPN) mezi vaším notebookem a domácím nebo firemním serverem. Soukromé klíče vznikají jen u vás v prohlížeči a nikam se neposílají.
- **Kroky:**
  1. Vyplňte název zařízení a interní adresu (např. `10.8.0.2/24`).
  2. Klikněte na vygenerování klíčů a konfigurace.
  3. Stáhněte soubor `.conf` a vložte jej do oficiální aplikace WireGuard.
- **Pro pokročilé operátory:** Klientský Curve25519 generátor bez serverového logování privátních klíčů, kontrola soukromých CIDR a podpora PresharedKey + doporučeného `MTU = 1420`.

### 10. Policy Bundle
- **Pro začátečníky:** Hotová knihovna firemních a bezpečnostních pravidel (hesla, zálohy, práce s AI). Pomůže vám mít pořádek v pravidlech bez psaní dokumentů z nuly.
- **Kroky:**
  1. Projděte si seznam 12 oblastí nebo použijte vyhledávání.
  2. Rozklikněte jednotlivé kontroly pro detailní doporučení.
  3. Stáhněte celý balíček ve formátu Markdown nebo JSON.
- **Pro pokročilé operátory:** Obsahuje 12 politik, 60 pravidel, 48 kontrol a 4 přílohy se 100% kontrolou úplnosti pro interní audity a governance.

### 11. LAN Recon a RL Brain
- **Pro začátečníky:** Bezpečný nástroj na kontrolu domácí či firemní sítě ve 4 přehledných záložkách:
  1. *Inventura LAN a RL Brain:* Vložíte seznam svých zařízení (např. z routeru nebo Nmapu), zaškrtnete souhlas a program ukáže, co je otevřené zbytečně (např. nešifrovaný Telnet nebo databáze).
  2. *Test latence a packet-loss:* Kliknete na **Spustit real-time test** a během pár vteřin vidíte graf rychlosti odezvy, kolísání (jitter) a ztrátu paketů.
  3. *Dovednost IP audit a zrychlení LAN:* Zadáte rozsah své sítě (např. `192.168.1.0/24`), uvidíte rozpis adres a dostanete konkrétní návod, jak síť zrychlit (Wi-Fi, WireGuard, Ethernet).
  4. *MITRE ATLAS matice:* Přehledná tabulka ukazující v procentech, jak dobře je vaše AI a síť chráněná proti moderním hrozbám.
- **Pro pokročilé operátory:** Striktní zákaz veřejných CIDR a aktivního skenování cizích sítí. Zahrnuje RFC 1918 kalkulačku, RFC 3550 smoothed jitter + E-model MOS skóre, pasivní `ping`/`mtr` log parser, 45-stavový offline Q-learning RL Brain (1800 epizod) a evaluátor MITRE ATLAS + ATT&CK s exportem do Markdownu i JSONu.

### 12. Metriky a výkonnost
- **Pro začátečníky:** Přehledné ukazatele rychlosti a spolehlivosti aplikace. Vidíte zde, zda vše běží plynule a kolik z denní kvóty jste dnes využili.
- **Kroky:**
  1. Sledujte průměrnou dobu odpovědi a procento úspěšných běhů.
  2. Porovnejte rychlost mezi jednotlivými režimy (`FAST` vs `REASONING`).
  3. Při potřebě úspory času přepněte na lehčí profil.
- **Pro pokročilé operátory:** Agreguje P50/P95 latence, spotřebu vstupních/výstupních tokenů, chybovost a vyspělost agentních orchestrací přímo z databáze SQLite.

---

## 3. Slovníček pojmů (zkratky vysvětlené lidsky)

| Zkratka / Pojem | Vysvětlení pro začátečníky | Technická poznámka pro operátory |
|---|---|---|
| **OTP** | Jednorázový šestimístný kód na e-mail místo hesla (platí 15 minut). | Server ukládá pouze HMAC-SHA256 hash s omezením pokusů. |
| **JWT** | Digitální vstupenka potvrzující přihlášení pro API a skripty. | Vlastní HS256 token s rotací refresh tokenů a detekcí zneužití. |
| **SSE** | Plynulé vypisování odpovědi AI po slovech hned při generování. | Jednosměrný stream `text/event-stream` pro Chat i API Hub V10. |
| **WebSocket Duplex** | Stálé obousměrné spojení pro živou komunikaci oběma směry. | Endpoint `/ws/v10/duplex` s podporou MCP a ping/pong měření RTT. |
| **RL-Thinking** | Chytrý výběr strategie, který se učí z vašich kliknutí `+1` a `-1`. | Kontextový Q-learning nad 12 stavy (režim : složitost) v SQLite. |
| **MITRE ATLAS** | Mezinárodní seznam hrozeb a obran speciálně pro AI systémy. | Mapuje AML.TA* a AML.T* na guardrails, XML fencing, SHA-256 a VLAN. |
| **RFC 1918** | Soukromé síťové adresy (`192.168.x.x`, `10.x.x.x`), které jsou jen u vás doma/ve firmě. | Povolené rozsahy `10/8`, `172.16/12`, `192.168/16`, `127/8`. |
| **Jitter & Packet-loss** | Jitter je skákání rychlosti sítě; packet-loss je procento ztracených zpráv. | RFC 3550 jitter a poměr ztrát; při potížích pomáhá `fq_codel` SQM. |
| **Local-first AI** | AI běží lokálně bez nutnosti platit za externí cloudový klíč. | Výchozí `local-engine` s volitelným připojením Ollama nebo vLLM. |

---

## 4. Příručka bezpečného nastavení (Ollama, SMTP, Docker)

### A. Lokální AI bez klíčů vs. vlastní Ollama / vLLM
Aplikace po instalaci funguje ihned v režimu `AI_DEFAULT_BACKEND="local-engine"`. Pokud chcete zapojit vlastní výkonný model na svém počítači nebo serveru (např. Llama, Qwen, DeepSeek):
1. Spusťte lokálně Ollama nebo vLLM, případně použijte připravený Docker profil:
   ```bash
   docker compose --profile llm up -d --build
   ```
2. V souboru `.env` nastavte:
   ```env
   AI_DEFAULT_BACKEND="self-hosted"
   LOCAL_AI_BASE_URL="http://localhost:11434/v1"
   LOCAL_AI_MODEL="llama3.2"
   ```
   *(V Docker síti použijte `http://ollama:11434/v1`.)*

### B. Skutečný SMTP odesílač jednorázových OTP kódů
Pokud `SMTP_HOST` není vyplněn, zobrazuje se OTP kód v náhledovém boxu přímo na přihlašovací obrazovce (ideální pro první vyzkoušení). Pro reálné rozesílání e-mailů v produkci vyplňte v `.env`:
```env
SMTP_HOST="smtp.vase-domena.cz"
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER="noreply@vase-domena.cz"
SMTP_PASS="vase-smtp-heslo"
OTP_FROM_EMAIL="COPILOTGEN NEXUS X <noreply@vase-domena.cz>"
```
Adapter je napsaný čistě v Node.js bez externích knihoven, automaticky čistí CRLF znaky proti hlavičkové injekci a podporuje TLS i STARTTLS.

### C. Produkční běh přes Docker Compose a zálohování dat
1. Zkopírujte `.env.example` na `.env` a nastavte silné náhodné řetězce pro `SESSION_SECRET` a `JWT_SECRET`.
2. Spusťte kontejner příkazem `docker compose up -d --build`. Data jsou uložena v perzistentním svazku `/app/data/nexus.db` (SQLite WAL).
3. Ověřte zdraví služby na `GET /api/ready` (`HTTP 200`, `ready: true`).
4. **Bezpečná záloha a smazání účtu:** V aplikaci pod tlačítkem **Účet** (vlevo dole) si kdykoli exportujte zálohu `nexus-workspace-backup/v1` (export záměrně neobsahuje hashe tokenů ani hesla) nebo účet nevratně smažte potvrzením slova `SMAZAT`.

---

## 4. Pokročilá správa prostorů, Ollama UI, Diff sandbox, Live diagnostika a PWA

- **Pracovní prostory a RBAC (`Prostor` v hlavičce i vlevo nahoře):** Vytvářejte oddělené týmové prostory a přidělujte role `viewer` (jen čtení), `operator` (spouštění a schvalování T1–T3), `admin` a `owner` (správa členů a kritické operace `T4`).
- **Jednotná schvalovací fronta (Approval Inbox):** Všechny čekající požadavky z agentní fronty i ruční governance žádosti vyřídíte na jednom místě.
- **Správce Ollama / vLLM modelů v UI:** V modulech *Chat a router* a *Super vyhledávání* klikněte na **Ollama / Backend**, zadejte adresu serveru, otestujte dostupné modely a uložte preferenci pro svůj účet.
- **Interaktivní Diff & Sandbox (Copilot pro kód):** Přepněte na **Interaktivní Diff & Patch**, zobrazte rozdíly před a po, případně stáhněte `.diff` nebo spusťte `Node --permission` sandbox přímo nad navrženým patchem.
- **Live diagnostika & Auditní log (Metriky a výkonnost):** Přepněte na záložku **Live diagnostika & Audit Log**, spusťte živou protokolovou zkoušku (SQLite WAL, SMTP, JWT HS256, WebSocket Duplex) a exportujte bezpečnostní události do CSV či JSON.
- **Instalace jako PWA aplikace:** Pokud prohlížeč podporuje instalaci, v horní liště se zobrazí tlačítko **Instalovat aplikaci** pro samostatné okno na ploše nebo v mobilu.

