import {
  ipv4ToInt,
  isPrivateOrLoopbackIp,
  validatePrivateCidr,
} from './lanRecon.ts';
import type { LanAnalysisResult, LanFinding, LanHostRecord } from './types.ts';

export interface LatencySample {
  seq: number;
  rttMs: number | null;
  ok: boolean;
  statusCode: number;
  timestamp: string;
  target: string;
}

export interface LatencySummary {
  sent: number;
  received: number;
  lost: number;
  lossPct: number;
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  jitterMs: number;
  mosScore: number;
  healthLabel: 'Optimální' | 'Stabilní' | 'Zvýšený jitter' | 'Degradace linky';
}

export interface ParsedPingTelemetry {
  rtts: number[];
  transmitted: number;
  received: number;
  lossPct: number;
  summary: LatencySummary;
}

export interface PrivateIpSkillAudit {
  valid: boolean;
  error?: string;
  normalizedTarget: string;
  ip: string;
  prefix: number;
  scopeLabel: string;
  networkAddress: string;
  broadcastAddress: string;
  netmask: string;
  wildcardMask: string;
  firstUsableHost: string;
  lastUsableHost: string;
  usableHosts: number;
  ptrRecord: string;
  matchedHosts: LanHostRecord[];
  matchedFindings: LanFinding[];
  localAuditCommands: Array<{ title: string; platform: string; command: string }>;
}

export interface LanAccelerationCard {
  id: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  category: 'latency' | 'packet_loss' | 'mtu_wireguard' | 'broadcast_vlan' | 'tcp_dns';
  title: string;
  triggerReason: string;
  expectedGain: string;
  actionSummary: string;
  configSnippet: string;
}

export type LanLinkProfile = 'lan_ethernet' | 'wifi_office' | 'wireguard';

