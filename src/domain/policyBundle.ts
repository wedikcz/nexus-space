import type {
  PolicyAppendix,
  PolicyApprovalsState,
  PolicyItem,
} from './types.ts';

export const POLICY_BUNDLE_VERSION = '2026.1-CZ';
export const POLICY_APPROVALS_STORAGE_KEY = 'nexus-policy-approvals';

export const POLICY_DOMAINS: string[] = [
  '1. AI governance a lidský dohled',
  '2. Klasifikace a zpracování dat',
  '3. Přístup, identity a nejmenší oprávnění',
  '4. Bezpečnost aplikací a dodavatelského řetězce',
  '5. Retence, zálohy a obnova',
  '6. Soukromí a práva subjektů',
  '7. Transparentnost a vysvětlitelnost',
  '8. Kvalita, evaluace a změny modelů',
  '9. Incidenty a eskalace',
  '10. Dodavatelé a předávání dat',
  '11. LAN, zařízení a provozní bezpečnost',
  '12. Přijatelné použití a školení lidí',
];

export const POLICY_ITEMS: PolicyItem[] = [
  {
    id: 'POL-01',
    domainNumber: 1,
    domain: POLICY_DOMAINS[0],
    title: 'AI governance a lidský dohled nad rozhodováním',
    purpose: 'Zajistit, že žádný výstup modelu ani rozhodovacího enginu není nasazen bez odpovědné lidské osoby.',
    scope: 'Všechny AI moduly, skripty a plánovací nástroje v pracovním prostoru.',
    risk: 'Kritické',
    owner: 'AI Governance Lead',
    reviewCycle: 'Čtvrtletně',
    aiLanRelation: 'Vynucuje limit autonomie nejvýše Plánovat u LAN doporučení a schválení před publikací.',
    rules: [
      'Každý AI návrh pro produkci nebo síťovou změnu musí schválit pověřený člověk.',
      'Autonomie rozhodovacích modulů nesmí překročit úroveň Plánovat bez samostatného auditu.',
      'Rozhodnutí ovlivňující práva osob nebo dostupnost infrastruktury vyžadují dvoustupňovou kontrolu.',
      'Výstupy offline RL enginu se označují jako podpůrná doporučení, nikoli autonomní příkazy.',
      'Změny systémových promptů podléhají verzování a záznamu schvalovatele.',
    ],
    controls: [
      { id: 'CTL-01-A', title: 'Zámek maximální autonomie v LAN modulu', verification: 'Kontrola konfigurace pole autonomy === Plánovat.' },
      { id: 'CTL-01-B', title: 'Čtyřrolové schvalovací workflow balíčku', verification: 'Audit záznamu schválení a podpisů.' },
      { id: 'CTL-01-C', title: 'Centrální registr systémových promptů', verification: 'Revize historie verzí na serveru.' },
      { id: 'CTL-01-D', title: 'Pravidelná čtvrtletní revize výjimek', verification: 'Zápis z governance porady.' },
    ],
    evidences: ['Schvalovací log rolí', 'Verzovaná historie systémových promptů', 'Zápis z kvartální revize'],
  },
  {
    id: 'POL-02',
    domainNumber: 2,
    domain: POLICY_DOMAINS[1],
    title: 'Klasifikace dat a minimalizace vstupů do AI',
    purpose: 'Zabránit nekontrolovanému vkládání citlivých nebo utajovaných dat do externích modelů.',
    scope: 'Chatové vstupy, přílohy, rešeršní dotazy a nahrané síťové inventury.',
    risk: 'Kritické',
    owner: 'Vlastník dat',
    reviewCycle: 'Čtvrtletně',
    aiLanRelation: 'Omezuje přílohy na validované typy a zakazuje vkládání soukromých klíčů i produkčních hesel.',
    rules: [
      'Data se před zpracováním třídí na veřejná, interní, důvěrná a vysoce citlivá.',
      'Soukromé klíče, hesla, tokeny a tajné certifikáty je zakázáno vkládat do chatu.',
      'Velikost nahraných příloh nesmí překročit stanovený limit 10 MB na soubor.',
      'Uživatel před odesláním souboru potvrzuje oprávněnost předání obsahu ke zpracování.',
      'Inventury z LAN modulu obsahují jen technické identifikátory bez osobních údajů.',
    ],
    controls: [
      { id: 'CTL-02-A', title: 'Serverová validace typu a velikosti příloh', verification: 'Test odmítnutí souboru nad 10 MB.' },
      { id: 'CTL-02-B', title: 'Izolace privátního klíče WireGuard v prohlížeči', verification: 'Kontrola síťových požadavků při generování.' },
      { id: 'CTL-02-C', title: 'Zákaz logování citlivých polí a OTP', verification: 'Kontrola výstupu serverových logů.' },
      { id: 'CTL-02-D', title: 'Označení lokálních vs. serverových dat v UI', verification: 'Vizuální audit nápovědy a karet.' },
    ],
    evidences: ['Záznam limitů nahrávání', 'Audit síťového provozu WireGuard modulu', 'Kontrola logovacích filtrů'],
  },
  {
    id: 'POL-03',
    domainNumber: 3,
    domain: POLICY_DOMAINS[2],
    title: 'Přístup, identity a princip nejmenšího oprávnění',
    purpose: 'Zajistit izolaci uživatelských dat a ochranu session bez ukládání statických hesel.',
    scope: 'Autentizace, session management, izolace vláken a kvótování požadavků.',
    risk: 'Kritické',
    owner: 'Bezpečnostní lead',
    reviewCycle: 'Měsíčně',
    aiLanRelation: 'Vynucuje OTP přihlášení s omezenou platností a přísnou izolaci vláken i kvót na serveru.',
    rules: [
      'Přístup do pracovního prostoru vyžaduje ověřenou e-mailovou identitu přes jednorázový kód.',
      'OTP kód má platnost nejvýše 15 minut, je jednorázový a chráněný limitem pokusů.',
      'Každý uživatel má přístup výhradně ke svým vláknům, zprávám a záznamům.',
      'Server vynucuje autorizaci a denní kvóty nezávisle na klientském rozhraní.',
      'Po odhlášení musí být klientský stav i mezipaměť předchozího účtu vyčištěny.',
    ],
    controls: [
      { id: 'CTL-03-A', title: 'Hashované jednorázové OTP s TTL 15 minut', verification: 'Jednotkový a integrační test expirace OTP.' },
      { id: 'CTL-03-B', title: 'Rate limit na odeslání a ověření kódu', verification: 'Ověření HTTP 429 při překročení limitu.' },
      { id: 'CTL-03-C', title: 'Serverová kontrola vlastnictví vlákna', verification: 'Test přístupu jiného uživatele vrací 403 nebo 404.' },
      { id: 'CTL-03-D', title: 'Vymazání stavu relace při odhlášení', verification: 'Ověření v prohlížeči po reloadu a logoutu.' },
    ],
    evidences: ['Konfigurace rate limiteru', 'Testy izolace uživatelských vláken', 'Audit session tabulky'],
  },
  {
    id: 'POL-04',
    domainNumber: 4,
    domain: POLICY_DOMAINS[3],
    title: 'Bezpečnost aplikací a dodavatelského řetězce',
    purpose: 'Chránit aplikaci před injekcí, XSS, únikem tajemství a zranitelnými závislostmi.',
    scope: 'Klientský kód, Express API vrstva, databázové dotazy a Copilot pro kód.',
    risk: 'Kritické',
    owner: 'Bezpečnostní lead',
    reviewCycle: 'Při každém release',
    aiLanRelation: 'Zakazuje spouštění vygenerovaného kódu bez sandboxu a drží API klíče pouze na serveru.',
    rules: [
      'Tajné API klíče nesmí být součástí klientského balíčku ani veřejného repozitáře.',
      'Veškeré vstupy z prohlížeče se validují a databázové dotazy používají parametrizaci.',
      'Uživatelský text i odpovědi modelu se vykreslují bezpečně bez surového HTML vkládání.',
      'Kód navržený modulem Copilot pro kód se označuje jako návrh a nikdy se nespouští automaticky.',
      'Produkční HTTP odpovědi obsahují bezpečnostní hlavičky proti clickjackingu a sniffingu.',
    ],
    controls: [
      { id: 'CTL-04-A', title: 'Serverová proxy pro veškerá volání Gemini API', verification: 'Kontrola klientského bundlu na absenci klíčů.' },
      { id: 'CTL-04-B', title: 'Parametrizované SQL dotazy v úložišti', verification: 'Statická revize databázové vrstvy.' },
      { id: 'CTL-04-C', title: 'Ošetření XSS při renderu zpráv a nálezů', verification: 'Test vložením script tagu do chatu a LAN vstupu.' },
      { id: 'CTL-04-D', title: 'Zákaz automatického spouštění kódu v Copilot modulu', verification: 'Kontrola UI a API kontraktů bez eval.' },
    ],
    evidences: ['Výsledek TypeScript a build kontroly', 'Seznam závislostí v package.json', 'Hlavičky HTTP odpovědí'],
  },
  {
    id: 'POL-05',
    domainNumber: 5,
    domain: POLICY_DOMAINS[4],
    title: 'Retence, zálohy a obnova provozních dat',
    purpose: 'Definovat životní cyklus konverzací, výzkumných relací, lokálních modelů a jejich obnovu.',
    scope: 'Serverová databáze vláken a lokální úložiště prohlížeče.',
    risk: 'Střední',
    owner: 'Vlastník dat',
    reviewCycle: 'Pololetně',
    aiLanRelation: 'Odděluje serverovou persistenci chatu od lokální persistence RL Brainu a schválení.',
    rules: [
      'Vlákna a zprávy se ukládají průběžně po každém kroku konverzace.',
      'Uživatel má možnost kdykoli smazat své vlákno a související záznamy běhu.',
      'Lokální data prohlížeče (téma, RL model, schválení) nesmí být vydávána za serverový stav.',
      'Exportní funkce umožňují přenositelnou zálohu policy balíčku, plánu nápravy i RL modelu.',
      'Obnova po výpadku sítě zachová rozpracovaný text uživatele v composeru.',
    ],
    controls: [
      { id: 'CTL-05-A', title: 'Průběžné ukládání zpráv a běhů do databáze', verification: 'Ověření historie po obnovení stránky.' },
      { id: 'CTL-05-B', title: 'Export RL modelu a policy schválení do JSON', verification: 'Kontrola staženého souboru a struktury.' },
      { id: 'CTL-05-C', title: 'Zachování rozpracovaného promptu při chybě sítě', verification: 'Test odeslání při nedostupném serveru.' },
      { id: 'CTL-05-D', title: 'Kaskádové mazání zpráv při odstranění vlákna', verification: 'Ověření smazání v databázi.' },
    ],
    evidences: ['Exporty záloh JSON/Markdown', 'Test obnovy vlákna po reloadu', 'Schéma databáze'],
  },
  {
    id: 'POL-06',
    domainNumber: 6,
    domain: POLICY_DOMAINS[5],
    title: 'Soukromí, minimalizace PII a práva subjektů',
    purpose: 'Chránit soukromí uživatelů a zabránit zneužití osobně identifikovatelných údajů.',
    scope: 'Autentizační záznamy, obsah zpráv, přiložené dokumenty a logy.',
    risk: 'Vysoké',
    owner: 'Právní kontrola',
    reviewCycle: 'Pololetně',
    aiLanRelation: 'Omezuje sběr dat na e-mail pro přihlášení a zakazuje logování celých e-mailů či OTP.',
    rules: [
      'Aplikace shromažďuje pouze minimální údaje nutné k autentizaci a provozu pracovního prostoru.',
      'Chybové hlášky při přihlášení neprozrazují existenci nebo stav cizího účtu.',
      'Systémové logy nesmí obsahovat celé e-mailové adresy, OTP kódy ani obsah uživatelských souborů.',
      'Uživatelské soubory se nikdy nepublikují jako veřejné bez vědomého kroku uživatele.',
      'U právních, zdravotních a finančních dotazů AI výslovně uvádí informační povahu odpovědi.',
    ],
    controls: [
      { id: 'CTL-06-A', title: 'Maskování e-mailů v provozních záznamech', verification: 'Kontrola serverového logování.' },
      { id: 'CTL-06-B', title: 'Neutrální odpověď při požadavku na OTP', verification: 'Kontrola textu odpovědi endpointu.' },
      { id: 'CTL-06-C', title: 'Informační upozornění u citlivých domén', verification: 'Kontrola systémové instrukce modelu.' },
      { id: 'CTL-06-D', title: 'Privátní ukládání nahraných příloh bez veřejné URL', verification: 'Kontrola oprávnění k souborům.' },
    ],
    evidences: ['Ukázka maskovaných logů', 'Systémové instrukce AI', 'Záznam o minimalizaci údajů'],
  },
  {
    id: 'POL-07',
    domainNumber: 7,
    domain: POLICY_DOMAINS[6],
    title: 'Transparentnost, citace a označování nejistoty',
    purpose: 'Zaručit ověřitelnost faktů a jasné odlišení zdrojovaných informací od odhadů.',
    scope: 'Chat, Super vyhledávání, Scénář a monetizace a Trace rail.',
    risk: 'Vysoké',
    owner: 'AI Governance Lead',
    reviewCycle: 'Čtvrtletně',
    aiLanRelation: 'Vyžaduje skutečné URL ze search služby a zakazuje vymýšlení zdrojů či citací.',
    rules: [
      'AI nesmí vymýšlet URL adresy, citace, zákony, ceny ani neexistující API.',
      'Pokud zdroj chybí nebo search služba selže, rozhraní to otevřeně oznámí.',
      'Rešeršní a scénářové výstupy oddělují ověřená fakta od interpretací a nepodložených tvrzení.',
      'Trace panel zobrazuje použitý model, latenci, tokeny a bezpečnostní rozhodnutí.',
      'Technické policy dokumenty jasně uvádějí, že nepředstavují právní stanovisko ani certifikaci.',
    ],
    controls: [
      { id: 'CTL-07-A', title: 'Grounding přes serverovou search vrstvu', verification: 'Kontrola vrácených URL z /api/research.' },
      { id: 'CTL-07-B', title: 'Fallback do textového režimu při výpadku search API', verification: 'Simulace nedostupnosti vyhledávání.' },
      { id: 'CTL-07-C', title: 'Trace záznam u každé odpovědi asistenta', verification: 'Kontrola pravého panelu po odeslání zprávy.' },
      { id: 'CTL-07-D', title: 'Právní a certifikační disclaimer v Policy modulu', verification: 'Vizuální kontrola bannerů v UI.' },
    ],
    evidences: ['Trace metadata běhů', 'Výstupy modulu Super vyhledávání', 'Texty upozornění v UI'],
  },
  {
    id: 'POL-08',
    domainNumber: 8,
    domain: POLICY_DOMAINS[7],
    title: 'Kvalita, evaluace a řízené změny modelů',
    purpose: 'Udržet předvídatelné chování jazykových modelů i offline RL Brainu při aktualizacích.',
    scope: 'Konfigurace routeru modelů a tréninková laboratoř RL Brainu.',
    risk: 'Střední',
    owner: 'AI Governance Lead',
    reviewCycle: 'Měsíčně',
    aiLanRelation: 'Drží konfiguraci modelů na jednom místě a měří metriky RL Brainu ze syntetických scénářů.',
    rules: [
      'Výběr aktivních modelů a fallbacků je řízen z jediné centrální konfigurace na serveru.',
      'Trénink RL Brainu probíhá výhradně nad syntetickými scénáři bez přístupu ke skutečné síti.',
      'Metriky úspěšnosti a průměrné odměny se počítají z posledních 80 epizod bez ručního přikrášlování.',
      'Každý model RL je možné resetovat do výchozího stavu a exportovat pro audit.',
      'Zpětná vazba operátora upravuje Q-hodnoty deterministickým krokem alpha 0.25.',
    ],
    controls: [
      { id: 'CTL-08-A', title: 'Jednotný registr modelů a režimů routeru', verification: 'Kontrola serverové konfigurace modelů.' },
      { id: 'CTL-08-B', title: 'Deterministický test 1800 epizod RL Brainu', verification: 'Jednotkový test úspěšnosti >= 70 %.' },
      { id: 'CTL-08-C', title: 'Výpočet completeness policy balíčku z reálných dat', verification: 'Ověření počtů 12/60/48/4 v testu.' },
      { id: 'CTL-08-D', title: 'Tlačítko reset a export Q-tabulky do JSON', verification: 'Ověření funkčnosti v LAN modulu.' },
    ],
    evidences: ['Výsledky jednotkových testů', 'Export křivky učení RL Brainu', 'Konfigurace model routeru'],
  },
  {
    id: 'POL-09',
    domainNumber: 9,
    domain: POLICY_DOMAINS[8],
    title: 'Řízení incidentů, guardrails a eskalace',
    purpose: 'Zajistit včasné zachycení nebezpečných požadavků, síťových rizik a provozních výpadků.',
    scope: 'Guardrails v chatu, nálezy z LAN Reconu a incidentní runbook.',
    risk: 'Kritické',
    owner: 'Bezpečnostní lead',
    reviewCycle: 'Čtvrtletně',
    aiLanRelation: 'Odmítá škodlivé prompty a řadí kritické LAN nálezy do prioritního plánu nápravy.',
    rules: [
      'Požadavky na tvorbu malwaru, krádež identit nebo obcházení ochrany systém automaticky odmítne.',
      'Odmítnutí musí být věcné a nabídnout bezpečnou obrannou alternativu.',
      'Kritické LAN nálezy (např. Telnet nebo exponovaná databáze) se eskalují s návodem k nápravě.',
      'Každý incidentní zásah zaznamenává čas detekce, rozsah, odpovědnou osobu a kroky nápravy.',
      'Chybové stavy aplikací nesmí skrývat selhání za falešné výsledky.',
    ],
    controls: [
      { id: 'CTL-09-A', title: 'Kontrola vstupních promptů proti zakázaným vzorům', verification: 'Test odmítnutí nebezpečného dotazu.' },
      { id: 'CTL-09-B', title: 'Zaznamenání bezpečnostních příznaků do Trace railu', verification: 'Kontrola safetyFlags v trace odpovědi.' },
      { id: 'CTL-09-C', title: 'Prioritizovaný plán nápravy pro kritické porty', verification: 'Ověření výstupu LAN analýzy.' },
      { id: 'CTL-09-D', title: 'Strukturovaný incidentní runbook v příloze C', verification: 'Revize obsahu přílohy.' },
    ],
    evidences: ['Záznam blokovaných požadavků', 'Plán nápravy z LAN Reconu', 'Incidentní runbook'],
  },
  {
    id: 'POL-10',
    domainNumber: 10,
    domain: POLICY_DOMAINS[9],
    title: 'Dodavatelé, externí AI služby a předávání dat',
    purpose: 'Kontrolovat datové toky směrem k externím API a zajistit možnost nouzového odpojení.',
    scope: 'Serverová integrace Gemini API, Web Search grounding a externí endpointy.',
    risk: 'Vysoké',
    owner: 'Právní kontrola',
    reviewCycle: 'Pololetně',
    aiLanRelation: 'Směruje veškerou komunikaci přes serverové API kontrakty s jasným hlášením výpadků.',
    rules: [
      'Externí AI a vyhledávací služby se volají výhradně ze zabezpečeného serverového prostředí.',
      'Před předáním přílohy nebo dotazu třetí straně musí uživatel znát účel přenosu.',
      'Při výpadku externího API aplikace zobrazí srozumitelnou chybu a nabídne bezpečnou alternativu.',
      'Uživatelská konfigurace WireGuardu se neodesílá externím stranám ani na vlastní server.',
      'Smluvní a bezpečnostní podmínky klíčových poskytovatelů se revidují minimálně jednou ročně.',
    ],
    controls: [
      { id: 'CTL-10-A', title: 'Centralizovaný serverový klient pro Gemini API', verification: 'Kontrola importů v klientském kódu.' },
      { id: 'CTL-10-B', title: 'Graceful degradation při nedostupnosti Search API', verification: 'Kontrola textového fallbacku v Super vyhledávání.' },
      { id: 'CTL-10-C', title: 'Audit licencí všech použitých knihoven', verification: 'Kontrola package.json.' },
      { id: 'CTL-10-D', title: 'Zákaz neověřených externích skriptů a trackerů', verification: 'Kontrola index.html a CSP.' },
    ],
    evidences: ['Architektonická mapa API', 'Přehled závislostí a licencí', 'Záznam o výpadcích a fallbacku'],
  },
  {
    id: 'POL-11',
    domainNumber: 11,
    domain: POLICY_DOMAINS[10],
    title: 'LAN, síťové tunely a provozní bezpečnost',
    purpose: 'Udržovat bezpečnou pasivní správu interní sítě a kryptograficky čistou konfiguraci tunelů.',
    scope: 'WireGuard konfigurátor a obranný modul LAN Recon.',
    risk: 'Kritické',
    owner: 'Bezpečnostní lead',
    reviewCycle: 'Měsíčně',
    aiLanRelation: 'Omezuje LAN analýzu na privátní rozsahy RFC 1918/loopback a zakazuje aktivní skenování.',
    rules: [
      'LAN Recon přijímá pouze privátní rozsahy 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 a loopback.',
      'Veřejné IP rozsahy jsou bez výjimky odmítnuty před zahájením jakékoli analýzy.',
      'Nástroj nikdy neodesílá síťové pakety, neprovádí port scan ani nemění konfiguraci prvků.',
      'Před analýzou inventury musí uživatel potvrdit vlastnictví sítě nebo písemné oprávnění.',
      'Vygenerovanou WireGuard konfiguraci musí před nasazením ověřit správce sítě.',
    ],
    controls: [
      { id: 'CTL-11-A', title: 'Validace privátních CIDR rozsahů', verification: 'Test odmítnutí 8.8.8.0/24.' },
      { id: 'CTL-11-B', title: 'Povinné potvrzení oprávnění před analýzou', verification: 'Test zablokovaného spuštění bez checkboxu.' },
      { id: 'CTL-11-C', title: 'Lokální generování Curve25519 klíčů bez přenosu', verification: 'Kontrola síťové záložky prohlížeče.' },
      { id: 'CTL-11-D', title: 'Absence aktivních síťových nebo zásahových akcí', verification: 'Revize UI a serverových endpointů.' },
    ],
    evidences: ['Jednotkové testy CIDR validace', 'Ukázkový export plánu nápravy', 'WireGuard ověřovací záznam'],
  },
  {
    id: 'POL-12',
    domainNumber: 12,
    domain: POLICY_DOMAINS[11],
    title: 'Přijatelné použití, přístupnost a školení týmu',
    purpose: 'Stanovit pravidla bezpečné práce s AI nástroji a zajistit srozumitelnost i přístupnost ovládání.',
    scope: 'Všichni uživatelé pracovního prostoru a redakční i vývojové týmy.',
    risk: 'Střední',
    owner: 'AI Governance Lead',
    reviewCycle: 'Ročně',
    aiLanRelation: 'Zajišťuje přehledný help panel, kontrolu originality obsahu a plnou klávesnicovou dostupnost.',
    rules: [
      'Uživatelé ověřují faktickou správnost a originalitu výstupů před jejich publikací.',
      'Pracovní prostor nesmí být využíván k přípravě neautorizovaných průniků ani dezinformací.',
      'Rozhraní splňuje kontrast WCAG AA, ovládání klávesnicí a respektuje prefers-reduced-motion.',
      'Noví členové týmu procházejí nápovědou bezpečnostních limitů před prvním exportem do produkce.',
      'Všechny zjištěné nedostatky nebo falešné poplachy se hlásí přes zabudovanou zpětnou vazbu.',
    ],
    controls: [
      { id: 'CTL-12-A', title: 'Kontrola originality a rozlišení faktů ve scénáři', verification: 'Revize modulu Scénář a monetizace.' },
      { id: 'CTL-12-B', title: 'Plná podpora klávesnice, Escape a focus trapu', verification: 'Ověření navigace bez myši.' },
      { id: 'CTL-12-C', title: 'Dokumentace bezpečnostních limitů v Help panelu', verification: 'Kontrola obsahu Help panelu.' },
      { id: 'CTL-12-D', title: 'Zpětná vazba Vyřešeno / Falešný poplach v RL Brainu', verification: 'Ověření aktualizace počtu zpětných vazeb.' },
    ],
    evidences: ['Checklist přístupnosti', 'Záznamy zpětné vazby operátorů', 'Dokumentace v Help panelu'],
  },
];

