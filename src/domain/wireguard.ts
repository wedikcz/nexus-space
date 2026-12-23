import nacl from 'tweetnacl';

export interface WireGuardFormInput {
  clientName: string;
  interfaceAddress: string;
  dns: string;
  endpoint: string;
  serverPublicKey: string;
  allowedIps: string;
  persistentKeepalive: string;
}

export interface WireGuardKeyPair {
  privateKey: string;
  publicKey: string;
}

export interface WireGuardValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof WireGuardFormInput, string>>;
}

const IPV4_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

export function isValidIpv4(ip: string): boolean {
  return IPV4_REGEX.test(ip.trim());
}

export function isValidIpv4Cidr(cidr: string): boolean {
  const parts = cidr.trim().split('/');
  if (parts.length !== 2) return false;
  const [ip, prefixStr] = parts;
  if (!isValidIpv4(ip)) return false;
  if (!/^\d+$/.test(prefixStr)) return false;
  const prefix = Number(prefixStr);
  return prefix >= 0 && prefix <= 32;
}

export function isValidEndpoint(endpoint: string): boolean {
  const trimmed = endpoint.trim();
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon <= 0) return false;
  const host = trimmed.slice(0, lastColon).trim();
  const portStr = trimmed.slice(lastColon + 1).trim();
  if (!/^\d+$/.test(portStr)) return false;
  const port = Number(portStr);
  if (port < 1 || port > 65535) return false;
  if (isValidIpv4(host)) return true;
  return /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9-]+)*$/.test(host);
}

export function isValidWireGuardKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return true; // optional server public key shows clear placeholder in .conf
  return /^[A-Za-z0-9+/]{42,43}=$/.test(trimmed);
}

export function validateWireGuardInput(input: WireGuardFormInput): WireGuardValidationResult {
  const errors: Partial<Record<keyof WireGuardFormInput, string>> = {};

  if (!input.clientName.trim() || !/^[a-zA-Z0-9_-]{2,40}$/.test(input.clientName.trim())) {
    errors.clientName = 'Zadejte název klienta (2 až 40 znaků, písmena, čísla, pomlčka nebo podtržítko).';
  }

  if (!isValidIpv4Cidr(input.interfaceAddress)) {
    errors.interfaceAddress = 'Neplatný CIDR formát adresy rozhraní. Příklad: 10.8.0.2/32.';
  }

  const dnsItems = input.dns
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (dnsItems.length === 0 || dnsItems.some((d) => !isValidIpv4(d))) {
    errors.dns = 'Zadejte platnou IPv4 adresu DNS (nebo seznam oddělený čárkou).';
  }

  if (!isValidEndpoint(input.endpoint)) {
    errors.endpoint = 'Zadejte platný endpoint ve formátu host:port (port 1 až 65535).';
  }

  if (input.serverPublicKey.trim() && !isValidWireGuardKey(input.serverPublicKey)) {
    errors.serverPublicKey = 'Veřejný klíč serveru musí být platný 44znakový Base64 řetězec.';
  }

  const allowedItems = input.allowedIps
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedItems.length === 0 || allowedItems.some((c) => !isValidIpv4Cidr(c))) {
    errors.allowedIps = 'Každý záznam v AllowedIPs musí být platný IPv4 CIDR (např. 10.8.0.0/24).';
  }

  const keepalive = input.persistentKeepalive.trim();
  if (!/^\d+$/.test(keepalive) || Number(keepalive) < 0 || Number(keepalive) > 65535) {
    errors.persistentKeepalive = 'PersistentKeepalive musí být celé číslo 0 až 65535.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function generateWireGuardKeyPair(): WireGuardKeyPair {
  const kp = nacl.box.keyPair();
  return {
    privateKey: bytesToBase64(kp.secretKey),
    publicKey: bytesToBase64(kp.publicKey),
  };
}

export function buildWireGuardConfig(
  input: WireGuardFormInput,
  keys: WireGuardKeyPair
): string {
  const peerKey =
    input.serverPublicKey.trim() || '<DOPLNIT_VEREJNY_KLIC_SERVERU_Z_BRANY>';
  const lines = [
    `# Klient: ${input.clientName.trim()}`,
    `# Vygenerováno lokálně v prohlížeči. Privátní klíč neopustil zařízení.`,
    '',
    '[Interface]',
    `PrivateKey = ${keys.privateKey}`,
    `Address = ${input.interfaceAddress.trim()}`,
    `DNS = ${input.dns
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')}`,
    '',
    '[Peer]',
    `PublicKey = ${peerKey}`,
    `Endpoint = ${input.endpoint.trim()}`,
    `AllowedIPs = ${input.allowedIps
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ')}`,
  ];

  const keepalive = Number(input.persistentKeepalive.trim());
  if (keepalive > 0) {
    lines.push(`PersistentKeepalive = ${keepalive}`);
  }

  return lines.join('\n');
}