function intToIpv4(num: number): string {
  return [
    (num >>> 24) & 0xff,
    (num >>> 16) & 0xff,
    (num >>> 8) & 0xff,
    num & 0xff,
  ].join('.');
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

export function computeLatencySummary(samples: LatencySample[]): LatencySummary {
  const sent = samples.length;
  const okRtts = samples
    .filter((s) => s.ok && typeof s.rttMs === 'number' && Number.isFinite(s.rttMs) && s.rttMs >= 0)
    .map((s) => s.rttMs as number);
  const received = okRtts.length;
  const lost = Math.max(0, sent - received);
  const lossPct = sent > 0 ? Number(((lost / sent) * 100).toFixed(1)) : 0;

  if (received === 0) {
    return {
      sent,
      received: 0,
      lost,
      lossPct,
      minMs: 0,
      avgMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      maxMs: 0,
      jitterMs: 0,
      mosScore: sent === 0 ? 4.5 : 1.0,
      healthLabel: sent === 0 ? 'Optimální' : 'Degradace linky',
    };
  }

  const sorted = [...okRtts].sort((a, b) => a - b);
  const minMs = Number(sorted[0].toFixed(1));
  const maxMs = Number(sorted[sorted.length - 1].toFixed(1));
  const avgRaw = okRtts.reduce((acc, n) => acc + n, 0) / received;
  const avgMs = Number(avgRaw.toFixed(1));
  const p50Ms = Number(quantile(sorted, 0.5).toFixed(1));
  const p95Ms = Number(quantile(sorted, 0.95).toFixed(1));

  // RFC 3550 smoothed interarrival jitter
  let jitter = 0;
  for (let i = 1; i < okRtts.length; i++) {
    const diff = Math.abs(okRtts[i] - okRtts[i - 1]);
    jitter = jitter + (diff - jitter) / 16;
  }
  // Mean deviation fallback so short runs (2-8 probes) reflect immediate variance clearly
  if (okRtts.length > 1 && okRtts.length <= 10) {
    let diffSum = 0;
    for (let i = 1; i < okRtts.length; i++) {
      diffSum += Math.abs(okRtts[i] - okRtts[i - 1]);
    }
    jitter = diffSum / (okRtts.length - 1);
  }
  const jitterMs = Number(jitter.toFixed(1));

  // Simplified E-model R-factor -> MOS 1.0..4.5
  const effectiveLatency = avgRaw + jitter * 2 + 10;
  const rBase = effectiveLatency < 160 ? 93.2 - effectiveLatency / 40 : 93.2 - (effectiveLatency - 120) / 10;
  const rFactor = Math.max(0, Math.min(100, rBase - lossPct * 2.5));
  const mosRaw =
    1 + 0.035 * rFactor + 0.000007 * rFactor * (rFactor - 60) * (100 - rFactor);
  const mosScore = Number(Math.max(1, Math.min(4.5, mosRaw)).toFixed(2));

  let healthLabel: LatencySummary['healthLabel'] = 'Optimální';
  if (lossPct >= 2 || avgMs > 120) {
    healthLabel = 'Degradace linky';
  } else if (jitterMs >= 15 || p95Ms > Math.max(25, avgMs * 2.2)) {
    healthLabel = 'Zvýšený jitter';
  } else if (avgMs > 25 || lossPct > 0) {
    healthLabel = 'Stabilní';
  }

  return {
    sent,
    received,
    lost,
    lossPct,
    minMs,
    avgMs,
    p50Ms,
    p95Ms,
    maxMs,
    jitterMs,
    mosScore,
    healthLabel,
  };
}

export function parsePingOrMtrOutput(raw: string): ParsedPingTelemetry {
  const rtts: number[] = [];
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const match = line.match(/time[=<]\s*([0-9]+(?:[.,][0-9]+)?)\s*ms/i);
    if (match) {
      const val = Number(match[1].replace(',', '.'));
      if (Number.isFinite(val) && val >= 0) {
        rtts.push(val);
      }
    }
  }

  let transmitted = rtts.length;
  let received = rtts.length;
  let lossPct = 0;

  const summaryMatch = raw.match(
    /(\d+)\s+packets?\s+transmitted,\s+(\d+)\s+(?:packets?\s+)?received(?:,\s+([0-9.]+)%\s+packet\s+loss)?/i
  );
  if (summaryMatch) {
    transmitted = Number(summaryMatch[1]);
    received = Number(summaryMatch[2]);
    lossPct =
      summaryMatch[3] !== undefined
        ? Number(summaryMatch[3])
        : transmitted > 0
          ? Number((((transmitted - received) / transmitted) * 100).toFixed(1))
          : 0;
  } else {
    const winMatch = raw.match(/Sent\s*=\s*(\d+),\s*Received\s*=\s*(\d+),\s*Lost\s*=\s*(\d+)/i);
    if (winMatch) {
      transmitted = Number(winMatch[1]);
      received = Number(winMatch[2]);
      const lost = Number(winMatch[3]);
      lossPct = transmitted > 0 ? Number(((lost / transmitted) * 100).toFixed(1)) : 0;
    }
  }

  const samples: LatencySample[] = rtts.map((rttMs, idx) => ({
    seq: idx + 1,
    rttMs,
    ok: true,
    statusCode: 200,
    timestamp: new Date().toISOString(),
    target: 'imported-log',
  }));
  const missingCount = Math.max(0, transmitted - rtts.length);
  for (let i = 0; i < missingCount; i++) {
    samples.push({
      seq: rtts.length + i + 1,
      rttMs: null,
      ok: false,
      statusCode: 0,
      timestamp: new Date().toISOString(),
      target: 'imported-log',
    });
  }

  const summary = computeLatencySummary(samples);
  if (transmitted > 0 && lossPct > summary.lossPct) {
    summary.lossPct = lossPct;
    summary.sent = transmitted;
    summary.received = received;
    summary.lost = Math.max(0, transmitted - received);
  }

  return { rtts, transmitted, received, lossPct: summary.lossPct, summary };
}

function describePrivateScope(ip: string): string {
  const num = ipv4ToInt(ip);
  if (num === null) return 'Neznámý rozsah';
  const b0 = (num >>> 24) & 0xff;
  const b1 = (num >>> 16) & 0xff;
  if (b0 === 10) return 'RFC 1918 Třída A (10.0.0.0/8)';
  if (b0 === 172 && b1 >= 16 && b1 <= 31) return 'RFC 1918 Třída B (172.16.0.0/12)';
  if (b0 === 192 && b1 === 168) return 'RFC 1918 Třída C (192.168.0.0/16)';
  if (b0 === 127) return 'RFC 1122 Loopback (127.0.0.0/8)';
  return 'Privátní rozsah';
}

