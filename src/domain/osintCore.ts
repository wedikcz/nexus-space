export interface IpClassificationResult {
  ip: string;
  version: 4 | 6 | null;
  valid: boolean;
  classification: string;
  flags: string[];
  riskHint: string;
}

export interface UrlInspectionResult {
  url: string;
  valid: boolean;
  scheme: string;
  hostname: string;
  pathname: string;
  warnings: string[];
  securityScore: number;
  fetchedRemotely: false;
}

export interface IocExtractionResult {
  cves: string[];
  sha256: string[];
  sha1: string[];
  md5: string[];
  ipv4: string[];
  domains: string[];
  emails: string[];
  defangedUrls: string[];
  totalCount: number;
}

export interface EmailHeaderAuditResult {
  from: string;
  returnPath: string;
  spf: string;
  dkim: string;
  dmarc: string;
  receivedHopCount: number;
  warnings: string[];
  spoofingRisk: 'low' | 'medium' | 'high';
}

export interface CertHygieneResult {
  domain: string;
  valid: boolean;
  normalizedDomain: string;
  isWildcard: boolean;
  isSubdomain: boolean;
  checklist: string[];
}

export function classifyIpAddress(rawIp: string): IpClassificationResult {
  const ip = rawIp.trim();
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) {
      return {
        ip,
        version: null,
        valid: false,
        classification: 'Neplatná IPv4',
        flags: ['invalid_octet'],
        riskHint: 'Zadejte platnou IPv4 adresu (0 až 255 v každém oktetu).',
      };
    }
    const [a, b, c] = octets;
    const flags: string[] = [];
    if (a === 127) flags.push('loopback');
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
      flags.push('private_rfc1918');
    }
    if (a === 169 && b === 254) flags.push('link_local_metadata_risk');
    if (a === 100 && b >= 64 && b <= 127) flags.push('cgnat_shared');
    if (a >= 224 && a <= 239) flags.push('multicast');
    if (
      (a === 192 && b === 0 && c === 2) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    ) {
      flags.push('documentation_rfc5737');
    }
    if (a === 0) flags.push('unspecified');
    if (flags.length === 0) flags.push('public_unicast');

    const classification = flags.includes('link_local_metadata_risk')
      ? 'Link-local / cloud metadata rozsah'
      : flags.includes('private_rfc1918')
        ? 'Privátní síť (RFC 1918)'
        : flags.includes('loopback')
          ? 'Loopback (lokální rozhraní)'
          : flags.includes('documentation_rfc5737')
            ? 'Dokumentační rozsah (RFC 5737)'
            : flags.includes('public_unicast')
              ? 'Veřejná routovatelná IPv4'
              : flags[0];

    const riskHint = flags.includes('link_local_metadata_risk')
      ? 'Blokujte přístup ze serverového fetch proxy na tento rozsah.'
      : flags.includes('private_rfc1918')
        ? 'Vhodné pro interní segmentaci a pasivní inventuru, neexponujte bez VPN.'
        : 'Při externí komunikaci ověřujte reputaci pouze přes schválené feedy.';

    return { ip, version: 4, valid: true, classification, flags, riskHint };
  }

  // Basic IPv6 structural validation
  if (ip.includes(':') && /^[0-9a-fA-F:]+$/.test(ip)) {
    const lower = ip.toLowerCase();
    const flags: string[] = [];
    if (lower === '::1') flags.push('loopback');
    else if (lower.startsWith('fe80:')) flags.push('link_local');
    else if (lower.startsWith('fc') || lower.startsWith('fd')) flags.push('unique_local_ula');
    else if (lower.startsWith('ff')) flags.push('multicast');
    else if (lower.startsWith('2001:db8:')) flags.push('documentation');
    else flags.push('global_unicast');

    return {
      ip: lower,
      version: 6,
      valid: true,
      classification: `IPv6 (${flags[0]})`,
      flags,
      riskHint: flags.includes('link_local')
        ? 'Link-local adresa platná pouze v rámci lokálního segmentu.'
        : 'Ověřte firewall pravidla pro IPv6 obdobně jako pro IPv4.',
    };
  }

  return {
    ip,
    version: null,
    valid: false,
    classification: 'Neplatná IP adresa',
    flags: ['invalid_format'],
    riskHint: 'Zadejte platnou IPv4 nebo IPv6 adresu.',
  };
}

