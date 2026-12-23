import type {
  FindingCategory,
  FindingEffort,
  FindingSeverity,
  LanAnalysisResult,
  LanFinding,
  LanHostRecord,
  LanPortRecord,
  RlAction,
  RlBrainModel,
  RlCurvePoint,
  RlRecommendation,
} from './types.ts';

export const RL_STORAGE_KEY = 'nexus-lan-rl';

const IPV4_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

export function ipv4ToInt(ip: string): number | null {
  if (!IPV4_REGEX.test(ip.trim())) return null;
  const parts = ip.trim().split('.').map(Number);
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

export function isPrivateOrLoopbackIp(ip: string): boolean {
  const num = ipv4ToInt(ip);
  if (num === null) return false;
  const b0 = (num >>> 24) & 0xff;
  const b1 = (num >>> 16) & 0xff;

  if (b0 === 10) return true; // 10.0.0.0/8
  if (b0 === 127) return true; // 127.0.0.0/8 loopback
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return true; // 172.16.0.0/12
  if (b0 === 192 && b1 === 168) return true; // 192.168.0.0/16
  return false;
}

export interface CidrValidationResult {
  valid: boolean;
  error?: string;
}

export function validatePrivateCidr(cidr: string): CidrValidationResult {
  const trimmed = cidr.trim();
  if (!trimmed) {
    return { valid: false, error: 'Zadejte privátní CIDR rozsah (např. 192.168.1.0/24).' };
  }
  const parts = trimmed.split('/');
  if (parts.length !== 2) {
    return { valid: false, error: 'Neplatný formát CIDR. Použijte tvar IP/maska, např. 192.168.1.0/24.' };
  }
  const [ip, prefixStr] = parts;
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) {
    return { valid: false, error: 'Neplatná IPv4 adresa v CIDR rozsahu.' };
  }
  if (!/^\d+$/.test(prefixStr)) {
    return { valid: false, error: 'Neplatná maska podsítě.' };
  }
  const prefix = Number(prefixStr);
  if (prefix < 8 || prefix > 32) {
    return { valid: false, error: 'Maska podsítě musí být mezi /8 a /32.' };
  }

  // Compute network start & end to make sure the entire CIDR block falls inside private/loopback space
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const netStart = (ipInt & mask) >>> 0;
  const netEnd = (netStart | (~mask >>> 0)) >>> 0;

  const startIp = [
    (netStart >>> 24) & 0xff,
    (netStart >>> 16) & 0xff,
    (netStart >>> 8) & 0xff,
    netStart & 0xff,
  ].join('.');
  const endIp = [
    (netEnd >>> 24) & 0xff,
    (netEnd >>> 16) & 0xff,
    (netEnd >>> 8) & 0xff,
    netEnd & 0xff,
  ].join('.');

  if (!isPrivateOrLoopbackIp(startIp) || !isPrivateOrLoopbackIp(endIp)) {
    return {
      valid: false,
      error: 'Veřejné rozsahy nejsou povolené. Použijte privátní síť.',
    };
  }

  return { valid: true };
}

export interface ParsedInventory {
  hosts: LanHostRecord[];
  lineErrors: string[];
}

function normalizePortRecord(
  portNum: number,
  protocol: string,
  state: string,
  service: string,
  version?: string
): LanPortRecord | null {
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
  const proto = protocol.toLowerCase() === 'udp' ? 'udp' : 'tcp';
  const normState =
    state.toLowerCase() === 'filtered'
      ? 'filtered'
      : state.toLowerCase() === 'closed'
        ? 'closed'
        : 'open';
  return {
    port: portNum,
    protocol: proto,
    state: normState,
    service: service.trim() || 'unknown',
    version: version?.trim() || undefined,
  };
}

