import type { LatencySummary } from './lanDiagnostics.ts';
import type { LanAnalysisResult } from './types.ts';

export type AtlasCoverageStatus = 'protected' | 'partial' | 'action_required';

export interface MitreAtlasTechniqueEntry {
  techniqueId: string;
  framework: 'MITRE ATLAS' | 'MITRE ATT&CK';
  tacticId: string;
  tacticName: string;
  name: string;
  status: AtlasCoverageStatus;
  riskSeverity: 'critical' | 'high' | 'medium' | 'low';
  mitigationId: string;
  mitigationName: string;
  platformControl: string;
  liveEvidence: string;
  recommendedAction: string;
}

export interface MitreAtlasReport {
  generatedAt: string;
  overallPosturePct: number;
  protectedCount: number;
  partialCount: number;
  actionRequiredCount: number;
  tacticsSummary: Array<{
    tacticId: string;
    tacticName: string;
    total: number;
    protectedCount: number;
  }>;
  entries: MitreAtlasTechniqueEntry[];
}

export function evaluateMitreAtlasMatrix(params: {
  lanAnalysis: LanAnalysisResult | null;
  latencySummary: LatencySummary | null;
}): MitreAtlasReport {
  const { lanAnalysis, latencySummary } = params;
  const findings = lanAnalysis?.findings ?? [];

  const hasCleartext = findings.some((f) => f.category === 'cleartext' || f.category === 'exposure');
  const hasLateralOrRemote = findings.some((f) => f.category === 'lateral' || f.category === 'remote');
  const hasExposedDb = findings.some((f) => f.category === 'database');
  const hasDiscoveryOrIot = findings.some(
    (f) => f.category === 'discovery' || f.category === 'management' || f.category === 'segmentation'
  );
  const hasLinkDegradation = (latencySummary?.lossPct ?? 0) >= 2;

  const entries: MitreAtlasTechniqueEntry[] = [
    {
      techniqueId: 'AML.T0043',
      framework: 'MITRE ATLAS',
      tacticId: 'AML.TA0005',
      tacticName: 'Execution (AI)',
      name: 'Craft Adversarial Data / Prompt Injection',
      status: 'protected',
      riskSeverity: 'high',
      mitigationId: 'AML.M0015',
      mitigationName: 'Adversarial Input Guardrails',
      platformControl: 'NexusGuardrails + wrapUntrustedContext XML fencing v Chat i Agentech',
      liveEvidence:
        'Všechny uživatelské vstupy a bloky ze znalostní báze procházejí deterministickými guardrails a izolací značek před LLM syntézou.',
      recommendedAction:
        'Průběžně vyhodnocujte odmítnuté prompt-injection vzory v Trace panelu a udržujte aktualizace podpisů.',
    },
    {
      techniqueId: 'AML.T0020',
      framework: 'MITRE ATLAS',
      tacticId: 'AML.TA0006',
      tacticName: 'Persistence (AI)',
      name: 'Poison Training Data / RAG Knowledge Corpus',
      status: 'protected',
      riskSeverity: 'high',
      mitigationId: 'AML.M0005',
      mitigationName: 'Control Access to AI Models and Data',
      platformControl: 'Per-user SQLite izolace dokumentů + ověření citací [docId#chunkId]',
      liveEvidence:
        'Každý dokument je vázán na vlastníka relace; systém odděluje fakta z dokumentů od vlastních interpretací modelu.',
      recommendedAction:
        'Před importem externích dokumentů do RAG zachovejte lidské schválení a pravidelnou revizi zdrojů.',
    },
    {
      techniqueId: 'AML.T0010',
      framework: 'MITRE ATLAS',
      tacticId: 'AML.TA0004',
      tacticName: 'Initial Access (AI)',
      name: 'AI Supply Chain Compromise (Neověřený agent)',
      status: 'protected',
      riskSeverity: 'critical',
      mitigationId: 'AML.M0013',
      mitigationName: 'Sign and Verify AI Artifacts (SHA-256)',
      platformControl: 'Agent Registry SHA-256 integrita + strop autonomie + Node --permission sandbox',
      liveEvidence:
        'Stažené balíčky agentů jsou hashovány přes SHA-256 a syntetizovaný kód běží jen po souhlasu člověka bez přístupu k síti.',
      recommendedAction:
        'Udržujte sandboxové spouštění v režimu human_approved a odmítejte neznámé externí manifesty.',
    },
    {
      techniqueId: 'AML.T0040',
      framework: 'MITRE ATLAS',
      tacticId: 'AML.TA0000',
      tacticName: 'AI Model Access',
      name: 'AI Model Inference API Access & Abuse',
      status: hasCleartext ? 'partial' : 'protected',
      riskSeverity: 'high',
      mitigationId: 'AML.M0004',
      mitigationName: 'Restrict Number of ML Model Queries & Scope JWT',
      platformControl: 'HS256 JWT Access/Refresh + API Rate-Limiter (240 req/min) + denní kvóta 60',
      liveEvidence: hasCleartext
        ? 'API Hub V10 vynucuje JWT a rate-limit, ale v LAN inventuře běží nešifrované HTTP/Telnet služby mimo tunel.'
        : 'Přístup k lokálním i V10 endpointům vyžaduje platnou relaci nebo scoped JWT s aktivním rate-limiterem.',
      recommendedAction: hasCleartext
        ? 'Uzavřete interní HTTP porty 80/8080 a přesměrujte interní AI API za TLS nebo WireGuard tunel.'
        : 'Pravidelně rotujte JWT tajemství a používejte scoped interní tokeny s nejkratší nutnou platností.',
    },
    {
      techniqueId: 'AML.T0024',
      framework: 'MITRE ATLAS',
      tacticId: 'AML.TA0013',
      tacticName: 'Exfiltration (AI)',
      name: 'Exfiltration via AI Inference API / Cloud Leakage',
      status: 'protected',
      riskSeverity: 'high',
      mitigationId: 'AML.M0010',
      mitigationName: 'Local-First Inference & Secret-Free Backup',
      platformControl: 'Výchozí local-engine / self-hosted Ollama bez povinného cloudového API klíče',
      liveEvidence:
        'Citlivá data zůstávají na lokálním serveru; export pracovního prostoru vynechává hashe tokenů a hesla.',
      recommendedAction:
        'Pro citlivé interní dokumenty ponechte AI_DEFAULT_BACKEND=local-engine nebo interní vLLM v privátní VLAN.',
    },
    {
      techniqueId: 'AML.T0048',
      framework: 'MITRE ATLAS',
      tacticId: 'AML.TA0014',
      tacticName: 'Impact (AI & Infra)',
      name: 'Denial of Service / Latency & Quota Exhaustion',
      status: hasLinkDegradation ? 'action_required' : 'protected',
      riskSeverity: 'medium',
      mitigationId: 'AML.M0004',
      mitigationName: 'Rate Limiting, Token Ceiling & SQM QoS',
      platformControl: 'Serverový rate-limiter, timeout fallback (8 s) a real-time monitor latence/packet-loss',
      liveEvidence: hasLinkDegradation
        ? `Real-time sonda zaznamenala ztrátovost ${latencySummary?.lossPct ?? 0} %, což může destabilizovat SSE a WebSocket duplex.`
        : 'Rate-limiting, lokální fallback a stabilní odezva udržují AI orchestraci dostupnou.',
      recommendedAction: hasLinkDegradation
        ? 'Aplikujte kroky z optimalizátoru zrychlení LAN (kontrola kabeláže/duplexu a fq_codel SQM).'
        : 'Sledujte P95 latenci v záložce Test latence a v modulu Metriky a výkonnost.',
    },
    {
      techniqueId: 'AML.T0007',
      framework: 'MITRE ATLAS',
      tacticId: 'AML.TA0010',
      tacticName: 'Discovery (AI)',
      name: 'Discover AI Artifacts & Local Infrastructure Topology',
      status: hasDiscoveryOrIot ? 'action_required' : 'protected',
      riskSeverity: 'medium',
      mitigationId: 'M1030',
      mitigationName: 'Network Segmentation (VLAN Isolation)',
      platformControl: 'RFC 1918 pasivní analýza + detekce UPnP/SNMP/mDNS a plochých podsítí',
      liveEvidence: hasDiscoveryOrIot
        ? 'V inventuře LAN byly nalezeny discovery protokoly (mDNS/UPnP/SNMP) nebo IoT prvky bez oddělené VLAN.'
        : 'Pasivní inventura neodhalila nekontrolované discovery služby v interním AI segmentu.',
      recommendedAction: hasDiscoveryOrIot
        ? 'Oddělte AI servery, správní rozhraní a IoT senzory do samostatných VLAN s výchozím zákazem mezi zónami.'
        : 'Udržujte inventuru hostů aktuální a pravidelně kontrolujte ACL pravidla.',
    },
    {
      techniqueId: 'AML.T0049',
      framework: 'MITRE ATLAS',
      tacticId: 'AML.TA0004',
      tacticName: 'Initial Access (Infra -> AI)',
      name: 'Exploit Exposed Database or Unencrypted Management Port',
      status: hasExposedDb || hasCleartext ? 'action_required' : lanAnalysis ? 'protected' : 'partial',
      riskSeverity: 'critical',
      mitigationId: 'M1035',
      mitigationName: 'Limit Access to Resource Over Network',
      platformControl: 'Detekce otevřených databázových portů (5432, 3306, 6379) a Telnet/FTP',
      liveEvidence:
        hasExposedDb || hasCleartext
          ? 'V LAN inventuře byl zjištěn exponovaný databázový nebo nešifrovaný správní port.'
          : lanAnalysis
            ? 'Analyzovaná LAN inventura neobsahuje exponované databáze ani Telnet/FTP.'
            : 'Spusťte pasivní analýzu LAN inventury pro plné ověření interních portů.',
      recommendedAction:
        hasExposedDb || hasCleartext
          ? 'Zavažte databáze na localhost nebo aplikační VLAN a okamžitě nahraďte Telnet/FTP šifrovaným SSH/SFTP.'
          : 'Nahrajte aktuální Nmap/CSV/JSON export pro pravidelný audit.',
    },
    {
      techniqueId: 'T1021',
      framework: 'MITRE ATT&CK',
      tacticId: 'TA0008',
      tacticName: 'Lateral Movement',
      name: 'Remote Services Exposure (SMB / RDP / VNC)',
      status: hasLateralOrRemote ? 'action_required' : lanAnalysis ? 'protected' : 'partial',
      riskSeverity: 'high',
      mitigationId: 'M1026',
      mitigationName: 'Privileged Account & Jump-Host Isolation via WireGuard',
      platformControl: 'WireGuard local keygen + detekce portů 445/3389/5900 v LAN inventuře',
      liveEvidence: hasLateralOrRemote
        ? 'Inventura obsahuje otevřené služby SMB nebo RDP/VNC dostupné v interním segmentu.'
        : lanAnalysis
          ? 'Nebyla zjištěna přímá expozice SMB/RDP v analyzované inventuře.'
          : 'Zatím neanalyzováno (spusťte pasivní inventuru LAN pro verifikaci).',
      recommendedAction: hasLateralOrRemote
        ? 'Vynutit SMB signing, zakázat SMBv1 a vzdálenou správu povolit výhradně přes WireGuard VPN.'
        : 'Zachovejte přístup ke správním rozhraním pouze přes WireGuard peer profily.',
    },
    {
      techniqueId: 'T1557',
      framework: 'MITRE ATT&CK',
      tacticId: 'TA0006',
      tacticName: 'Credential Access & MitM',
      name: 'Cleartext Segment Credential Exposure (Telnet / FTP / HTTP)',
      status: hasCleartext ? 'action_required' : 'protected',
      riskSeverity: 'high',
      mitigationId: 'M1041',
      mitigationName: 'Encrypt Sensitive Information & Strict Headers',
      platformControl: 'Helmet-like bezpečnostní hlavičky, HttpOnly cookies, HTTPS/TLS & SSH kontrola',
      liveEvidence: hasCleartext
        ? 'Na lokální síti zůstávají otevřené nešifrované protokoly Telnet, FTP nebo HTTP.'
        : 'Aplikační vrstva používá podepsané cookies, CSP/nosniff hlavičky a žádné cleartext služby nebyly hlášeny.',
      recommendedAction: hasCleartext
        ? 'Odstraňte cleartext démony ze zařízení v inventuře a nasaďte SSH + interní TLS certifikáty.'
        : 'Udržujte X-Content-Type-Options, CSP a šifrovaný přenos OTP přes TLS SMTP.',
    },
  ];

  const protectedCount = entries.filter((e) => e.status === 'protected').length;
  const partialCount = entries.filter((e) => e.status === 'partial').length;
  const actionRequiredCount = entries.filter((e) => e.status === 'action_required').length;

  const weightedSum = entries.reduce((acc, e) => {
    if (e.status === 'protected') return acc + 1;
    if (e.status === 'partial') return acc + 0.5;
    return acc;
  }, 0);
  const overallPosturePct = Math.round((weightedSum / entries.length) * 100);

  const tacticMap = new Map<string, { tacticId: string; tacticName: string; total: number; protectedCount: number }>();
  for (const e of entries) {
    const existing = tacticMap.get(e.tacticId);
    if (!existing) {
      tacticMap.set(e.tacticId, {
        tacticId: e.tacticId,
        tacticName: e.tacticName,
        total: 1,
        protectedCount: e.status === 'protected' ? 1 : 0,
      });
    } else {
      existing.total += 1;
      if (e.status === 'protected') existing.protectedCount += 1;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    overallPosturePct,
    protectedCount,
    partialCount,
    actionRequiredCount,
    tacticsSummary: Array.from(tacticMap.values()),
    entries,
  };
}

export function exportMitreAtlasMarkdown(report: MitreAtlasReport): string {
  const lines: string[] = [
    '# MITRE ATLAS & ATT&CK Obranná matice (COPILOTGEN NEXUS X)',
    '',
    `- Vygenerováno: ${report.generatedAt}`,
    `- Celkové obranné pokrytí: ${report.overallPosturePct} %`,
    `- Chráněno: ${report.protectedCount} | Částečně: ${report.partialCount} | Vyžaduje zásah: ${report.actionRequiredCount}`,
    '',
    '## Přehled technik a protiopatření',
    '',
  ];

  for (const entry of report.entries) {
    lines.push(
      `### ${entry.techniqueId} - ${entry.name} (${entry.framework} · ${entry.tacticId} ${entry.tacticName})`
    );
    lines.push(`- Stav: ${entry.status} | Závažnost: ${entry.riskSeverity.toUpperCase()}`);
    lines.push(`- Protiopatření: ${entry.mitigationId} (${entry.mitigationName})`);
    lines.push(`- Řízení platformy: ${entry.platformControl}`);
    lines.push(`- Zjištění: ${entry.liveEvidence}`);
    lines.push(`- Doporučení: ${entry.recommendedAction}`);
    lines.push('');
  }

  return lines.join('\n');
}
