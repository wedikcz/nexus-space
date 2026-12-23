import type { ModuleId } from './types.ts';

export type ExperienceLevel = 'beginner' | 'operator';

export interface ModuleGuideContent {
  id: ModuleId;
  title: string;
  beginnerSummary: string;
  beginnerSteps: string[];
  operatorSummary: string;
  operatorDetails: string;
}

export interface GlossaryEntry {
  term: string;
  fullName: string;
  beginnerExplanation: string;
  operatorNote: string;
}

export interface QuickStartItem {
  id: string;
  title: string;
  description: string;
  targetModule: ModuleId | 'account';
  actionLabel: string;
}

export const EXPERIENCE_STORAGE_KEY = 'nexus-experience-level';
export const CHECKLIST_STORAGE_KEY = 'nexus-quickstart-done';
export const GUIDE_VISIBLE_STORAGE_KEY = 'nexus-guide-bar-visible';
export const TOUR_DONE_STORAGE_KEY = 'nexus-onboarding-done';

export const MODULE_GUIDES: Record<ModuleId, ModuleGuideContent> = {
  chat: {
    id: 'chat',
    title: 'Chat a router',
    beginnerSummary:
      'Hlavní okno pro konverzaci s AI. Nahoře můžete jedním kliknutím připojit vlastní lokální Ollama/vLLM server a odpověď se zobrazí živě po slovech.',
    beginnerSteps: [
      'Zvolte profil: FAST pro rychlou odpověď, CODE pro programování, DOCS pro práci s textem.',
      'Volitelně otevřete Ollama / Backend pro otestování a uložení lokálního modelu.',
      'Napište zadání, stiskněte Enter a po odpovědi klikněte na +1 nebo -1 pro RL učení.',
    ],
    operatorSummary:
      'Server-side SSE streaming přes lokální engine (příp. Ollama/vLLM s live testem /api/tags nebo Gemini), guardrails a RL-Thinking feedback smyčkou.',
    operatorDetails:
      'Režimy FAST/DOCS/CODE/REASONING mapují na per-user uložený profil v SQLite (user_ai_settings). Trace panel vpravo reportuje RTT a spotřebu tokenů.',
  },
  agents: {
    id: 'agents',
    title: 'Správa agentů',
    beginnerSummary:
      'Zde si můžete „stáhnout“ specializované AI pomocníky (např. na kód nebo bezpečnost) a nechat je samostatně zkontrolovat svůj vlastní výstup.',
    beginnerSteps: [
      'Vyberte agenta v levém seznamu a klikněte na Stáhnout agenta.',
      'Klikněte na Použít optimální heuristiku pro automatické nastavení nejlepšího režimu.',
      'Zadejte úkol a spusťte agenta; v záložkách Kritika a Finální uvidíte, jak si výstup sám vylepšil.',
    ],
    operatorSummary:
      'Registr agentů se SHA-256 verifikací manifestů, RL-Thinking-Superinteligence Softmax heuristikou a Node --permission sandboxem.',
    operatorDetails:
      'Smyčka Návrh -> Oponentní kritika -> Finální syntéza běží nad lokálním adapterem. Spuštění vygenerovaného TypeScript kódu vyžaduje lidské potvrzení (human_approved).',
  },
  apihub: {
    id: 'apihub',
    title: 'API Hub V10',
    beginnerSummary:
      'Propojení aplikace s vlastními programy a skripty. Vygeneruje vám hotový kód v Pythonu nebo TypeScriptu bez psaní od nuly.',
    beginnerSteps: [
      'Vytvořte si přístupový token v horní části obrazovky.',
      'Vyberte ze seznamu akci, kterou chcete vyzkoušet (např. /api/v10/rl/state).',
      'Klikněte na Odeslat živý dotaz a zkopírujte si ukázkový kód pro Python nebo cURL.',
    ],
    operatorSummary:
      'OpenAPI 3.1 průzkumník, HS256 JWT + scoped tokeny (nx_...), SSE streaming, full-duplex WebSocket (/ws/v10/duplex) a export FastAPI V10 ZIP.',
    operatorDetails:
      'Veškeré V10 routy podporují refresh rotaci s detekcí zneužití, MCP JSON-RPC bridge a pasivní OSINT kontrolní nástroje.',
  },
  script: {
    id: 'script',
    title: 'Scénář a monetizace',
    beginnerSummary:
      'Pomůže napsat scénář pro video, podcast nebo článek a rovnou navrhne, jak obsah rozdělit a zpeněžit.',
    beginnerSteps: [
      'Vyplňte téma, cílovou skupinu a délku obsahu.',
      'Spusťte generování strukturovaného scénáře s úvodem (hookem) a výzvou k akci.',
      'Výsledek zkopírujte nebo si jej uložte do zálohy pracovního prostoru.',
    ],
    operatorSummary:
      'Strukturovaná produkční syntéza scénářů s kontrolou tónu, návrhem monetizačních bodů a sledováním délky v sekundách.',
    operatorDetails:
      'Výstup je validován proti guardrails a evidován v projektové historii SQLite vázané na přihlášeného uživatele.',
  },
  shots: {
    id: 'shots',
    title: 'Studio záběrů',
    beginnerSummary:
      'Rozepíše váš scénář na jednotlivé filmové nebo animační záběry včetně popisu kamery, světla a scény.',
    beginnerSteps: [
      'Vložte krátký popis scény nebo téma videa.',
      'Vyberte vizuální styl a poměr stran.',
      'Získáte přehledný seznam záběrů připravený pro natáčení nebo generátor obrazu.',
    ],
    operatorSummary:
      'Deterministický rozklad storyboardu na sekvenční záběry, specifikaci ohniska, kompozice a navazujících přechodů.',
    operatorDetails:
      'Podporuje přenos dat ze Scénáře a uložení storyboardových projektů do per-user SQLite úložiště.',
  },
  code: {
    id: 'code',
    title: 'Copilot pro kód',
    beginnerSummary:
      'Bezpečný pomocník pro psaní, porovnání změn (Diff) a kontrolu kódu v izolovaném sandboxu. Nic nespustí bez vašeho svolení.',
    beginnerSteps: [
      'Vložte kód a klikněte na Navrhnout bezpečnou opravu (Diff) nebo vytvořte AI revizi.',
      'V režimu Interaktivní Diff & Patch porovnejte změny a stáhněte si případně soubor .diff.',
      'Zaškrtněte potvrzení a ověřte vybranou verzi kódu v izolovaném sandboxu.',
    ],
    operatorSummary:
      'Syntéza produkčního kódu, interaktivní LCS line diff s bezpečnou remediací, export unified .diff a izolovaný Node --permission sandbox.',
    operatorDetails:
      'Umožňuje přepínat mezi původním kódem a editovatelným patchem přímo při spuštění sandboxu se síťovou politikou deny_all.',
  },
  pipeline: {
    id: 'pipeline',
    title: 'Pipeline Titan Core',
    beginnerSummary:
      'Rozdělí velký úkol na menší na sebe navazující kroky (vizuální DAG tok, schválení a QA kontrolu), abyste měli celý postup pod kontrolou.',
    beginnerSteps: [
      'Zadejte složitější cíl (např. návrh nového produktu nebo bezpečnostní audit).',
      'Sledujte propojené bloky kroků v sekci Vizuální tok kroků (DAG).',
      'Pokud úloha vyžaduje schválení (T3), potvrďte ji přímo v kartě nebo ve Schvalovací frontě.',
    ],
    operatorSummary:
      'Kroková orchestrace úloh s vizuálním DAG grafem závislostí, propojením na schvalovací frontu pracovního prostoru a QA verifikátorem.',
    operatorDetails:
      'Každý krok zapisuje stav, závislosti (dependsOn), dobu zpracování a spotřebu tokenů do SQLite fronty agent_tasks.',
  },
  research: {
    id: 'research',
    title: 'Super vyhledávání',
    beginnerSummary:
      'Najde ověřené informace ve vašich dokumentech, zvýrazní hledané výrazy přímo v ukázkách a oddělí fakta od odhadů.',
    beginnerSteps: [
      'Zadejte dotaz nebo nahrajte vlastní textový dokument do znalostní báze.',
      'Spusťte rešerši a klikněte na Zobrazit celý blok u libovolné citace.',
      'Využijte sekci Zdroje v Trace panelu pro rychlé ověření původu informací.',
    ],
    operatorSummary:
      'RAG vyhledávání s term highlightingem v citovaných blocích, XML fencingem (wrapUntrustedContext) a volitelným Ollama/vLLM profilem.',
    operatorDetails:
      'Odděluje extrahovaná fakta od interpretací modelu, automaticky používá deterministický lokální RAG bez API klíče a brání nepřímé prompt injection.',
  },
  wireguard: {
    id: 'wireguard',
    title: 'WireGuard tunel',
    beginnerSummary:
      'Vytvoří bezpečné nastavení šifrovaného VPN tunelu přímo u vás v prohlížeči. Soukromé klíče nikdy neopustí vaše zařízení.',
    beginnerSteps: [
      'Zadejte název zařízení a privátní adresu v tunelu (např. 10.8.0.2/24).',
      'Klikněte na vygenerovat konfiguraci a klíče.',
      'Stáhněte hotový .conf soubor nebo jej zkopírujte do aplikace WireGuard.',
    ],
    operatorSummary:
      'Klientský Curve25519 generátor klíčů bez odesílání privátních klíčů na server, s validací privátních CIDR rozsahů.',
    operatorDetails:
      'Podporuje PresharedKey, AllowedIPs, PersistentKeepalive a doporučené MTU 1420 pro bezfragmentační provoz.',
  },
  policy: {
    id: 'policy',
    title: 'Policy Bundle',
    beginnerSummary:
      'Hotový balíček 12 bezpečnostních pravidel pro vaši firmu nebo projekt. Můžete v něm hledat a celý jej stáhnout jedním kliknutím.',
    beginnerSteps: [
      'Prohlédněte si připravené oblasti (přístupy, zálohy, šifrování, AI pravidla).',
      'Pomocí vyhledávání najděte konkrétní kontrolní bod.',
      'Exportujte kompletní balíček pravidel pro váš tým nebo audit.',
    ],
    operatorSummary:
      'Kompletní governance balíček: 12 politik, 60 pravidel, 48 kontrol a 4 přílohy se 100% kontrolou úplnosti.',
    operatorDetails:
      'Pokrývá životní cyklus tajemství, izolaci tenantů, řízení AI sandboxů a plán reakce na incidenty.',
  },
  lan: {
    id: 'lan',
    title: 'LAN Recon a RL Brain',
    beginnerSummary:
      'Bezpečný kontrolor vaší domácí nebo firemní sítě. Změří rychlost odezvy, zkontroluje vložený seznam zařízení a poradí, jak síť zrychlit a zabezpečit.',
    beginnerSteps: [
      'V první záložce zaškrtněte oprávnění a spusťte kontrolu ukázkové nebo vlastní inventury.',
      'V záložce Test latence klikněte na Spustit real-time test a sledujte odezvu a ztrátu paketů.',
      'Podívejte se na záložku MITRE ATLAS matice pro přehled, jak dobře jste chráněni.',
    ],
    operatorSummary:
      'Pasivní RFC 1918 analyzátor, real-time HTTP RTT/jitter/packet-loss sonda, IP/CIDR audit, SQM/BBR optimalizátor a MITRE ATLAS + ATT&CK matice.',
    operatorDetails:
      'Vynucuje zákaz veřejných CIDR a aktivního skenování; zahrnuje 45-stavový offline Q-learning RL Brain (1800 epizod) s perzistencí v localStorage.',
  },
  metrics: {
    id: 'metrics',
    title: 'Metriky a výkonnost',
    beginnerSummary:
      'Přehledné grafy výkonnosti AI a navíc záložka Live diagnostika & Audit Log, kde jedním klikem ověříte databázi, e-mail i bezpečnostní události.',
    beginnerSteps: [
      'Sledujte průměrnou rychlost odezvy a úspěšnost odpovědí v horních kartách.',
      'Přepněte vpravo nahoře na Live diagnostika & Audit Log a klikněte na Spustit live test.',
      'Bezpečnostní záznamy můžete filtrovat nebo vyexportovat do CSV či JSON.',
    ],
    operatorSummary:
      'Telemetrický agregátor P50/P95 latence, tokenů a vyspělosti agentů plus živé sondy SQLite WAL, SMTP, JWT HS256, WS Duplex a auditní log.',
    operatorDetails:
      'Live diagnostika provádí protokolový check (SMTP EHLO/QUIT, JWT sign+verify self-check, SQLite PRAGMA) a exportuje CSV s neutralizací formulí.',
  },
};