export function parseLanInventory(rawInput: string): ParsedInventory {
  const trimmed = rawInput.trim();
  const lineErrors: string[] = [];
  const hostMap = new Map<string, LanHostRecord>();

  if (!trimmed) {
    return { hosts: [], lineErrors: ['Vstupní inventura je prázdná.'] };
  }

  const upsertHost = (
    ip: string,
    meta?: { hostname?: string; mac?: string; role?: string },
    portRec?: LanPortRecord | null,
    lineHint?: string
  ) => {
    if (!IPV4_REGEX.test(ip)) {
      lineErrors.push(`${lineHint ? `${lineHint}: ` : ''}Neplatná IPv4 adresa "${ip}".`);
      return;
    }
    if (!isPrivateOrLoopbackIp(ip)) {
      lineErrors.push(
        `${lineHint ? `${lineHint}: ` : ''}Veřejná adresa "${ip}" byla odmítnuta. Povoleny jsou jen privátní rozsahy.`
      );
      return;
    }
    let existing = hostMap.get(ip);
    if (!existing) {
      existing = {
        ip,
        hostname: meta?.hostname,
        mac: meta?.mac,
        role: meta?.role,
        ports: [],
      };
      hostMap.set(ip, existing);
    } else {
      if (meta?.hostname && !existing.hostname) existing.hostname = meta.hostname;
      if (meta?.mac && !existing.mac) existing.mac = meta.mac;
      if (meta?.role && !existing.role) existing.role = meta.role;
    }
    if (portRec) {
      const dup = existing.ports.some(
        (p) => p.port === portRec.port && p.protocol === portRec.protocol
      );
      if (!dup) existing.ports.push(portRec);
    }
  };

  // 1. Try JSON first if it begins with { or [
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const items = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { hosts?: unknown[] }).hosts)
          ? (parsed as { hosts: unknown[] }).hosts
          : [parsed];

      items.forEach((item, idx) => {
        if (!item || typeof item !== 'object') {
          lineErrors.push(`JSON záznam #${idx + 1}: Očekáván objekt hosta.`);
          return;
        }
        const obj = item as Record<string, unknown>;
        const ip = String(obj.ip ?? obj.host ?? '').trim();
        if (!ip) {
          lineErrors.push(`JSON záznam #${idx + 1}: Chybí pole ip.`);
          return;
        }
        const meta = {
          hostname: typeof obj.hostname === 'string' ? obj.hostname : undefined,
          mac: typeof obj.mac === 'string' ? obj.mac : undefined,
          role: typeof obj.role === 'string' ? obj.role : undefined,
        };
        if (Array.isArray(obj.ports) && obj.ports.length > 0) {
          obj.ports.forEach((pItem) => {
            if (typeof pItem === 'number') {
              upsertHost(ip, meta, normalizePortRecord(pItem, 'tcp', 'open', 'unknown'), `JSON #${idx + 1}`);
            } else if (pItem && typeof pItem === 'object') {
              const po = pItem as Record<string, unknown>;
              const pr = normalizePortRecord(
                Number(po.port),
                String(po.protocol ?? 'tcp'),
                String(po.state ?? 'open'),
                String(po.service ?? 'unknown'),
                typeof po.version === 'string' ? po.version : undefined
              );
              if (!pr) {
                lineErrors.push(`JSON záznam #${idx + 1}: Neplatný port "${String(po.port)}".`);
              } else {
                upsertHost(ip, meta, pr, `JSON #${idx + 1}`);
              }
            }
          });
        } else if (obj.port !== undefined) {
          const pr = normalizePortRecord(
            Number(obj.port),
            String(obj.protocol ?? 'tcp'),
            String(obj.state ?? 'open'),
            String(obj.service ?? 'unknown'),
            typeof obj.version === 'string' ? obj.version : undefined
          );
          if (!pr) {
            lineErrors.push(`JSON záznam #${idx + 1}: Neplatný port "${String(obj.port)}".`);
          } else {
            upsertHost(ip, meta, pr, `JSON #${idx + 1}`);
          }
        } else {
          upsertHost(ip, meta, null, `JSON #${idx + 1}`);
        }
      });
      return { hosts: Array.from(hostMap.values()), lineErrors };
    } catch {
      lineErrors.push('Vstup začíná jako JSON, ale nepodařilo se jej rozparsovat. Zkontrolujte syntaxi.');
      return { hosts: [], lineErrors };
    }
  }

  // 2. Line-by-line Nmap / CSV / plain line parser
  const lines = trimmed.split(/\r?\n/);
  let currentNmapIp: string | null = null;
  let isCsvMode = false;

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;

    // Detect CSV header
    if (
      lineNo <= 2 &&
      /^(ip|host)\s*,\s*port/i.test(line)
    ) {
      isCsvMode = true;
      return;
    }

    // Nmap: "Nmap scan report for router (192.168.1.5)" or "Nmap scan report for 192.168.1.5"
    const nmapReportMatch = line.match(
      /^Nmap scan report for\s+(?:([^\s(]+)\s+\(([^)]+)\)|([^\s]+))$/i
    );
    if (nmapReportMatch) {
      const hostname = nmapReportMatch[1] || undefined;
      const ip = (nmapReportMatch[2] || nmapReportMatch[3] || '').trim();
      currentNmapIp = ip;
      upsertHost(ip, { hostname }, null, `Řádek ${lineNo}`);
      return;
    }

    // Nmap grepable / Host line: "Host: 192.168.1.5 (router)" or "Host: 192.168.1.5"
    const hostLineMatch = line.match(/^Host:\s*([^\s(]+)(?:\s+\(([^)]*)\))?/i);
    if (hostLineMatch) {
      const ip = hostLineMatch[1].trim();
      const hostname = hostLineMatch[2]?.trim() || undefined;
      currentNmapIp = ip;
      upsertHost(ip, { hostname }, null, `Řádek ${lineNo}`);
      return;
    }

    // MAC Address line in Nmap output
    const macMatch = line.match(/^MAC Address:\s*([0-9A-Fa-f:]{17})(?:\s+\(([^)]+)\))?/i);
    if (macMatch && currentNmapIp) {
      upsertHost(
        currentNmapIp,
        { mac: macMatch[1].toUpperCase(), role: macMatch[2]?.trim() },
        null,
        `Řádek ${lineNo}`
      );
      return;
    }

    // Skip harmless Nmap boilerplate lines
    if (
      /^(Starting Nmap|Host is up|Not shown:|PORT\s+STATE|Nmap done|Service Info:|Latency:)/i.test(
        line
      )
    ) {
      return;
    }

    // Line format: "IP 22/tcp open ssh [version]"
    const ipPortMatch = line.match(
      /^(\d{1,3}(?:\.\d{1,3}){3})\s+(\d{1,5})\/(tcp|udp)\s+(open|filtered|closed)\s+([^\s]+)(?:\s+(.*))?$/i
    );
    if (ipPortMatch) {
      const [, ip, portStr, proto, state, service, version] = ipPortMatch;
      const pr = normalizePortRecord(Number(portStr), proto, state, service, version);
      if (!pr) {
        lineErrors.push(`Řádek ${lineNo}: Neplatné číslo portu "${portStr}".`);
      } else {
        upsertHost(ip, undefined, pr, `Řádek ${lineNo}`);
      }
      return;
    }

    // Nmap port line under current host: "22/tcp open ssh [OpenSSH 8.9]"
    const portLineMatch = line.match(
      /^(\d{1,5})\/(tcp|udp)\s+(open|filtered|closed)\s+([^\s]+)(?:\s+(.*))?$/i
    );
    if (portLineMatch) {
      if (!currentNmapIp) {
        lineErrors.push(`Řádek ${lineNo}: Port "${line}" nemá nadřazený řádek hosta.`);
        return;
      }
      const [, portStr, proto, state, service, version] = portLineMatch;
      const pr = normalizePortRecord(Number(portStr), proto, state, service, version);
      if (!pr) {
        lineErrors.push(`Řádek ${lineNo}: Neplatné číslo portu "${portStr}".`);
      } else {
        upsertHost(currentNmapIp, undefined, pr, `Řádek ${lineNo}`);
      }
      return;
    }

    // CSV or comma-separated: "ip,port,protocol,service,state[,role,hostname,mac]"
    if (isCsvMode || line.includes(',')) {
      const cols = line.split(',').map((c) => c.trim());
      if (cols.length >= 2) {
        const ip = cols[0];
        const portNum = Number(cols[1]);
        const proto = cols[2] || 'tcp';
        const service = cols[3] || 'unknown';
        const state = cols[4] || 'open';
        const role = cols[5] || undefined;
        const hostname = cols[6] || undefined;
        const mac = cols[7] || undefined;

        const pr = normalizePortRecord(portNum, proto, state, service);
        if (!pr) {
          lineErrors.push(`Řádek ${lineNo}: Neplatný port "${cols[1]}" v CSV záznamu.`);
        } else {
          upsertHost(ip, { role, hostname, mac }, pr, `Řádek ${lineNo}`);
        }
        return;
      }
    }

    lineErrors.push(`Řádek ${lineNo}: Nerozpoznaný formát záznamu "${line.slice(0, 60)}".`);
  });

  return {
    hosts: Array.from(hostMap.values()),
    lineErrors,
  };
}