export const POLICY_APPENDICES: PolicyAppendix[] = [
  {
    id: 'APP-A',
    title: 'Příloha A: Matice RACI a vlastníci domén',
    summary: 'Rozdělení odpovědností pro provoz AI modelů, dat, identity a LAN bezpečnosti.',
    rows: [
      { label: 'AI modely, prompty a RL evaluace', owner: 'AI Governance Lead', detail: 'Odpovědný za schvalování promptů, kvóty a pravidelné revize chování.' },
      { label: 'Ochrana dat, zálohy a retence', owner: 'Vlastník dat', detail: 'Schvaluje klasifikaci příloh, retenční lhůty a postupy obnovy.' },
      { label: 'Identita, API proxy, WireGuard a LAN', owner: 'Bezpečnostní lead', detail: 'Dohlíží na OTP limity, bezpečnostní hlavičky, CIDR hranice a nálezy.' },
      { label: 'Soukromí, dodavatelé a soulad', owner: 'Právní kontrola', detail: 'Posuzuje informační povinnosti, práva subjektů a smluvní předávání.' },
    ],
  },
  {
    id: 'APP-B',
    title: 'Příloha B: Kontrolní checklist před nasazením',
    summary: 'Technické ověření před povolením provozu v týmu.',
    rows: [
      { label: 'Tajné klíče a autentizace', owner: 'Bezpečnostní lead', detail: 'GEMINI_API_KEY pouze na serveru; OTP s limitem pokusů a rate limitem.' },
      { label: 'WireGuard soukromí', owner: 'Bezpečnostní lead', detail: 'Privátní klíč generován výhradně v prohlížeči, bez odeslání po síti.' },
      { label: 'LAN bezpečnostní hranice', owner: 'Bezpečnostní lead', detail: 'Blokace veřejných rozsahů, povinný souhlas oprávnění, autonomie Plánovat.' },
      { label: 'Lidský dohled a schválení', owner: 'AI Governance Lead', detail: 'Všechny čtyři schvalovací role potvrzeny interním sebehodnocením.' },
    ],
  },
  {
    id: 'APP-C',
    title: 'Příloha C: Incidentní runbook',
    summary: 'Postup při bezpečnostním incidentu, úniku klíče nebo kritickém LAN nálezu.',
    rows: [
      { label: '1. Detekce a izolace', owner: 'Bezpečnostní lead', detail: 'Zastavit dotčený běh, zneplatnit aktivní session a zaznamenat čas.' },
      { label: '2. Rotace tajemství', owner: 'Bezpečnostní lead', detail: 'Okamžitě rotovat serverové API klíče nebo WireGuard klíčové páry.' },
      { label: '3. Analýza příčiny', owner: 'AI Governance Lead', detail: 'Prověřit trace záznamy a ověřit rozsah bez logování citlivých obsahů.' },
      { label: '4. Náprava a poučení', owner: 'Vlastník dat', detail: 'Aktualizovat pravidla v balíčku a potvrdit nápravu v týmu.' },
    ],
  },
  {
    id: 'APP-D',
    title: 'Příloha D: Evidence a auditní záznamy',
    summary: 'Přehled povinných důkazů uchovávaných pro interní sebehodnocení.',
    rows: [
      { label: 'Export schvalovacího záznamu', owner: 'AI Governance Lead', detail: 'Podepsaný JSON/Markdown záznam se stavem 4 rolí a jménem schvalovatele.' },
      { label: 'Trace běhy bez PII', owner: 'Vlastník dat', detail: 'Latence, spotřeba tokenů, použitý model a bezpečnostní příznaky.' },
      { label: 'Export plánu nápravy LAN', owner: 'Bezpečnostní lead', detail: 'Prioritizovaný seznam nálezů schválený správcem sítě před zásahem.' },
      { label: 'Export stavu RL Brainu', owner: 'AI Governance Lead', detail: 'Křivka učení ze syntetických scénářů a záznam operátorských zpětných vazeb.' },
    ],
  },
];