export const QUICK_START_CHECKLIST: QuickStartItem[] = [
  {
    id: 'qs-signin-otp',
    title: '1. Přihlášení jednorázovým OTP kódem',
    description:
      'Heslo si nemusíte pamatovat. Při přihlášení stačí zadat e-mail a opsat šestimístný kód.',
    targetModule: 'chat',
    actionLabel: 'Otevřít Chat',
  },
  {
    id: 'qs-first-chat',
    title: '2. Vyzkoušejte první dotaz a hodnocení +1 / -1',
    description:
      'Napište v chatu libovolný dotaz a poté odpověď ohodnoťte tlačítkem +1, aby se systém učil vaše preference.',
    targetModule: 'chat',
    actionLabel: 'Jít do Chatu',
  },
  {
    id: 'qs-agent-rl',
    title: '3. Stáhněte agenta a vyzkoušejte RL heuristiku',
    description:
      'Ve Správě agentů stáhněte Sebereflexního orchestrátora, klikněte na Použít optimální heuristiku a spusťte úlohu.',
    targetModule: 'agents',
    actionLabel: 'Otevřít Agenty',
  },
  {
    id: 'qs-lan-check',
    title: '4. Změřte latenci a zkontrolujte MITRE ATLAS',
    description:
      'V modulu LAN Recon otestujte živou odezvu sítě a podívejte se na obrannou matici MITRE ATLAS.',
    targetModule: 'lan',
    actionLabel: 'Otevřít LAN Recon',
  },
  {
    id: 'qs-backup',
    title: '5. Stáhněte si bezpečnou zálohu pracovního prostoru',
    description:
      'Klikněte dole vlevo na Účet a vyexportujte zálohu svých vláken a nastavení do souboru JSON.',
    targetModule: 'account',
    actionLabel: 'Otevřít Účet a zálohy',
  },
];