export function analyzeLanInventory(
  cidr: string,
  rawInput: string
): LanAnalysisResult {
  const parsed = parseLanInventory(rawInput);
  const findings: LanFinding[] = [];
  let seq = 1;
  const nextId = () => `FND-${String(seq++).padStart(3, '0')}`;

  const hosts = parsed.hosts;
  const openPortCount = hosts.reduce(
    (sum, h) => sum + h.ports.filter((p) => p.state === 'open').length,
    0
  );

  for (const host of hosts) {
    const isIotLike =
      /iot|cam|sensor|printer|tv|esp|plug/i.test(host.role ?? '') ||
      /iot|cam|esp|printer|smart/i.test(host.hostname ?? '');
    const isUnknown = !host.hostname && !host.role;

    if (isUnknown) {
      findings.push({
        id: nextId(),
        severity: 'low',
        category: 'inventory',
        host: host.ip,
        title: 'Neidentifikované zařízení bez role nebo hostname',
        evidence: `Host ${host.ip} nemá v inventuře uvedenou roli ani hostname.`,
        impact: 'Zhoršuje přehled o aktivech a zpomaluje reakci při incidentu.',
        remediation: 'Doplňte vlastníka, DHCP rezervaci a popis role do inventury aktiv.',
        effort: 'low',
      });
    }

    for (const p of host.ports) {
      if (p.state !== 'open') continue;
      const svc = p.service.toLowerCase();

      if (p.port === 23 || svc.includes('telnet')) {
        findings.push({
          id: nextId(),
          severity: 'critical',
          category: 'cleartext',
          host: host.ip,
          port: p.port,
          title: 'Nešifrovaná správa přes Telnet',
          evidence: `${host.ip} má otevřený port ${p.port}/${p.protocol} (${p.service}).`,
          impact: 'Přihlašovací údaje a příkazy procházejí sítí v čitelné podobě.',
          remediation: 'Vypněte službu Telnet na rozhraní zařízení a nahraďte ji SSH s klíči.',
          effort: 'low',
        });
      } else if (p.port === 21 || svc === 'ftp') {
        findings.push({
          id: nextId(),
          severity: 'high',
          category: 'cleartext',
          host: host.ip,
          port: p.port,
          title: 'Nešifrovaný přenos souborů přes FTP',
          evidence: `${host.ip} vystavuje ${p.port}/${p.protocol} (${p.service}).`,
          impact: 'Hesla i přenášené soubory lze v lokálním segmentu odposlechnout.',
          remediation: 'Nahraďte FTP protokolem SFTP nebo FTPS a omezte přístup ACL.',
          effort: 'medium',
        });
      } else if (p.port === 445 || p.port === 139 || svc.includes('smb') || svc.includes('microsoft-ds')) {
        findings.push({
          id: nextId(),
          severity: 'high',
          category: 'lateral',
          host: host.ip,
          port: p.port,
          title: 'Exponovaná služba SMB v lokální síti',
          evidence: `${host.ip} má otevřený port ${p.port}/${p.protocol} (${p.service}).`,
          impact: 'Zvyšuje riziko laterálního pohybu mezi stanicemi a šíření ransomwaru.',
          remediation: 'Vypněte SMBv1, vyžadujte podepisování SMB a omezte port 445 firewall pravidlem jen na správní VLAN.',
          effort: 'medium',
        });
      } else if (p.port === 3389 || p.port === 5900 || svc.includes('rdp') || svc.includes('vnc')) {
        findings.push({
          id: nextId(),
          severity: 'high',
          category: 'remote',
          host: host.ip,
          port: p.port,
          title: `Otevřená vzdálená plocha (${p.service.toUpperCase()})`,
          evidence: `${host.ip} naslouchá na portu ${p.port}/${p.protocol}.`,
          impact: 'Cíl pro zkoušení přihlašovacích údajů a laterální posun v síti.',
          remediation: 'Omezte přístup pouze přes WireGuard VPN nebo jump host s MFA.',
          effort: 'medium',
        });
      } else if (
        [3306, 5432, 6379, 27017, 1433].includes(p.port) ||
        /mysql|postgres|redis|mongo|mssql/.test(svc)
      ) {
        findings.push({
          id: nextId(),
          severity: 'critical',
          category: 'database',
          host: host.ip,
          port: p.port,
          title: `Exponovaný databázový port (${p.service})`,
          evidence: `${host.ip} vystavuje databázi na portu ${p.port}/${p.protocol}.`,
          impact: 'Přímý přístup k datové vrstvě bez izolace aplikační sítě.',
          remediation: 'Zavažte databázi na localhost nebo dedikovanou aplikační podsíť a povolte TLS.',
          effort: 'high',
        });
      } else if (isIotLike && [22, 80, 443, 8080, 8443, 161].includes(p.port)) {
        findings.push({
          id: nextId(),
          severity: 'high',
          category: 'management',
          host: host.ip,
          port: p.port,
          title: 'Správní rozhraní dostupné na IoT zařízení',
          evidence: `Zařízení ${host.ip} (${host.role || host.hostname}) má otevřený správní port ${p.port}.`,
          impact: 'Kompromitace IoT prvku umožní útočníkovi přístup do hlavní sítě.',
          remediation: 'Přesuňte IoT prvek do izolované VLAN bez přístupu ke správním portům ze stanic.',
          effort: 'high',
        });
      } else if ([161, 1900, 5353].includes(p.port) || /snmp|upnp|mdns/.test(svc)) {
        findings.push({
          id: nextId(),
          severity: 'medium',
          category: 'discovery',
          host: host.ip,
          port: p.port,
          title: `Aktivní discovery nebo starší správní protokol (${p.service})`,
          evidence: `${host.ip} hlásí port ${p.port}/${p.protocol} (${p.service}).`,
          impact: 'Odhaluje topologii zařízení a usnadňuje mapování sítě.',
          remediation: 'Zakažte UPnP/SNMPv1-v2c, případně přejděte na SNMPv3 s ověřením.',
          effort: 'low',
        });
      } else if (p.port === 80 || p.port === 8080) {
        findings.push({
          id: nextId(),
          severity: 'medium',
          category: 'exposure',
          host: host.ip,
          port: p.port,
          title: 'Nešifrované HTTP rozhraní v LAN',
          evidence: `${host.ip} vystavuje HTTP na portu ${p.port}.`,
          impact: 'Relace správce nebo formuláře mohou být zachyceny v lokálním segmentu.',
          remediation: 'Přesměrujte rozhraní na HTTPS s interním certifikátem.',
          effort: 'low',
        });
      } else if (host.ports.filter((x) => x.state === 'open').length >= 5 && p.port === host.ports[0]?.port) {
        findings.push({
          id: nextId(),
          severity: 'medium',
          category: 'surface',
          host: host.ip,
          title: 'Zvýšená útočná plocha hostitele',
          evidence: `${host.ip} má ${host.ports.filter((x) => x.state === 'open').length} otevřených portů.`,
          impact: 'Nadbytečné služby zvyšují pravděpodobnost zranitelnosti v provozu.',
          remediation: 'Proveďte revizi služeb a uzavřete nevyužívané démony.',
          effort: 'medium',
        });
      }
    }
  }

  // Flat network / missing segmentation check across multiple hosts
  if (hosts.length >= 3) {
    const subnets = new Set(
      hosts.map((h) => h.ip.split('.').slice(0, 3).join('.'))
    );
    const hasIotOrDb = findings.some(
      (f) => f.category === 'management' || f.category === 'database'
    );
    if (subnets.size === 1 && hasIotOrDb) {
      findings.push({
        id: nextId(),
        severity: 'high',
        category: 'segmentation',
        host: cidr,
        title: 'Plochá síť bez viditelné VLAN segmentace',
        evidence: `Všech ${hosts.length} analyzovaných prvků leží ve stejném /24 segmentu včetně IoT nebo databází.`,
        impact: 'Chybí oddělení důvěryhodných stanic, serverů a IoT prvků.',
        remediation: 'Navrhněte oddělené VLAN pro správu, servery, uživatele a IoT s výchozím zákazem mezi zónami.',
        effort: 'high',
      });
    } else if (hosts.length >= 2 && findings.length === 0) {
      findings.push({
        id: nextId(),
        severity: 'low',
        category: 'architecture',
        host: cidr,
        title: 'Ověřte dokumentaci firewallových pravidel mezi zónami',
        evidence: `Analyzováno ${hosts.length} prvků bez kritických portů.`,
        impact: 'Preventivní kontrola udržitelnosti konfigurace.',
        remediation: 'Udržujte inventuru aktuální a pravidelně kontrolujte ACL.',
        effort: 'low',
      });
    }
  }

  // Compute risk score 0..100
  const weightMap: Record<FindingSeverity, number> = {
    critical: 24,
    high: 14,
    medium: 7,
    low: 3,
  };
  const rawScore = findings.reduce((sum, f) => sum + weightMap[f.severity], 0);
  const riskScore = Math.min(100, rawScore);

  const grade: LanAnalysisResult['grade'] =
    riskScore <= 15
      ? 'A'
      : riskScore <= 30
        ? 'B'
        : riskScore <= 50
          ? 'C'
          : riskScore <= 75
            ? 'D'
            : 'F';

  const summary =
    hosts.length === 0
      ? 'Nepodařilo se načíst žádného platného privátního hosta.'
      : `Pasivní analýza rozsahu ${cidr} vyhodnotila ${hosts.length} hostů a ${openPortCount} otevřených portů. Zjištěno ${findings.length} nálezů se skóre rizika ${riskScore}/100 (známka ${grade}).`;

  return {
    cidr,
    autonomy: 'Plánovat',
    hostCount: hosts.length,
    openPortCount,
    riskScore,
    grade,
    hosts,
    findings,
    lineErrors: parsed.lineErrors,
    summary,
  };
}