export function auditPrivateIpSkill(
  targetInput: string,
  analysis: LanAnalysisResult | null
): PrivateIpSkillAudit {
  const clean = targetInput.trim();
  const normalizedCidr = clean.includes('/') ? clean : `${clean}/32`;
  const [ipPart, prefixPart] = normalizedCidr.split('/');
  const cidrCheck = validatePrivateCidr(normalizedCidr);

  if (!cidrCheck.valid || !isPrivateOrLoopbackIp(ipPart)) {
    return {
      valid: false,
      error:
        cidrCheck.error ||
        'Dovednost IP auditu přijímá výhradně privátní adresy RFC 1918 nebo loopback 127.0.0.0/8.',
      normalizedTarget: clean,
      ip: ipPart || '',
      prefix: Number(prefixPart) || 32,
      scopeLabel: 'Odmítnuto (mimo privátní rozsah)',
      networkAddress: '-',
      broadcastAddress: '-',
      netmask: '-',
      wildcardMask: '-',
      firstUsableHost: '-',
      lastUsableHost: '-',
      usableHosts: 0,
      ptrRecord: '-',
      matchedHosts: [],
      matchedFindings: [],
      localAuditCommands: [],
    };
  }

  const ipInt = ipv4ToInt(ipPart) as number;
  const prefix = Number(prefixPart);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const wildcard = (~mask) >>> 0;
  const netInt = (ipInt & mask) >>> 0;
  const bcastInt = (netInt | wildcard) >>> 0;

  const usableHosts =
    prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, bcastInt - netInt - 1);
  const firstUsable =
    prefix >= 31 ? intToIpv4(netInt) : intToIpv4((netInt + 1) >>> 0);
  const lastUsable =
    prefix >= 31 ? intToIpv4(bcastInt) : intToIpv4((bcastInt - 1) >>> 0);

  const octets = ipPart.split('.');
  const ptrRecord = `${octets.slice().reverse().join('.')}.in-addr.arpa`;

  const matchedHosts = (analysis?.hosts || []).filter((h) => {
    const hInt = ipv4ToInt(h.ip);
    return hInt !== null && hInt >= netInt && hInt <= bcastInt;
  });

  const matchedIpSet = new Set(matchedHosts.map((h) => h.ip));
  const matchedFindings = (analysis?.findings || []).filter(
    (f) => matchedIpSet.has(f.host) || f.host === normalizedCidr || f.host === ipPart
  );

  const displayTarget = prefix === 32 ? ipPart : `${intToIpv4(netInt)}/${prefix}`;

  return {
    valid: true,
    normalizedTarget: displayTarget,
    ip: ipPart,
    prefix,
    scopeLabel: describePrivateScope(ipPart),
    networkAddress: intToIpv4(netInt),
    broadcastAddress: intToIpv4(bcastInt),
    netmask: intToIpv4(mask),
    wildcardMask: intToIpv4(wildcard),
    firstUsableHost: firstUsable,
    lastUsableHost: lastUsable,
    usableHosts,
    ptrRecord,
    matchedHosts,
    matchedFindings,
    localAuditCommands: [
      {
        title: 'Pasivní kontrola naslouchajících portů (lokální Linux host)',
        platform: 'Linux / ss',
        command: 'ss -tulpen | head -n 40',
      },
      {
        title: 'Inventura vlastního privátního segmentu pro vložení do parseru',
        platform: 'Nmap (autorizovaná LAN)',
        command: `nmap -sn -T3 ${displayTarget}`,
      },
      {
        title: 'Kontrola lokální tabulky spojení a DNS cache (Windows PowerShell)',
        platform: 'Windows Admin',
        command: 'Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess',
      },
    ],
  };
}

export function buildIpAuditSkillManifest(audit: PrivateIpSkillAudit): string {
  return JSON.stringify(
    {
      schema: 'nexus-skill-manifest/v1',
      id: 'nexus-lan-ip-audit',
      name: 'Dovednost IP a LAN Audit (Obranná)',
      version: '1.0.0',
      scope: 'rfc1918-passive-only',
      target: audit.normalizedTarget,
      network: audit.networkAddress,
      netmask: audit.netmask,
      usableHosts: audit.usableHosts,
      matchedHostsCount: audit.matchedHosts.length,
      matchedFindingsCount: audit.matchedFindings.length,
      guardrails: {
        rejectsPublicCidr: true,
        requiresHumanConfirmation: true,
        activeExploitationAllowed: false,
      },
      generatedAt: new Date().toISOString(),
    },
    null,
    2
  );
}