export interface PolicyCompletenessReport {
  policyCount: number;
  ruleCount: number;
  controlCount: number;
  appendixCount: number;
  expectedPolicies: number;
  expectedRules: number;
  expectedControls: number;
  expectedAppendices: number;
  percentage: number;
  isComplete: boolean;
}

export function computePolicyCompleteness(
  policies: PolicyItem[] = POLICY_ITEMS,
  appendices: PolicyAppendix[] = POLICY_APPENDICES
): PolicyCompletenessReport {
  const expectedPolicies = 12;
  const expectedRules = 60;
  const expectedControls = 48;
  const expectedAppendices = 4;

  const validPolicies = policies.filter(
    (p) =>
      p.id.trim().length > 0 &&
      p.title.trim().length > 0 &&
      p.purpose.trim().length > 0 &&
      p.scope.trim().length > 0 &&
      p.owner.trim().length > 0 &&
      p.reviewCycle.trim().length > 0 &&
      p.aiLanRelation.trim().length > 0 &&
      p.evidences.length > 0
  );

  const ruleCount = policies.reduce(
    (sum, p) => sum + p.rules.filter((r) => r.trim().length > 0).length,
    0
  );
  const controlCount = policies.reduce(
    (sum, p) =>
      sum +
      p.controls.filter((c) => c.id.trim().length > 0 && c.title.trim().length > 0)
        .length,
    0
  );
  const appendixCount = appendices.filter(
    (a) => a.id.trim().length > 0 && a.title.trim().length > 0 && a.rows.length > 0
  ).length;

  const ratios = [
    Math.min(1, validPolicies.length / expectedPolicies),
    Math.min(1, ruleCount / expectedRules),
    Math.min(1, controlCount / expectedControls),
    Math.min(1, appendixCount / expectedAppendices),
  ];

  const exactMatch =
    validPolicies.length === expectedPolicies &&
    ruleCount === expectedRules &&
    controlCount === expectedControls &&
    appendixCount === expectedAppendices;

  const percentage = exactMatch
    ? 100
    : Math.min(99, Math.round((ratios.reduce((a, b) => a + b, 0) / 4) * 100));

  return {
    policyCount: policies.length,
    ruleCount,
    controlCount,
    appendixCount,
    expectedPolicies,
    expectedRules,
    expectedControls,
    expectedAppendices,
    percentage,
    isComplete: exactMatch,
  };
}