// ============================================================
// Offline RL Brain (45-state tabular Q-learning engine)
// ============================================================

export const RL_ACTIONS: RlAction[] = ['fix-now', 'schedule', 'monitor', 'accept'];

export const RL_ACTION_LABELS: Record<RlAction, string> = {
  'fix-now': 'Opravit ihned',
  schedule: 'Naplánovat opravu',
  monitor: 'Monitorovat',
  accept: 'Akceptovat riziko',
};

const SEVERITY_BUCKETS = ['high', 'medium', 'low'] as const;
const CATEGORY_FAMILIES = [
  'cleartext_remote',
  'lateral_db',
  'management_iot',
  'discovery_surface',
  'segmentation_arch',
] as const;
const EFFORT_BUCKETS: FindingEffort[] = ['low', 'medium', 'high'];

export function mapSeverityBucket(sev: FindingSeverity): (typeof SEVERITY_BUCKETS)[number] {
  if (sev === 'critical' || sev === 'high') return 'high';
  if (sev === 'medium') return 'medium';
  return 'low';
}

export function mapCategoryFamily(cat: FindingCategory): (typeof CATEGORY_FAMILIES)[number] {
  if (cat === 'cleartext' || cat === 'remote') return 'cleartext_remote';
  if (cat === 'lateral' || cat === 'database') return 'lateral_db';
  if (cat === 'management' || cat === 'exposure') return 'management_iot';
  if (cat === 'discovery' || cat === 'surface' || cat === 'inventory') return 'discovery_surface';
  return 'segmentation_arch';
}