export function computeLanAccelerationPlan(params: {
  latency: LatencySummary | null;
  analysis: LanAnalysisResult | null;
  profile: LanLinkProfile;
}): LanAccelerationCard[] {
  const { latency, analysis, profile } = params;
  const cards: LanAccelerationCard[] = [];

  const lossPct = latency?.lossPct ?? 0;
  const jitterMs = latency?.jitterMs ?? 0;
  const avgMs = latency?.avgMs ?? 0;
  const p95Ms = latency?.p95Ms ?? 0;

  if (lossPct > 0) {
    cards.push({
      id: 'ACC-LOSS',
      priority: lossPct >= 2 ? 'critical' : 'high',
      category: 'packet_loss',
      title: 'Eliminace ztrátovosti paketů na fyzické a linkové vrstvě',
      triggerReason: `Naměřena ztrátovost ${lossPct} % (${latency?.lost ?? 0} ztracených sond).`,
      expectedGain: 'Stabilizace TCP přenosů a snížení retransmisí až o 80 %',
      actionSummary:
        'Zkontrolujte duplex mismatch (1000Mb/s Full), poškozené patch kabely, přehřívání SFP/switchů a rušení Wi-Fi kanálů.',
      configSnippet: `ethtool eth0 | grep -E "Speed|Duplex|Link"\nip -s link show dev eth0`,
    });
  }

  if (jitterMs >= 8 || (avgMs > 0 && p95Ms > avgMs * 1.8)) {
    cards.push({
      id: 'ACC-SQM',
      priority: 'high',
      category: 'latency',
      title: 'Nasazení Smart Queue Management (CAKE / fq_codel) proti bufferbloatu',
      triggerReason: `Rozptyl latence: jitter ${jitterMs} ms, P95 ${p95Ms} ms vs. průměr ${avgMs} ms.`,
      expectedGain: 'Snížení P95 latence pod zátěží o 40 až 70 %',
      actionSummary:
        'Zapněte aktivní správu front fq_codel nebo CAKE na WAN/VLAN rozhraní routeru a omezte strop fronty na 90–95 % linky.',
      configSnippet: `tc qdisc replace dev eth0 root fq_codel\nsysctl -w net.core.default_qdisc=fq_codel`,
    });
  }

  if (profile === 'wireguard') {
    cards.push({
      id: 'ACC-WG-MTU',
      priority: 'high',
      category: 'mtu_wireguard',
      title: 'Optimalizace MTU 1420 B a TCP MSS Clamping pro WireGuard tunel',
      triggerReason: 'Zvolen profil WireGuard tunelu s enkapsulační režií IPv4/UDP.',
      expectedGain: 'Odstranění fragmentace paketů a rychlejší TLS handshake',
      actionSummary:
        'Nastavte MTU = 1420 na rozhraní wg0 (případně 1380 na PPPoE) a povolte MSS clamping na průchozích směrovačích.',
      configSnippet: `[Interface]\nMTU = 1420\nPostUp = iptables -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu`,
    });
  }

  const hasBroadcastOrFlat =
    analysis?.findings.some(
      (f) => f.category === 'discovery' || f.category === 'segmentation' || f.category === 'lateral'
    ) ?? false;

  if (hasBroadcastOrFlat || profile === 'wifi_office') {
    cards.push({
      id: 'ACC-VLAN-BCAST',
      priority: hasBroadcastOrFlat ? 'high' : 'medium',
      category: 'broadcast_vlan',
      title: 'Omezení broadcast/multicast provozu (mDNS, UPnP, SMB) a separace VLAN',
      triggerReason: hasBroadcastOrFlat
        ? 'Inventura odhalila chatty protokoly nebo plochou podsíť bez VLAN segmentace.'
        : 'Kancelářská Wi-Fi je citlivá na vysílání broadcast rámců v nízké modulační rychlosti.',
      expectedGain: 'Uvolnění 15–30 % airtime na Wi-Fi a rychlejší odezva LAN služeb',
      actionSummary:
        'Izolujte IoT do samostatné VLAN, vypněte UPnP a omezte zbytečný multicast flooding (IGMP snooping).',
      configSnippet: `# Příklad OpenWrt / Linux bridge IGMP snooping\necho 1 > /sys/class/net/br-lan/bridge/multicast_snooping`,
    });
  }

  cards.push({
    id: 'ACC-BBR-DNS',
    priority: 'medium',
    category: 'tcp_dns',
    title: 'Aktivace TCP BBR řízení zahlcení a lokální DNS cache',
    triggerReason: 'Univerzální zrychlení pro lokální AI API (Ollama / vLLM / FastAPI V10) a webový provoz.',
    expectedGain: 'Vyšší propustnost streamů SSE/WebSocket a úspora 15–40 ms při rozkladu domén',
    actionSummary:
      'Povolte algoritmus TCP BBR v jádře Linuxu a provozujte lokální cache DNS resolver (např. unbound) v interní síti.',
    configSnippet: `sysctl -w net.core.default_qdisc=fq\nsysctl -w net.ipv4.tcp_congestion_control=bbr`,
  });

  return cards;
}