export const BEGINNER_GLOSSARY: GlossaryEntry[] = [
  {
    term: 'OTP',
    fullName: 'One-Time Password (jednorázový kód)',
    beginnerExplanation:
      'Šestimístné číslo platné 15 minut, které nahrazuje klasické heslo. Bezpečně ověří, že jste to vy.',
    operatorNote:
      'Server ukládá pouze HMAC-SHA256 hash OTP kódu s omezením počtu neplatných pokusů.',
  },
  {
    term: 'JWT',
    fullName: 'JSON Web Token',
    beginnerExplanation:
      'Digitální „vstupenka“, která potvrzuje vaše oprávnění při komunikaci mezi prohlížečem, API a skripty.',
    operatorNote:
      'Vlastní HS256 implementace s krátkodobým access tokenem a refresh rotací s detekcí znovupoužití.',
  },
  {
    term: 'SSE',
    fullName: 'Server-Sent Events',
    beginnerExplanation:
      'Způsob přenosu, díky kterému vidíte odpověď AI postupně po jednotlivých slovech v reálném čase.',
    operatorNote:
      'Jednosměrný HTTP stream (text/event-stream) pro Chat i endpoint POST /api/v10/router/stream.',
  },
  {
    term: 'WebSocket Duplex',
    fullName: 'Obousměrný stálý kanál',
    beginnerExplanation:
      'Rychlé oboustranné spojení pro živou komunikaci bez nutnosti neustále navazovat nové požadavky.',
    operatorNote:
      'Endpoint /ws/v10/duplex umožňuje souběžná volání MCP nástrojů a ping/pong měření latence.',
  },
  {
    term: 'RL-Thinking',
    fullName: 'Reinforcement Learning Policy Optimizer',
    beginnerExplanation:
      'Chytrý pomocník, který si pamatuje vaše hodnocení +1/-1 a automaticky volí nejvhodnější postup příště.',
    operatorNote:
      'Kontextový Q-learning bandit nad 12 stavy (režim : složitost) s Softmax výběrem a perzistencí v SQLite.',
  },
  {
    term: 'MITRE ATLAS',
    fullName: 'Adversarial Threat Landscape for AI Systems',
    beginnerExplanation:
      'Mezinárodní katalog rizik pro umělou inteligenci. Ukazuje nám, jak chránit AI před manipulací a úniky dat.',
    operatorNote:
      'Mapuje taktiky AML.TA* a techniky AML.T* na konkrétní protiopatření (guardrails, fencing, SHA-256, VLAN).',
  },
  {
    term: 'RFC 1918',
    fullName: 'Privátní IPv4 rozsahy',
    beginnerExplanation:
      'Adresy určené jen pro domácí a firemní sítě (např. 192.168.x.x nebo 10.x.x.x), které nejsou vidět z internetu.',
    operatorNote:
      'Zahrnuje 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 a loopback 127.0.0.0/8.',
  },
  {
    term: 'Jitter & Packet-loss',
    fullName: 'Kolísání odezvy a ztráta paketů',
    beginnerExplanation:
      'Jitter říká, jak moc skáče rychlost sítě; packet-loss ukazuje, kolik zpráv se po cestě ztratilo.',
    operatorNote:
      'Vyhlazený RFC 3550 jitter a poměr ztracených sond s doporučením SQM fq_codel/CAKE proti bufferbloatu.',
  },
  {
    term: 'Local-first AI',
    fullName: 'Lokální běh bez povinných cloud klíčů',
    beginnerExplanation:
      'Aplikace funguje ihned i bez placených účtů u velkých firem a vaše data zůstávají u vás.',
    operatorNote:
      'Výchozí local-engine nebo připojení vlastního Ollama / vLLM serveru přes UI správce modelů či LOCAL_AI_BASE_URL.',
  },
  {
    term: 'RBAC & Workspaces',
    fullName: 'Role-Based Access Control a oddělené pracovní prostory',
    beginnerExplanation:
      'Můžete vytvářet oddělené týmové prostory a určit, kdo může jen číst (viewer), pracovat (operator) nebo schvalovat změny (admin/owner).',
    operatorNote:
      'Izolace přes workspace_memberships, ochrana posledního ownera a schvalování T1-T4 s eskalací T4 výhradně na admin/owner.',
  },
  {
    term: 'PWA',
    fullName: 'Progressive Web App',
    beginnerExplanation:
      'Umožňuje nainstalovat tuto webovou aplikaci jako samostatnou ikonu na plochu počítače nebo telefonu s offline podporou.',
    operatorNote:
      'Service Worker (Workbox přes vite-plugin-pwa), Web App Manifest s 192/512/maskable ikonami a událost beforeinstallprompt.',
  },
];