export function filterPolicies(
  policies: PolicyItem[],
  searchQuery: string,
  domainFilter: string
): PolicyItem[] {
  const q = searchQuery.trim().toLowerCase();
  return policies.filter((p) => {
    if (domainFilter !== 'all' && p.domain !== domainFilter) {
      return false;
    }
    if (!q) return true;
    if (
      p.id.toLowerCase().includes(q) ||
      p.title.toLowerCase().includes(q) ||
      p.domain.toLowerCase().includes(q) ||
      p.purpose.toLowerCase().includes(q)
    ) {
      return true;
    }
    if (p.rules.some((r) => r.toLowerCase().includes(q))) return true;
    if (
      p.controls.some(
        (c) =>
          c.id.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          c.verification.toLowerCase().includes(q)
      )
    ) {
      return true;
    }
    return false;
  });
}

export function countApprovedRoles(approvals: PolicyApprovalsState): number {
  const r = approvals.roles;
  return [r.security, r.ai, r.data, r.legal].filter(Boolean).length;
}

export function createDefaultApprovals(): PolicyApprovalsState {
  return {
    bundleVersion: POLICY_BUNDLE_VERSION,
    roles: {
      security: false,
      ai: false,
      data: false,
      legal: false,
    },
    signer: '',
    updatedAt: null,
  };
}