export function inspectUrlStatic(rawUrl: string): UrlInspectionResult {
  const trimmed = rawUrl.trim();
  const warnings: string[] = [];
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      url: trimmed,
      valid: false,
      scheme: '',
      hostname: '',
      pathname: '',
      warnings: ['invalid_url_format'],
      securityScore: 0,
      fetchedRemotely: false,
    };
  }

  const scheme = parsed.protocol.replace(':', '');
  if (scheme !== 'https' && scheme !== 'http') {
    warnings.push(`disallowed_scheme:${scheme}`);
  }
  if (scheme === 'http') {
    warnings.push('cleartext_http_transport');
  }
  if (parsed.username || parsed.password) {
    warnings.push('embedded_credentials_in_url');
  }
  const host = parsed.hostname.toLowerCase();
  if (host.includes('xn--')) {
    warnings.push('punycode_idn_homograph_indicator');
  }
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(host)) {
    warnings.push('internal_or_loopback_target');
  }
  if (/(api_key|token|secret|password|jwt)=/i.test(parsed.search)) {
    warnings.push('possible_secret_in_query');
  }
  if (parsed.pathname.includes('..') || /%2e%2e/i.test(parsed.pathname)) {
    warnings.push('path_traversal_pattern');
  }
  if (/(redirect|next|url)=/i.test(parsed.search) && /\/\//.test(parsed.search)) {
    warnings.push('open_redirect_indicator');
  }

  const securityScore = Math.max(0, 100 - warnings.length * 20);
  return {
    url: trimmed,
    valid: true,
    scheme,
    hostname: host,
    pathname: parsed.pathname,
    warnings,
    securityScore,
    fetchedRemotely: false,
  };
}