export const ONBOARDING_TOUR_STEPS: Array<{
  title: string;
  beginnerText: string;
  operatorText: string;
  moduleId: ModuleId;
}> = [
  {
    title: 'Krok 1 ze 4: Přepínač úrovně a Chytrý chat',
    beginnerText:
      'Nahoře můžete kdykoli přepínat mezi režimem Začátečník (jednoduchá vysvětlení) a Operátor (technické detaily). Začínáme v Chatu, kde AI odpovídá živě.',
    operatorText:
      'Chat využívá server-side SSE streaming přes local-engine nebo Ollama/vLLM s guardrails a RL-Thinking zpětnou vazbou (+1/-1).',
    moduleId: 'chat',
  },
  {
    title: 'Krok 2 ze 4: Správa agentů a RL-Thinking heuristika',
    beginnerText:
      'Ve Správě agentů si stahujete specializované AI pomocníky. Panel nahoře vám automaticky vybere nejvhodnější strategii podle obtížnosti úkolu.',
    operatorText:
      'Agent Registry ověřuje SHA-256 manifesty, počítá Softmax rozdělení strategií z Q-tabulky a izoluje kód v Node --permission sandboxu.',
    moduleId: 'agents',
  },
  {
    title: 'Krok 3 ze 4: LAN Recon, test latence a MITRE ATLAS',
    beginnerText:
      'V tomto modulu zkontrolujete svou domácí nebo firemní síť, změříte stabilitu připojení a uvidíte konkrétní tipy na zrychlení i ochranu.',
    operatorText:
      'Obsahuje pasivní Nmap/CSV/JSON analyzátor (pouze RFC 1918), RTT/jitter/loss sondu na /api/ready, SQM/WireGuard optimalizátor a matici MITRE ATLAS.',
    moduleId: 'lan',
  },
  {
    title: 'Krok 4 ze 4: API Hub V10 a vlastní záloha účtu',
    beginnerText:
      'Pokud chcete propojit aplikaci s vlastními skripty, navštivte API Hub V10. V levém dolním rohu pod tlačítkem Účet si pak kdykoli stáhnete zálohu.',
    operatorText:
      'API Hub V10 nabízí OpenAPI 3.1 explorer, JWT + scoped tokeny, WebSocket duplex a export FastAPI V10 balíčku; Účet podporuje export bez tajemství.',
    moduleId: 'apihub',
  },
];