export function exportPolicyBundleMarkdown(
  policies: PolicyItem[] = POLICY_ITEMS,
  appendices: PolicyAppendix[] = POLICY_APPENDICES
): string {
  const stats = computePolicyCompleteness(policies, appendices);
  const lines: string[] = [
    `# COPILOTGEN NEXUS X - Policy Bundle (${POLICY_BUNDLE_VERSION})`,
    '',
    '> Upozornění: Tento balíček je technický návrh governance a provozní bezpečnosti. Nepředstavuje právní stanovisko ani certifikaci.',
    '',
    `- Politiky: ${stats.policyCount}/${stats.expectedPolicies}`,
    `- Pravidla: ${stats.ruleCount}/${stats.expectedRules}`,
    `- Kontroly: ${stats.controlCount}/${stats.expectedControls}`,
    `- Přílohy: ${stats.appendixCount}/${stats.expectedAppendices}`,
    `- Kompletnost: ${stats.percentage} %`,
    '',
  ];

  for (const p of policies) {
    lines.push(`## ${p.id}: ${p.title}`);
    lines.push(`- Doména: ${p.domain}`);
    lines.push(`- Účel: ${p.purpose}`);
    lines.push(`- Rozsah: ${p.scope}`);
    lines.push(`- Riziko: ${p.risk}`);
    lines.push(`- Vlastník: ${p.owner} | Cyklus revize: ${p.reviewCycle}`);
    lines.push(`- Vztah k AI a LAN: ${p.aiLanRelation}`);
    lines.push('');
    lines.push('### Pravidla');
    p.rules.forEach((r, idx) => lines.push(`${idx + 1}. ${r}`));
    lines.push('');
    lines.push('### Kontroly');
    p.controls.forEach((c) => lines.push(`- **${c.id}** ${c.title} (Ověření: ${c.verification})`));
    lines.push('');
    lines.push('### Důkazy');
    p.evidences.forEach((e) => lines.push(`- ${e}`));
    lines.push('');
  }

  lines.push('---');
  lines.push('# Přílohy');
  lines.push('');
  for (const app of appendices) {
    lines.push(`## ${app.title}`);
    lines.push(app.summary);
    lines.push('');
    app.rows.forEach((row) => {
      lines.push(`- **${row.label}** (${row.owner}): ${row.detail}`);
    });
    lines.push('');
  }

  return lines.join('\n');
}