export function extractIocsFromText(rawText: string): IocExtractionResult {
  const text = rawText.slice(0, 50_000);
  const uniq = (arr: string[]) => Array.from(new Set(arr)).sort();

  const cves = uniq(text.match(/CVE-\d{4}-\d{4,7}/gi)?.map((v) => v.toUpperCase()) ?? []);
  const sha256 = uniq(text.match(/\b[a-fA-F0-9]{64}\b/g)?.map((v) => v.toLowerCase()) ?? []);
  const sha1 = uniq(
    (text.match(/\b[a-fA-F0-9]{40}\b/g) ?? [])
      .map((v) => v.toLowerCase())
      .filter((h) => !sha256.some((s) => s.includes(h)))
  );
  const md5 = uniq(
    (text.match(/\b[a-fA-F0-9]{32}\b/g) ?? [])
      .map((v) => v.toLowerCase())
      .filter((h) => !sha256.some((s) => s.includes(h)) && !sha1.some((s) => s.includes(h)))
  );
  const ipv4 = uniq(
    (text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? []).filter((ip) =>
      ip.split('.').every((p) => Number(p) <= 255)
    )
  );
  const emails = uniq(
    text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)?.map((e) => e.toLowerCase()) ?? []
  );
  const rawUrls = uniq(text.match(/https?:\/\/[^\s"'<>)]+/gi) ?? []);
  const defangedUrls = rawUrls.map((u) =>
    u.replace(/^https/i, 'hxxps').replace(/^http/i, 'hxxp').replace(/\./g, '[.]')
  );
  const domainMatches = text.match(/\b(?:[a-z0-9-]+\.)+(?:com|org|net|cz|io|dev|eu|example|gov|edu)\b/gi) ?? [];
  const domains = uniq(
    domainMatches
      .map((d) => d.toLowerCase())
      .filter((d) => !emails.some((e) => e.endsWith(`@${d}`)))
  );

  const totalCount =
    cves.length +
    sha256.length +
    sha1.length +
    md5.length +
    ipv4.length +
    domains.length +
    emails.length +
    defangedUrls.length;

  return {
    cves,
    sha256,
    sha1,
    md5,
    ipv4,
    domains,
    emails,
    defangedUrls,
    totalCount,
  };
}

export function auditEmailHeaders(rawHeaders: string): EmailHeaderAuditResult {
  const lines = rawHeaders.slice(0, 30_000).split(/\r?\n/);
  let from = '';
  let returnPath = '';
  let authResults = '';
  let receivedHopCount = 0;

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.startsWith('from:')) from = line.slice(5).trim();
    else if (lower.startsWith('return-path:')) returnPath = line.slice(12).trim();
    else if (lower.startsWith('authentication-results:')) {
      authResults += ' ' + line.slice(23).trim().toLowerCase();
    } else if (lower.startsWith('received:')) {
      receivedHopCount += 1;
    }
  }

  const pickStatus = (key: string): string => {
    const match = new RegExp(`${key}=([a-z0-9_-]+)`).exec(authResults);
    return match ? match[1] : 'unknown';
  };

  const spf = pickStatus('spf');
  const dkim = pickStatus('dkim');
  const dmarc = pickStatus('dmarc');
  const warnings: string[] = [];

  if (spf === 'fail' || spf === 'softfail') warnings.push(`spf_${spf}`);
  if (dkim === 'fail' || dkim === 'none') warnings.push(`dkim_${dkim}`);
  if (dmarc === 'fail' || dmarc === 'none') warnings.push(`dmarc_${dmarc}`);

  const extractDomain = (addr: string) => {
    const m = /@([A-Za-z0-9.-]+)/.exec(addr);
    return m ? m[1].toLowerCase() : '';
  };
  const fromDom = extractDomain(from);
  const rpDom = extractDomain(returnPath);
  if (fromDom && rpDom && fromDom !== rpDom) {
    warnings.push('return_path_domain_mismatch');
  }

  const spoofingRisk: 'low' | 'medium' | 'high' =
    warnings.some((w) => w.includes('fail') || w === 'return_path_domain_mismatch')
      ? warnings.length >= 2
        ? 'high'
        : 'medium'
      : 'low';

  return {
    from,
    returnPath,
    spf,
    dkim,
    dmarc,
    receivedHopCount,
    warnings,
    spoofingRisk,
  };
}

export function buildCertHygieneReport(rawDomain: string): CertHygieneResult {
  const normalized = rawDomain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
  const isWildcard = normalized.startsWith('*.');
  const bare = isWildcard ? normalized.slice(2) : normalized;
  const valid = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
    bare
  );
  const labels = bare.split('.');
  const isSubdomain = labels.length > 2;

  return {
    domain: rawDomain.trim(),
    valid,
    normalizedDomain: normalized,
    isWildcard,
    isSubdomain,
    checklist: valid
      ? [
          `Ověřit automatickou obnovu TLS certifikátu pro ${bare} (min. 30 dní před expirací).`,
          'Vynutit TLS 1.3 / 1.2 a HSTS hlavičku (Strict-Transport-Security).',
          'Zkontrolovat CAA DNS záznam omezující povolené certifikační autority.',
          'Sledovat Certificate Transparency logy na neočekávané subdomény.',
          ...(isWildcard
            ? ['Wildcard certifikát sdílí riziko napříč subdoménami; zvažte dedikované certifikáty pro kritická API.']
            : []),
        ]
      : ['Zadejte platné doménové jméno (např. api.example.org).'],
  };
}

export function isValidDnsHostname(raw: string): boolean {
  const host = raw.trim().toLowerCase();
  if (!host || host.length > 253) return false;
  if (/^(localhost|.*\.local|.*\.internal|(?:\d{1,3}\.){3}\d{1,3})$/.test(host)) return false;
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
    host
  );
}