export function getStateKey(
  sev: FindingSeverity,
  cat: FindingCategory,
  effort: FindingEffort
): string {
  return `${mapSeverityBucket(sev)}:${mapCategoryFamily(cat)}:${effort}`;
}

export function getAll45States(): string[] {
  const keys: string[] = [];
  for (const s of SEVERITY_BUCKETS) {
    for (const c of CATEGORY_FAMILIES) {
      for (const e of EFFORT_BUCKETS) {
        keys.push(`${s}:${c}:${e}`);
      }
    }
  }
  return keys;
}

export function createInitialRlModel(): RlBrainModel {
  const qTable: Record<string, Record<RlAction, number>> = {};
  for (const state of getAll45States()) {
    qTable[state] = {
      'fix-now': 0,
      schedule: 0,
      monitor: 0,
      accept: 0,
    };
  }
  return {
    version: '1.0-offline-q',
    episodes: 0,
    alpha: 0.25,
    feedbackCount: 0,
    successRate: 0,
    avgReward: 0,
    stateCount: Object.keys(qTable).length, // 45
    qTable,
    curve: [],
    updatedAt: new Date().toISOString(),
  };
}

function getBaseScores(
  sevBucket: (typeof SEVERITY_BUCKETS)[number],
  catFamily: (typeof CATEGORY_FAMILIES)[number],
  effort: FindingEffort
): Record<RlAction, number> {
  const sevWeight = sevBucket === 'high' ? 0.85 : sevBucket === 'medium' ? 0.45 : 0.2;
  const exposureBonus =
    catFamily === 'cleartext_remote' || catFamily === 'lateral_db'
      ? 0.18
      : catFamily === 'management_iot'
        ? 0.12
        : 0.04;
  const effortPenalty = effort === 'high' ? 0.35 : effort === 'medium' ? 0.18 : 0.02;

  return {
    'fix-now': Number((sevWeight + exposureBonus - effortPenalty * 1.1).toFixed(3)),
    schedule: Number((sevWeight * 0.7 + exposureBonus * 0.5 + 0.12 - effortPenalty * 0.2).toFixed(3)),
    monitor: Number(((1 - sevWeight) * 0.55 + 0.16).toFixed(3)),
    accept: Number(((1 - sevWeight) * 0.5 - exposureBonus * 0.4).toFixed(3)),
  };
}