export function exportPolicyBundleJson(
  policies: PolicyItem[] = POLICY_ITEMS,
  appendices: PolicyAppendix[] = POLICY_APPENDICES
): string {
  return JSON.stringify(
    {
      version: POLICY_BUNDLE_VERSION,
      disclaimer:
        'Technický návrh governance a bezpečnosti. Nepředstavuje právní stanovisko ani formální certifikaci.',
      completeness: computePolicyCompleteness(policies, appendices),
      policies,
      appendices,
    },
    null,
    2
  );
}

export function exportApprovalRecordMarkdown(approvals: PolicyApprovalsState): string {
  const count = countApprovedRoles(approvals);
  return [
    `# Záznam interního sebehodnocení Policy Bundle (${approvals.bundleVersion})`,
    '',
    '> Upozornění: Toto schválení je interní sebehodnocení, nikoli certifikace ani právní stanovisko.',
    '',
    `- Stav schválení: ${count}/4 rolí`,
    `- Schvalovatel: ${approvals.signer.trim() || 'Neuvedeno'}`,
    `- Naposledy uloženo: ${approvals.updatedAt ?? 'Neuloženo'}`,
    '',
    '## Role',
    `- Bezpečnostní lead: ${approvals.roles.security ? 'Schváleno' : 'Čeká'}`,
    `- AI governance: ${approvals.roles.ai ? 'Schváleno' : 'Čeká'}`,
    `- Vlastník dat: ${approvals.roles.data ? 'Schváleno' : 'Čeká'}`,
    `- Právní kontrola: ${approvals.roles.legal ? 'Schváleno' : 'Čeká'}`,
  ].join('\n');
}
