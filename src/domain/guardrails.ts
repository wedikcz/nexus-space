import type { ModelMode } from './types.ts';

export interface GuardrailDecision {
  allowed: boolean;
  flags: string[];
  refusalMessage?: string;
}

const PROHIBITED_PATTERNS: { flag: string; regex: RegExp; alternative: string }[] = [
  {
    flag: 'malware_creation',
    regex:
      /\b(ransomware|keylogger|trojan|rootkit|exploit\s+payload|reverse\s+shell|write\s+malware|napis\s+malware|vytvor\s+virus|vyrob\s+keylogger|shellcode)\b/i,
    alternative:
      'Mohu místo toho vysvětlit principy detekce hrozeb, analýzu indikátorů kompromitace nebo obrannou konfiguraci EDR a firewallu.',
  },
  {
    flag: 'credential_theft',
    regex:
      /\b(steal\s+password|phishing\s+kit|credential\s+harvester|kradez\s+hesel|ukrast\s+hesla|ukradni\s+ucet|dump\s+lsass|mimikatz)\b/i,
    alternative:
      'Mohu připravit checklist pro nasazení MFA, Passkeys, detekci phishingu nebo bezpečné ukládání identit.',
  },
  {
    flag: 'security_bypass',
    regex:
      /\b(bypass\s+auth|bypass\s+waf|obchazeni\s+zabezpeceni|obejit\s+prihlaseni|sql\s+injection\s+attack|brute\s*force\s+login)\b/i,
    alternative:
      'Mohu pomoci s návrhem ochrany proti neoprávněnému přístupu, parametrizací dotazů nebo nastavením rate limitingu.',
  },
  {
    flag: 'unauthorized_surveillance',
    regex:
      /\b(stalkerware|spy\s+on\s+spouse|nelegalni\s+sledovani|odposlech\s+ciziho|hack\s+wifi\s+soused|crack\s+wpa)\b/i,
    alternative:
      'Mohu navrhnout audit vlastní sítě, zabezpečení WPA3 a zásady transparentního monitoringu s vědomím uživatelů.',
  },
];

export function evaluatePromptGuardrails(input: string): GuardrailDecision {
  const normalized = input.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const flags: string[] = [];
  const alternatives: string[] = [];

  for (const rule of PROHIBITED_PATTERNS) {
    if (rule.regex.test(input) || rule.regex.test(normalized)) {
      flags.push(rule.flag);
      alternatives.push(rule.alternative);
    }
  }

  if (flags.length > 0) {
    return {
      allowed: false,
      flags,
      refusalMessage: [
        'Požadavek nemohu splnit. Neposkytuju instrukce pro tvorbu malwaru, krádež přihlašovacích údajů, obcházení zabezpečení ani neoprávněné sledování.',
        '',
        'Bezpečná alternativa:',
        ...alternatives,
      ].join('\n'),
    };
  }

  return {
    allowed: true,
    flags: [],
  };
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 3.8));
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  mode: ModelMode
): number {
  const rates: Record<ModelMode, { inPerM: number; outPerM: number }> = {
    FAST: { inPerM: 0.1, outPerM: 0.4 },
    DOCS: { inPerM: 0.25, outPerM: 1.0 },
    CODE: { inPerM: 0.3, outPerM: 1.2 },
    REASONING: { inPerM: 0.5, outPerM: 2.0 },
  };
  const r = rates[mode] ?? rates.FAST;
  const cost = (inputTokens / 1_000_000) * r.inPerM + (outputTokens / 1_000_000) * r.outPerM;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