export function recommendRlAction(
  model: RlBrainModel,
  finding: Pick<LanFinding, 'severity' | 'category' | 'effort'>
): RlRecommendation {
  const stateKey = getStateKey(finding.severity, finding.category, finding.effort);
  const sevBucket = mapSeverityBucket(finding.severity);
  const catFamily = mapCategoryFamily(finding.category);
  const bases = getBaseScores(sevBucket, catFamily, finding.effort);
  const qRow = model.qTable[stateKey] ?? {
    'fix-now': 0,
    schedule: 0,
    monitor: 0,
    accept: 0,
  };

  let bestAction: RlAction = 'schedule';
  let bestTotal = -Infinity;
  let secondTotal = -Infinity;

  for (const action of RL_ACTIONS) {
    const total = bases[action] + qRow[action];
    if (total > bestTotal) {
      secondTotal = bestTotal;
      bestTotal = total;
      bestAction = action;
    } else if (total > secondTotal) {
      secondTotal = total;
    }
  }

  const margin = Math.max(0, bestTotal - (secondTotal === -Infinity ? 0 : secondTotal));
  const rawConf = 0.45 + Math.min(0.4, margin * 0.55) + Math.min(0.13, (model.episodes / 1800) * 0.13);
  const confidence = Number(Math.min(0.98, Math.max(0.35, rawConf)).toFixed(2));

  return {
    stateKey,
    action: bestAction,
    actionLabel: RL_ACTION_LABELS[bestAction],
    confidence,
    baseScore: bases[bestAction],
    learnedValue: Number(qRow[bestAction].toFixed(3)),
    totalScore: Number(bestTotal.toFixed(3)),
  };
}

export function applyOperatorFeedback(
  model: RlBrainModel,
  finding: Pick<LanFinding, 'severity' | 'category' | 'effort'>,
  recommendedAction: RlAction,
  feedbackType: 'resolved' | 'false-positive'
): RlBrainModel {
  const stateKey = getStateKey(finding.severity, finding.category, finding.effort);
  const nextQTable: Record<string, Record<RlAction, number>> = {
    ...model.qTable,
    [stateKey]: {
      ...(model.qTable[stateKey] ?? {
        'fix-now': 0,
        schedule: 0,
        monitor: 0,
        accept: 0,
      }),
    },
  };

  const alpha = 0.25;
  if (feedbackType === 'resolved') {
    const reward = 1.0;
    const oldQ = nextQTable[stateKey][recommendedAction];
    nextQTable[stateKey][recommendedAction] = Number(
      (oldQ + alpha * (reward - oldQ)).toFixed(4)
    );
  } else {
    // False positive: penalize aggressive action and reinforce monitor/accept
    const penaltyReward = recommendedAction === 'fix-now' || recommendedAction === 'schedule' ? -0.6 : 0.6;
    const oldQ = nextQTable[stateKey][recommendedAction];
    nextQTable[stateKey][recommendedAction] = Number(
      (oldQ + alpha * (penaltyReward - oldQ)).toFixed(4)
    );
    const oldAccept = nextQTable[stateKey].accept;
    nextQTable[stateKey].accept = Number((oldAccept + alpha * (0.8 - oldAccept)).toFixed(4));
  }

  return {
    ...model,
    alpha,
    feedbackCount: model.feedbackCount + 1,
    qTable: nextQTable,
    updatedAt: new Date().toISOString(),
  };
}

function optimalActionForSyntheticState(
  sevBucket: (typeof SEVERITY_BUCKETS)[number],
  catFamily: (typeof CATEGORY_FAMILIES)[number],
  effort: FindingEffort
): RlAction {
  if (sevBucket === 'high') {
    if (catFamily === 'cleartext_remote' || catFamily === 'lateral_db') {
      return effort === 'high' ? 'schedule' : 'fix-now';
    }
    return effort === 'low' ? 'fix-now' : 'schedule';
  }
  if (sevBucket === 'medium') {
    return effort === 'low' ? 'schedule' : 'monitor';
  }
  return catFamily === 'discovery_surface' || effort === 'high' ? 'accept' : 'monitor';
}

export function trainRlBrain(existing?: RlBrainModel): RlBrainModel {
  const baseModel = existing ? { ...existing } : createInitialRlModel();
  const qTable: Record<string, Record<RlAction, number>> = {};
  for (const s of getAll45States()) {
    qTable[s] = {
      ...(baseModel.qTable[s] ?? {
        'fix-now': 0,
        schedule: 0,
        monitor: 0,
        accept: 0,
      }),
    };
  }

  const totalEpisodes = 1800;
  const alpha = 0.22;
  const startEps = 0.35;
  const endEps = 0.06;
  const allStates = getAll45States();

  // Deterministic PRNG (Mulberry32) so training is reproducible and fast
  let seed = 0x51a7b391 + baseModel.episodes;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const recentRewards: number[] = [];
  const recentSuccesses: number[] = [];
  const curve: RlCurvePoint[] = [];

  for (let ep = 1; ep <= totalEpisodes; ep++) {
    const progress = (ep - 1) / (totalEpisodes - 1);
    const epsilon = startEps + (endEps - startEps) * progress;

    const stateKey = allStates[Math.floor(rand() * allStates.length)];
    const [sevBucket, catFamily, effort] = stateKey.split(':') as [
      (typeof SEVERITY_BUCKETS)[number],
      (typeof CATEGORY_FAMILIES)[number],
      FindingEffort,
    ];
    const bases = getBaseScores(sevBucket, catFamily, effort);
    const qRow = qTable[stateKey];

    let chosenAction: RlAction;
    if (rand() < epsilon) {
      chosenAction = RL_ACTIONS[Math.floor(rand() * RL_ACTIONS.length)];
    } else {
      chosenAction = RL_ACTIONS.reduce((best, act) =>
        bases[act] + qRow[act] > bases[best] + qRow[best] ? act : best
      );
    }

    const optimal = optimalActionForSyntheticState(sevBucket, catFamily, effort);
    const isOptimal = chosenAction === optimal;

    // Reward shaping: strong positive reward for optimal, modest credit for adjacent safe action, clear penalty for wrong choice
    let reward = 0;
    if (isOptimal) {
      reward = 1.0;
    } else if (
      (optimal === 'fix-now' && chosenAction === 'schedule') ||
      (optimal === 'schedule' && chosenAction === 'fix-now') ||
      (optimal === 'monitor' && chosenAction === 'accept') ||
      (optimal === 'accept' && chosenAction === 'monitor')
    ) {
      reward = 0.25;
    } else if (sevBucket === 'high' && chosenAction === 'accept') {
      reward = -0.9;
    } else {
      reward = -0.45;
    }

    qRow[chosenAction] = Number(
      (qRow[chosenAction] + alpha * (reward - qRow[chosenAction])).toFixed(4)
    );

    recentRewards.push(reward);
    recentSuccesses.push(isOptimal ? 1 : 0);
    if (recentRewards.length > 80) recentRewards.shift();
    if (recentSuccesses.length > 80) recentSuccesses.shift();

    if (ep % 150 === 0) {
      const sr =
        recentSuccesses.reduce((a, b) => a + b, 0) / recentSuccesses.length;
      const ar =
        recentRewards.reduce((a, b) => a + b, 0) / recentRewards.length;
      curve.push({
        episode: baseModel.episodes + ep,
        successRate: Number((sr * 100).toFixed(1)),
        avgReward: Number(ar.toFixed(3)),
      });
    }
  }

  const finalSuccess =
    recentSuccesses.reduce((a, b) => a + b, 0) / recentSuccesses.length;
  const finalReward =
    recentRewards.reduce((a, b) => a + b, 0) / recentRewards.length;

  return {
    version: '1.0-offline-q',
    episodes: baseModel.episodes + totalEpisodes,
    alpha,
    feedbackCount: baseModel.feedbackCount,
    successRate: Number((finalSuccess * 100).toFixed(1)),
    avgReward: Number(finalReward.toFixed(3)),
    stateCount: allStates.length, // 45
    qTable,
    curve,
    updatedAt: new Date().toISOString(),
  };
}

export function exportLanPlanMarkdown(
  analysis: LanAnalysisResult,
  rlModel: RlBrainModel
): string {
  const lines: string[] = [
    `# Plán nápravy LAN (${analysis.cidr})`,
    '',
    '> Upozornění: Tento plán je návrh ke schválení člověkem. Nástroj neprovádí aktivní skeny ani zásahy v síti.',
    '',
    `- Režim autonomie: ${analysis.autonomy}`,
    `- Analyzovaných hostů: ${analysis.hostCount}`,
    `- Otevřených portů: ${analysis.openPortCount}`,
    `- Rizikové skóre: ${analysis.riskScore}/100 (Známka ${analysis.grade})`,
    '',
    '## Prioritizované nálezy',
    '',
  ];

  const sorted = [...analysis.findings].sort((a, b) => {
    const rank: Record<FindingSeverity, number> = {
      critical: 4,
      high: 3,
      medium: 2,
      low: 1,
    };
    return rank[b.severity] - rank[a.severity];
  });

  for (const f of sorted) {
    const rec = recommendRlAction(rlModel, f);
    lines.push(`### ${f.id} - ${f.title} [${f.severity.toUpperCase()}]`);
    lines.push(`- Hostitel: ${f.host}${f.port ? `:${f.port}` : ''}`);
    lines.push(`- Kategorie: ${f.category} | Náročnost: ${f.effort}`);
    lines.push(`- Doporučení RL Brainu: ${rec.actionLabel} (jistota ${Math.round(rec.confidence * 100)} %)`);
    lines.push(`- Důkaz: ${f.evidence}`);
    lines.push(`- Dopad: ${f.impact}`);
    lines.push(`- Navržená oprava: ${f.remediation}`);
    lines.push('');
  }

  return lines.join('\n');
}
