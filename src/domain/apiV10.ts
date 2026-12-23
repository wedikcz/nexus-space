export type ApiScope = 'read' | 'router' | 'mcp' | 'osint' | 'duplex' | 'export' | 'admin';

export const ALL_API_SCOPES: ApiScope[] = [
  'read',
  'router',
  'mcp',
  'osint',
  'duplex',
  'export',
  'admin',
];

export const DEFAULT_JWT_SCOPES: ApiScope[] = [
  'read',
  'router',
  'mcp',
  'osint',
  'duplex',
  'export',
];

export const API_SCOPE_LABELS: Record<ApiScope, string> = {
  read: 'Čtení stavů a kontraktů',
  router: 'AI Router (lokální / SSE)',
  mcp: 'MCP server (JSON-RPC 2.0)',
  osint: 'Pasivní OSINT nástroje',
  duplex: 'Full-duplex WebSocket',
  export: 'Export FastAPI V10',
  admin: 'Správa interních tokenů',
};

export type AiProviderId = 'local-engine' | 'self-hosted-http' | 'gemini-optional';

export interface AiProviderDescriptor {
  id: AiProviderId;
  name: string;
  requiresPaidKey: boolean;
  configured: boolean;
  isDefault: boolean;
  description: string;
  supportedModes: ('FAST' | 'DOCS' | 'CODE' | 'REASONING')[];
}

export interface ApiEndpointContract {
  id: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  tag: 'Auth a JWT' | 'AI Router a SSE' | 'MCP Server' | 'OSINT' | 'Full-Duplex' | 'Kontrakty a Export';
  summary: string;
  auth: 'public' | 'jwt_or_session';
  requiredScope?: ApiScope;
  stream?: 'sse' | 'ws' | 'zip' | 'json';
  sampleBody?: Record<string, unknown>;
}

export const API_V10_ENDPOINTS: ApiEndpointContract[] = [
  {
    id: 'v10-health',
    method: 'GET',
    path: '/api/v10/health',
    tag: 'Kontrakty a Export',
    summary: 'Kontrola připravenosti V10 API, aktivního AI adaptéru a duplex hubu',
    auth: 'public',
    stream: 'json',
  },
  {
    id: 'v10-openapi',
    method: 'GET',
    path: '/api/v10/openapi.json',
    tag: 'Kontrakty a Export',
    summary: 'Kompletní OpenAPI 3.1.0 specifikace všech endpointů a schémat',
    auth: 'public',
    stream: 'json',
  },
  {
    id: 'v10-contracts',
    method: 'GET',
    path: '/api/v10/contracts',
    tag: 'Kontrakty a Export',
    summary: 'Souhrn kontraktů: JWT, AI adaptéry, MCP nástroje a WebSocket protokoly',
    auth: 'jwt_or_session',
    requiredScope: 'read',
    stream: 'json',
  },
  {
    id: 'v10-auth-token',
    method: 'POST',
    path: '/api/v10/auth/token',
    tag: 'Auth a JWT',
    summary: 'Vydání HS256 JWT Access tokenu (15 min) a rotačního Refresh tokenu (7 dní)',
    auth: 'jwt_or_session',
    stream: 'json',
    sampleBody: {
      scopes: ['read', 'router', 'mcp', 'osint', 'duplex', 'export'],
    },
  },
  {
    id: 'v10-auth-refresh',
    method: 'POST',
    path: '/api/v10/auth/refresh',
    tag: 'Auth a JWT',
    summary: 'Rotace JWT Refresh tokenu s detekcí opakovaného použití',
    auth: 'public',
    stream: 'json',
    sampleBody: {
      refreshToken: 'VLOZTE_REFRESH_TOKEN',
    },
  },
  {
    id: 'v10-auth-revoke',
    method: 'POST',
    path: '/api/v10/auth/revoke',
    tag: 'Auth a JWT',
    summary: 'Okamžité zneplatnění rodiny Refresh tokenů',
    auth: 'jwt_or_session',
    stream: 'json',
    sampleBody: {
      refreshToken: 'VLOZTE_REFRESH_TOKEN',
    },
  },
  {
    id: 'v10-auth-verify',
    method: 'GET',
    path: '/api/v10/auth/verify',
    tag: 'Auth a JWT',
    summary: 'Ověření aktivní identity (JWT, interní scopovaný token nebo OTP session)',
    auth: 'jwt_or_session',
    stream: 'json',
  },
  {
    id: 'v10-tokens-list',
    method: 'GET',
    path: '/api/v10/tokens',
    tag: 'Auth a JWT',
    summary: 'Seznam interních scopovaných API tokenů (pouze prefix bez tajemství)',
    auth: 'jwt_or_session',
    requiredScope: 'read',
    stream: 'json',
  },
  {
    id: 'v10-tokens-create',
    method: 'POST',
    path: '/api/v10/tokens',
    tag: 'Auth a JWT',
    summary: 'Vytvoření interního scopovaného tokenu (nx_...) s omezenou platností',
    auth: 'jwt_or_session',
    requiredScope: 'admin',
    stream: 'json',
    sampleBody: {
      name: 'CI-Router-Client',
      scopes: ['read', 'router', 'mcp', 'osint'],
      expiresInDays: 30,
    },
  },
  {
    id: 'v10-providers',
    method: 'GET',
    path: '/api/v10/providers',
    tag: 'AI Router a SSE',
    summary: 'Seznam abstraktních AI provider adaptérů (primárně lokální / self-hosted)',
    auth: 'jwt_or_session',
    requiredScope: 'read',
    stream: 'json',
  },
  {
    id: 'v10-router-complete',
    method: 'POST',
    path: '/api/v10/router/complete',
    tag: 'AI Router a SSE',
    summary: 'Jednorázové spuštění AI požadavku přes abstraktní provider adaptér',
    auth: 'jwt_or_session',
    requiredScope: 'router',
    stream: 'json',
    sampleBody: {
      prompt: 'Navrhni kontrolní seznam pro zabezpečení lokálního REST API bez externích cloud klíčů.',
      mode: 'REASONING',
      provider: 'local-engine',
    },
  },
  {
    id: 'v10-router-stream',
    method: 'POST',
    path: '/api/v10/router/stream',
    tag: 'AI Router a SSE',
    summary: 'Server-Sent Events (SSE) streamování odpovědi přes lokální AI adaptér',
    auth: 'jwt_or_session',
    requiredScope: 'router',
    stream: 'sse',
    sampleBody: {
      prompt: 'Vysvětli výhody HS256 JWT rotace refresh tokenů ve třech bodech.',
      mode: 'FAST',
      provider: 'local-engine',
    },
  },
  {
    id: 'v10-mcp',
    method: 'POST',
    path: '/api/v10/mcp',
    tag: 'MCP Server',
    summary: 'All-in-One MCP server (JSON-RPC 2.0): initialize, tools/list, tools/call, resources',
    auth: 'jwt_or_session',
    requiredScope: 'mcp',
    stream: 'json',
    sampleBody: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    },
  },
  {
    id: 'v10-osint-tools',
    method: 'GET',
    path: '/api/v10/osint/tools',
    tag: 'OSINT',
    summary: 'Katalog obranných pasivních OSINT nástrojů a jejich vstupních schémat',
    auth: 'jwt_or_session',
    requiredScope: 'read',
    stream: 'json',
  },
  {
    id: 'v10-osint-run',
    method: 'POST',
    path: '/api/v10/osint/run',
    tag: 'OSINT',
    summary: 'Spuštění pasivního OSINT nástroje (IP, URL, IoC, e-mail hlavičky, DNS, cert)',
    auth: 'jwt_or_session',
    requiredScope: 'osint',
    stream: 'json',
    sampleBody: {
      tool: 'osint.ioc.extract',
      input: {
        text: 'Incident log: 192.168.10.24 contacted https://example.org/login?ref=CVE-2025-1234 sha256=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      },
    },
  },
  {
    id: 'v10-duplex-history',
    method: 'GET',
    path: '/api/v10/duplex/history',
    tag: 'Full-Duplex',
    summary: 'Historie persistovaných událostí z WebSocket kanálu /ws/v10/duplex',
    auth: 'jwt_or_session',
    requiredScope: 'read',
    stream: 'json',
  },
  {
    id: 'v10-export-files',
    method: 'GET',
    path: '/api/v10/export/files',
    tag: 'Kontrakty a Export',
    summary: 'Náhled vygenerovaných souborů Python FastAPI V10 produkčního balíčku',
    auth: 'jwt_or_session',
    requiredScope: 'export',
    stream: 'json',
  },
  {
    id: 'v10-export-zip',
    method: 'GET',
    path: '/api/v10/export/fastapi-bundle.zip',
    tag: 'Kontrakty a Export',
    summary: 'Stažení kompletního ZIP archivu Python FastAPI V10 (Dockerfile, testy, MCP, JWT)',
    auth: 'jwt_or_session',
    requiredScope: 'export',
    stream: 'zip',
  },
  {
    id: 'v10-rl-state',
    method: 'GET',
    path: '/api/v10/rl/state',
    tag: 'AI Router a SSE',
    summary: 'Stav perzistentní Q-tabulky RL-Thinking-Superinteligence a historie zpětné vazby',
    auth: 'jwt_or_session',
    requiredScope: 'read',
    stream: 'json',
  },
  {
    id: 'v10-rl-feedback',
    method: 'POST',
    path: '/api/v10/rl/feedback',
    tag: 'AI Router a SSE',
    summary: 'Odeslání odměny (+1/-1) pro adaptaci RL-Thinking směrovací politiky',
    auth: 'jwt_or_session',
    requiredScope: 'router',
    stream: 'json',
    sampleBody: {
      source: 'apihub',
      stateKey: 'REASONING:moderate',
      actionId: 'reflective_critique',
      reward: 1,
      note: 'Overeni pres OpenAPI 3.1',
    },
  },
];

export interface McpToolDefinition {
  name: string;
  category: 'router' | 'contracts' | 'agents' | 'docs' | 'osint';
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required?: string[];
  };
  sampleArgs: Record<string, unknown>;
}

export const MCP_TOOLS_CATALOG: McpToolDefinition[] = [
  {
    name: 'nexus.router.dispatch',
    category: 'router',
    description: 'Směruje požadavek přes abstraktní AI adaptér (primárně lokální bez cloud klíče).',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Zadání pro lokální nebo self-hosted model.' },
        mode: { type: 'string', description: 'Režim směrování.', enum: ['FAST', 'DOCS', 'CODE', 'REASONING'] },
      },
      required: ['prompt'],
    },
    sampleArgs: {
      prompt: 'Shrň bezpečné zásady pro správu refresh tokenů.',
      mode: 'FAST',
    },
  },
  {
    name: 'nexus.contracts.openapi',
    category: 'contracts',
    description: 'Vrátí aktuální OpenAPI 3.1.0 kontrakt V10 API.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    sampleArgs: {},
  },
  {
    name: 'nexus.contracts.mcp_schema',
    category: 'contracts',
    description: 'Vrátí kompletní schéma všech nástrojů a zdrojů MCP serveru.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    sampleArgs: {},
  },
  {
    name: 'nexus.agents.list',
    category: 'agents',
    description: 'Vrátí seznam dostupných agentů v interním registru.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    sampleArgs: {},
  },
  {
    name: 'nexus.docs.search',
    category: 'docs',
    description: 'Vyhledá citovatelné pasáže v lokální znalostní bázi přihlášeného účtu.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Vyhledávací dotaz.' },
      },
      required: ['query'],
    },
    sampleArgs: { query: 'architektura' },
  },
  {
    name: 'osint.ip.classify',
    category: 'osint',
    description: 'Klasifikuje IPv4/IPv6 adresu (RFC 1918, loopback, link-local, veřejná) a rizikové příznaky.',
    inputSchema: {
      type: 'object',
      properties: {
        ip: { type: 'string', description: 'IPv4 nebo IPv6 adresa.' },
      },
      required: ['ip'],
    },
    sampleArgs: { ip: '192.168.10.24' },
  },
  {
    name: 'osint.url.inspect',
    category: 'osint',
    description: 'Pasivní statická analýza URL bez síťového volání (schéma, IDN, možné úniky v query).',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL k pasivní revizi.' },
      },
      required: ['url'],
    },
    sampleArgs: { url: 'https://example.org/auth/callback?api_key=demo&redirect=//evil.example' },
  },
  {
    name: 'osint.ioc.extract',
    category: 'osint',
    description: 'Extrahuje a bezpečně zneškodní IoC indikátory (IP, domény, URL, SHA-256, MD5, CVE, e-maily).',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Log nebo incident text k extrakci IoC.' },
      },
      required: ['text'],
    },
    sampleArgs: {
      text: 'Alert CVE-2025-4410: 10.20.30.40 -> https://phish-check.example/reset hash=d41d8cd98f00b204e9800998ecf8427e sec@example.com',
    },
  },
  {
    name: 'osint.email.header_audit',
    category: 'osint',
    description: 'Audit e-mailových hlaviček (SPF, DKIM, DMARC, Return-Path vs From, hop počet).',
    inputSchema: {
      type: 'object',
      properties: {
        headers: { type: 'string', description: 'Surové e-mailové hlavičky.' },
      },
      required: ['headers'],
    },
    sampleArgs: {
      headers: 'From: ops@example.org\nReturn-Path: bounce@other-domain.example\nAuthentication-Results: spf=fail dkim=none dmarc=fail\nReceived: from relay1.example by mx.example.org',
    },
  },
  {
    name: 'osint.dns.lookup',
    category: 'osint',
    description: 'Pasivní DNS dotaz (A, AAAA, MX, TXT, NS) pro platnou veřejnou doménu.',
    inputSchema: {
      type: 'object',
      properties: {
        hostname: { type: 'string', description: 'Doménové jméno (např. example.org).' },
      },
      required: ['hostname'],
    },
    sampleArgs: { hostname: 'example.org' },
  },
  {
    name: 'osint.cert.parse_subject',
    category: 'osint',
    description: 'Pasivní revize domény a generování kontrolního seznamu pro TLS/CT hygienu.',
    inputSchema: {
      type: 'object',
      properties: {
        domain: { type: 'string', description: 'Doména ke kontrole TLS hygieny.' },
      },
      required: ['domain'],
    },
    sampleArgs: { domain: 'api.example.org' },
  },
];

export function sanitizeScopes(input: unknown): ApiScope[] {
  if (!Array.isArray(input)) return [...DEFAULT_JWT_SCOPES];
  const allowed = new Set<string>(ALL_API_SCOPES);
  const filtered = Array.from(
    new Set(
      input
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.trim())
        .filter((s) => allowed.has(s))
    )
  ) as ApiScope[];
  return filtered.length > 0 ? filtered : ['read'];
}

export function buildOpenApiV10Spec(baseUrl: string): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const ep of API_V10_ENDPOINTS) {
    const methodKey = ep.method.toLowerCase();
    paths[ep.path] = paths[ep.path] ?? {};
    const op: Record<string, unknown> = {
      operationId: ep.id,
      tags: [ep.tag],
      summary: ep.summary,
      security:
        ep.auth === 'public'
          ? []
          : [{ bearerJwt: ep.requiredScope ? [ep.requiredScope] : [] }, { scopedToken: [] }],
      responses: {
        '200': {
          description: ep.stream === 'sse'
            ? 'Server-Sent Events stream (text/event-stream)'
            : ep.stream === 'zip'
              ? 'ZIP archiv Python FastAPI V10 (application/zip)'
              : 'Úspěšná odpověď',
        },
        ...(ep.auth === 'public' ? {} : { '401': { description: 'Chybějící nebo neplatný JWT / session token' } }),
      },
    };
    if (ep.sampleBody) {
      op.requestBody = {
        required: true,
        content: {
          'application/json': {
            example: ep.sampleBody,
          },
        },
      };
    }
    paths[ep.path][methodKey] = op;
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'COPILOTGEN NEXUS X · FastAPI V10 & Full-Duplex Hub',
      version: '10.0.0',
      description:
        'Sjednocená V10 HTTP + SSE + WebSocket + MCP + pasivní OSINT vrstva s vlastní HS256 JWT autentizací (rotace refresh tokenů) a abstraktním lokálním AI adaptérem bez povinných cloud API klíčů.',
    },
    servers: [{ url: baseUrl || 'http://localhost:3000', description: 'Aktuální instance NEXUS X' }],
    components: {
      securitySchemes: {
        bearerJwt: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'HS256 JWT Access token vydaný přes POST /api/v10/auth/token (platnost 15 min).',
        },
        scopedToken: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Nexus-Token',
          description: 'Interní scopovaný token (nx_...) uložený na serveru jako HMAC-SHA256 hash.',
        },
      },
    },
    paths,
    webhooks: {
      'ws://duplex': {
        post: {
          summary: 'Full-duplex WebSocket protokol /ws/v10/duplex',
          description:
            'Podporované zprávy: auth, ping/pong, room:join, router:prompt (stream router:chunk + router:done), mcp:call, broadcast:event.',
        },
      },
    },
  };
}

export function generateClientSnippet(
  endpoint: ApiEndpointContract,
  lang: 'curl' | 'typescript' | 'python',
  baseUrl: string,
  tokenPlaceholder = '<JWT_ACCESS_TOKEN>'
): string {
  const safeBase = (baseUrl || 'http://localhost:3000').replace(/\/+$/, '');
  const fullUrl = `${safeBase}${endpoint.path}`;
  const hasBody = Boolean(endpoint.sampleBody && endpoint.method !== 'GET' && endpoint.method !== 'DELETE');
  const bodyJson = hasBody ? JSON.stringify(endpoint.sampleBody, null, 2) : '';

  if (lang === 'curl') {
    const parts = [`curl -X ${endpoint.method} "${fullUrl}"`];
    if (endpoint.auth !== 'public') {
      parts.push(`  -H "Authorization: Bearer ${tokenPlaceholder}"`);
    }
    if (hasBody) {
      parts.push(`  -H "Content-Type: application/json"`);
      parts.push(`  -d '${JSON.stringify(endpoint.sampleBody)}'`);
    }
    if (endpoint.stream === 'zip') {
      parts.push(`  --output nexus-fastapi-v10.zip`);
    }
    return parts.join(' \\\n');
  }

  if (lang === 'typescript') {
    const headerLines = [
      ...(endpoint.auth !== 'public'
        ? [`    Authorization: \`Bearer ${tokenPlaceholder}\`,`]
        : []),
      ...(hasBody ? [`    "Content-Type": "application/json",`] : []),
    ];
    const bodyLine = hasBody ? `  body: JSON.stringify(${bodyJson}),\n` : '';
    const parser =
      endpoint.stream === 'sse'
        ? `const text = await res.text();\nconsole.log(text);`
        : endpoint.stream === 'zip'
          ? `const blob = await res.blob();\nconsole.log("ZIP bytes:", blob.size);`
          : `const data = await res.json();\nconsole.log(data);`;

    return `const res = await fetch("${fullUrl}", {\n  method: "${endpoint.method}",\n  headers: {\n${headerLines.join('\n')}\n  },\n${bodyLine}});\nif (!res.ok) throw new Error(\`HTTP \${res.status}\`);\n${parser}`;
  }

  const pyHeaders: string[] = [];
  if (endpoint.auth !== 'public') {
    pyHeaders.push(`    "Authorization": "Bearer ${tokenPlaceholder}",`);
  }
  if (hasBody) {
    pyHeaders.push(`    "Content-Type": "application/json",`);
  }
  const pyBody = hasBody ? `    json=${bodyJson.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None')},\n` : '';
  const pyOut =
    endpoint.stream === 'zip'
      ? `    open("nexus-fastapi-v10.zip", "wb").write(res.content)`
      : endpoint.stream === 'sse'
        ? `    print(res.text)`
        : `    print(res.json())`;

  return `import httpx\n\nheaders = {\n${pyHeaders.join('\n')}\n}\nwith httpx.Client(timeout=30.0) as client:\n    res = client.request(\n        "${endpoint.method}",\n        "${fullUrl}",\n        headers=headers,\n${pyBody}    )\n    res.raise_for_status()\n${pyOut}`;
}

export interface GeneratedProjectFile {
  path: string;
  language: string;
  content: string;
}

export function buildFastApiV10Files(): GeneratedProjectFile[] {
  return [
    {
      path: 'requirements.txt',
      language: 'text',
      content: `fastapi>=0.115.0
uvicorn[standard]>=0.32.0
pydantic>=2.9.0
PyJWT>=2.9.0
httpx>=0.27.0
websockets>=13.1
pytest>=8.3.0
`,
    },
    {
      path: '.env.example',
      language: 'text',
      content: `# Nastavte silný náhodný řetězec pro produkci (min. 32 znaků).
NEXUS_JWT_SECRET=
NEXUS_JWT_ISSUER=copilotgen-nexus-x
NEXUS_JWT_AUDIENCE=nexus-v10-api

# Lokální / self-hosted AI backend (např. Ollama nebo vLLM, nepovinné).
LOCAL_AI_PROVIDER=local-engine
LOCAL_AI_BASE_URL=
LOCAL_AI_MODEL=local-reasoner-v10

# Povolené originy CORS (oddělené čárkou).
CORS_ORIGINS=http://localhost:3000
`,
    },
    {
      path: 'auth_jwt.py',
      language: 'python',
      content: `import hashlib
import hmac
import os
import secrets
import time
import uuid
from typing import Dict, List, Set, Tuple

import jwt
from fastapi import Depends, HTTPException, Request, status

JWT_SECRET = os.getenv("NEXUS_JWT_SECRET") or secrets.token_hex(32)
JWT_ALGORITHM = "HS256"
JWT_ISSUER = os.getenv("NEXUS_JWT_ISSUER", "copilotgen-nexus-x")
JWT_AUDIENCE = os.getenv("NEXUS_JWT_AUDIENCE", "nexus-v10-api")
ACCESS_TTL_SEC = 15 * 60
REFRESH_TTL_SEC = 7 * 24 * 3600

ALL_SCOPES: Set[str] = {"read", "router", "mcp", "osint", "duplex", "export", "admin"}

# V produkci nahraďte perzistentním PostgreSQL / Redis úložištěm.
_refresh_store: Dict[str, dict] = {}
_api_tokens: Dict[str, dict] = {}


def _digest(raw: str) -> str:
    return hmac.new(JWT_SECRET.encode(), raw.encode(), hashlib.sha256).hexdigest()


def sanitize_scopes(scopes: List[str] | None) -> List[str]:
    if not scopes:
        return ["read", "router", "mcp", "osint", "duplex", "export"]
    clean = sorted({s.strip() for s in scopes if s.strip() in ALL_SCOPES})
    return clean or ["read"]


def issue_token_pair(subject: str, email: str, scopes: List[str] | None = None) -> dict:
    now = int(time.time())
    valid_scopes = sanitize_scopes(scopes)
    family_id = str(uuid.uuid4())
    refresh_jti = str(uuid.uuid4())
    access_jti = str(uuid.uuid4())

    access_payload = {
        "sub": subject,
        "email": email,
        "scopes": valid_scopes,
        "typ": "access",
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
        "jti": access_jti,
        "iat": now,
        "exp": now + ACCESS_TTL_SEC,
    }
    refresh_payload = {
        "sub": subject,
        "email": email,
        "scopes": valid_scopes,
        "typ": "refresh",
        "fam": family_id,
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
        "jti": refresh_jti,
        "iat": now,
        "exp": now + REFRESH_TTL_SEC,
    }
    access_token = jwt.encode(access_payload, JWT_SECRET, algorithm=JWT_ALGORITHM)
    refresh_token = jwt.encode(refresh_payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

    _refresh_store[refresh_jti] = {
        "hash": _digest(refresh_token),
        "family_id": family_id,
        "revoked": False,
        "exp": now + REFRESH_TTL_SEC,
    }
    return {
        "tokenType": "Bearer",
        "accessToken": access_token,
        "refreshToken": refresh_token,
        "expiresIn": ACCESS_TTL_SEC,
        "refreshExpiresIn": REFRESH_TTL_SEC,
        "scopes": valid_scopes,
    }


def rotate_refresh_token(refresh_token: str) -> dict:
    try:
        payload = jwt.decode(
            refresh_token,
            JWT_SECRET,
            algorithms=[JWT_ALGORITHM],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail="Neplatný refresh token") from exc

    if payload.get("typ") != "refresh":
        raise HTTPException(status_code=401, detail="Očekáván refresh token")

    jti = payload.get("jti", "")
    rec = _refresh_store.get(jti)
    if not rec or rec["revoked"] or not hmac.compare_digest(rec["hash"], _digest(refresh_token)):
        fam = payload.get("fam")
        for item in _refresh_store.values():
            if item["family_id"] == fam:
                item["revoked"] = True
        raise HTTPException(status_code=401, detail="Refresh token byl zneplatněn nebo znovu použit")

    rec["revoked"] = True
    return issue_token_pair(payload["sub"], payload.get("email", ""), payload.get("scopes", []))


def verify_bearer_string(raw_token: str) -> dict:
    if raw_token.startswith("nx_"):
        token_hash = _digest(raw_token)
        for rec in _api_tokens.values():
            if not rec["revoked"] and hmac.compare_digest(rec["hash"], token_hash):
                return {"sub": rec["sub"], "scopes": rec["scopes"], "authKind": "scoped_token"}
        raise HTTPException(status_code=401, detail="Neplatný interní token")

    try:
        payload = jwt.decode(
            raw_token,
            JWT_SECRET,
            algorithms=[JWT_ALGORITHM],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail="JWT token je neplatný nebo vypršel") from exc

    if payload.get("typ") != "access":
        raise HTTPException(status_code=401, detail="Očekáván access token")
    return {
        "sub": payload["sub"],
        "email": payload.get("email", ""),
        "scopes": payload.get("scopes", []),
        "authKind": "jwt",
    }


def extract_auth_principal(request: Request) -> dict:
    auth = request.headers.get("Authorization", "")
    raw = auth[7:].strip() if auth.startswith("Bearer ") else request.headers.get("X-Nexus-Token", "").strip()
    if not raw:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Chybí autentizace")
    return verify_bearer_string(raw)


def require_scope(scope: str):
    def _dep(principal: dict = Depends(extract_auth_principal)) -> dict:
        scopes = principal.get("scopes", [])
        if scope not in scopes and "admin" not in scopes:
            raise HTTPException(status_code=403, detail=f"Chybí oprávnění: {scope}")
        return principal
    return _dep


def create_scoped_token(subject: str, name: str, scopes: List[str]) -> Tuple[str, dict]:
    raw = f"nx_{secrets.token_urlsafe(24)}"
    tid = str(uuid.uuid4())
    valid_scopes = sanitize_scopes(scopes)
    rec = {
        "id": tid,
        "name": name.strip()[:80] or "Internal Token",
        "prefix": raw[:10],
        "sub": subject,
        "scopes": valid_scopes,
        "hash": _digest(raw),
        "revoked": False,
    }
    _api_tokens[tid] = rec
    public = {k: v for k, v in rec.items() if k != "hash"}
    return raw, public
`,
    },
    {
      path: 'ai_adapter.py',
      language: 'python',
      content: `import os
import time
from abc import ABC, abstractmethod
from typing import AsyncIterator

import httpx


class AiProviderAdapter(ABC):
    @abstractmethod
    async def complete(self, prompt: str, mode: str) -> dict:
        raise NotImplementedError

    @abstractmethod
    async def stream(self, prompt: str, mode: str) -> AsyncIterator[str]:
        raise NotImplementedError


class LocalEngineAdapter(AiProviderAdapter):
    """Vestavěný deterministický adaptér bez externích placených klíčů."""

    async def complete(self, prompt: str, mode: str) -> dict:
        started = time.perf_counter()
        summary = (
            f"[LOCAL-ENGINE · {mode}] Zpracováno lokálně bez placeného API klíče.\\n"
            f"Vstup ({len(prompt)} znaků): {prompt[:220]}\\n"
            "Doporučené kroky: 1) ověřit JWT scope, 2) spustit pasivní OSINT/MCP validaci, "
            "3) logovat latenci a korelační ID bez ukládání tajemství."
        )
        return {
            "provider": "local-engine",
            "model": "local-reasoner-v10",
            "mode": mode,
            "content": summary,
            "latencyMs": int((time.perf_counter() - started) * 1000),
            "requiresPaidKey": False,
        }

    async def stream(self, prompt: str, mode: str) -> AsyncIterator[str]:
        result = await self.complete(prompt, mode)
        for token in result["content"].split(" "):
            yield token + " "


class SelfHostedHttpAdapter(AiProviderAdapter):
    """Adaptér pro vlastní Ollama / vLLM / OpenAI-compatible server z env."""

    def __init__(self, base_url: str, model: str):
        self.base_url = base_url.rstrip("/")
        self.model = model

    async def complete(self, prompt: str, mode: str) -> dict:
        started = time.perf_counter()
        async with httpx.AsyncClient(timeout=30.0) as client:
            res = await client.post(
                f"{self.base_url}/v1/chat/completions",
                json={
                    "model": self.model,
                    "messages": [
                        {"role": "system", "content": f"NEXUS X mode={mode}"},
                        {"role": "user", "content": prompt},
                    ],
                },
            )
            res.raise_for_status()
            data = res.json()
            text = data["choices"][0]["message"]["content"]
            return {
                "provider": "self-hosted-http",
                "model": self.model,
                "mode": mode,
                "content": text,
                "latencyMs": int((time.perf_counter() - started) * 1000),
                "requiresPaidKey": False,
            }

    async def stream(self, prompt: str, mode: str) -> AsyncIterator[str]:
        result = await self.complete(prompt, mode)
        for word in result["content"].split(" "):
            yield word + " "


def get_ai_adapter(preferred: str | None = None) -> AiProviderAdapter:
    base_url = os.getenv("LOCAL_AI_BASE_URL", "").strip()
    model = os.getenv("LOCAL_AI_MODEL", "local-reasoner-v10").strip()
    if preferred == "self-hosted-http" and base_url:
        return SelfHostedHttpAdapter(base_url, model)
    return LocalEngineAdapter()
`,
    },
    {
      path: 'osint_tools.py',
      language: 'python',
      content: `import ipaddress
import re
from urllib.parse import urlparse


def classify_ip(ip_str: str) -> dict:
    addr = ipaddress.ip_address(ip_str.strip())
    flags = []
    if addr.is_private:
        flags.append("private_rfc1918")
    if addr.is_loopback:
        flags.append("loopback")
    if addr.is_link_local:
        flags.append("link_local_metadata_risk")
    if addr.is_multicast:
        flags.append("multicast")
    if not flags:
        flags.append("public_unicast")
    return {"ip": str(addr), "version": addr.version, "flags": flags}


def inspect_url_static(raw_url: str) -> dict:
    parsed = urlparse(raw_url.strip())
    warnings = []
    if parsed.scheme not in ("http", "https"):
        warnings.append(f"unsupported_scheme:{parsed.scheme}")
    if parsed.hostname and "xn--" in parsed.hostname.lower():
        warnings.append("punycode_idn_indicator")
    if re.search(r"(api_key|token|secret|password)=", parsed.query, re.I):
        warnings.append("possible_secret_in_query")
    if ".." in parsed.path or "//" in parsed.query:
        warnings.append("path_or_redirect_anomaly")
    return {
        "scheme": parsed.scheme,
        "hostname": parsed.hostname,
        "path": parsed.path,
        "warnings": warnings,
        "fetchedRemotely": False,
    }


def extract_iocs(text: str) -> dict:
    cves = sorted(set(re.findall(r"CVE-\\d{4}-\\d{4,7}", text, re.I)))
    sha256 = sorted(set(re.findall(r"\\b[a-fA-F0-9]{64}\\b", text)))
    md5 = sorted(set(re.findall(r"\\b[a-fA-F0-9]{32}\\b", text)))
    ips = sorted(set(re.findall(r"\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b", text)))
    emails = sorted(set(re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}", text)))
    urls = sorted(set(re.findall(r"https?://[^\\s\"'<>]+", text)))
    defanged_urls = [u.replace("http", "hxxp").replace(".", "[.]") for u in urls]
    return {
        "cves": cves,
        "sha256": sha256,
        "md5": md5,
        "ipv4": ips,
        "emails": emails,
        "defangedUrls": defanged_urls,
    }
`,
    },
    {
      path: 'mcp_server.py',
      language: 'python',
      content: `from ai_adapter import get_ai_adapter
from osint_tools import classify_ip, extract_iocs, inspect_url_static

MCP_TOOLS = [
    {"name": "nexus.router.dispatch", "description": "Lokální AI router bez placeného klíče"},
    {"name": "osint.ip.classify", "description": "Pasivní klasifikace IPv4/IPv6"},
    {"name": "osint.url.inspect", "description": "Statická analýza URL"},
    {"name": "osint.ioc.extract", "description": "Extrakce a zneškodnění IoC"},
]


async def handle_mcp_jsonrpc(payload: dict) -> dict:
    req_id = payload.get("id")
    method = payload.get("method", "")
    params = payload.get("params") or {}

    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": "2025-03-26",
                "serverInfo": {"name": "nexus-x-v10-mcp", "version": "10.0.0"},
                "capabilities": {"tools": {"listChanged": False}},
            },
        }
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": MCP_TOOLS}}
    if method == "tools/call":
        name = params.get("name", "")
        args = params.get("arguments") or {}
        if name == "nexus.router.dispatch":
            data = await get_ai_adapter().complete(str(args.get("prompt", "")), str(args.get("mode", "FAST")))
        elif name == "osint.ip.classify":
            data = classify_ip(str(args.get("ip", "")))
        elif name == "osint.url.inspect":
            data = inspect_url_static(str(args.get("url", "")))
        elif name == "osint.ioc.extract":
            data = extract_iocs(str(args.get("text", "")))
        else:
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": f"Neznámý MCP nástroj: {name}"},
            }
        return {"jsonrpc": "2.0", "id": req_id, "result": {"content": data}}
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": -32601, "message": f"Neznámá MCP metoda: {method}"},
    }
`,
    },
    {
      path: 'main.py',
      language: 'python',
      content: `import asyncio
import json
import os
import time
from typing import List

from fastapi import Depends, FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ai_adapter import get_ai_adapter
from auth_jwt import (
    create_scoped_token,
    extract_auth_principal,
    issue_token_pair,
    require_scope,
    rotate_refresh_token,
    verify_bearer_string,
)
from mcp_server import handle_mcp_jsonrpc

app = FastAPI(
    title="COPILOTGEN NEXUS X · FastAPI V10",
    version="10.0.0",
)

origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Nexus-Token"],
)


class TokenRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=254)
    scopes: List[str] = Field(default_factory=lambda: ["read", "router", "mcp", "osint", "duplex"])


class RefreshRequest(BaseModel):
    refreshToken: str = Field(..., min_length=20)


class RouterRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=12000)
    mode: str = Field(default="FAST", pattern="^(FAST|DOCS|CODE|REASONING)$")
    provider: str = Field(default="local-engine")


@app.get("/api/v10/health")
async def health():
    return {"ok": True, "version": "10.0.0", "auth": "jwt_hs256", "defaultProvider": "local-engine"}


@app.post("/api/v10/auth/token")
async def issue_tokens(body: TokenRequest):
    # V produkci nejprve ověřte uživatelskou OTP relaci nebo podnikové SSO.
    return issue_token_pair(subject=body.email, email=body.email, scopes=body.scopes)


@app.post("/api/v10/auth/refresh")
async def refresh_tokens(body: RefreshRequest):
    return rotate_refresh_token(body.refreshToken)


@app.post("/api/v10/router/complete")
async def router_complete(body: RouterRequest, _p: dict = Depends(require_scope("router"))):
    return await get_ai_adapter(body.provider).complete(body.prompt, body.mode)


@app.post("/api/v10/router/stream")
async def router_stream(body: RouterRequest, _p: dict = Depends(require_scope("router"))):
    adapter = get_ai_adapter(body.provider)

    async def gen():
        async for chunk in adapter.stream(body.prompt, body.mode):
            yield f"data: {json.dumps({'delta': chunk}, ensure_ascii=False)}\\n\\n"
        yield "event: done\\ndata: {}\\n\\n"

    return StreamingResponse(gen(), media_type="text/event-stream")


@app.post("/api/v10/mcp")
async def mcp_endpoint(payload: dict, _p: dict = Depends(require_scope("mcp"))):
    return await handle_mcp_jsonrpc(payload)


@app.websocket("/ws/v10/duplex")
async def duplex_ws(ws: WebSocket):
    await ws.accept()
    principal = None
    try:
        auth_msg = await asyncio.wait_for(ws.receive_json(), timeout=5.0)
        if auth_msg.get("type") != "auth" or not auth_msg.get("token"):
            await ws.close(code=4001)
            return
        principal = verify_bearer_string(str(auth_msg["token"]))
        await ws.send_json({"type": "auth:ok", "sub": principal["sub"], "scopes": principal["scopes"]})

        while True:
            msg = await ws.receive_json()
            mtype = msg.get("type")
            if mtype == "ping":
                await ws.send_json({"type": "pong", "clientTs": msg.get("ts"), "serverTs": int(time.time() * 1000)})
            elif mtype == "router:prompt":
                adapter = get_ai_adapter()
                async for chunk in adapter.stream(str(msg.get("prompt", "")), str(msg.get("mode", "FAST"))):
                    await ws.send_json({"type": "router:chunk", "delta": chunk})
                await ws.send_json({"type": "router:done"})
            elif mtype == "mcp:call":
                res = await handle_mcp_jsonrpc(msg.get("payload") or {})
                await ws.send_json({"type": "mcp:result", "result": res})
    except (WebSocketDisconnect, asyncio.TimeoutError, Exception):
        try:
            await ws.close()
        except Exception:
            pass
`,
    },
    {
      path: 'Dockerfile',
      language: 'dockerfile',
      content: `FROM python:3.12-slim
WORKDIR /app
RUN useradd -m -u 10001 nexus
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
USER nexus
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
`,
    },
    {
      path: 'tests/test_api_v10.py',
      language: 'python',
      content: `from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_health_and_jwt_flow():
    h = client.get("/api/v10/health")
    assert h.status_code == 200
    assert h.json()["defaultProvider"] == "local-engine"

    tok = client.post("/api/v10/auth/token", json={"email": "ops@example.org", "scopes": ["read", "router", "mcp"]})
    assert tok.status_code == 200
    pair = tok.json()
    headers = {"Authorization": f"Bearer {pair['accessToken']}"}

    comp = client.post("/api/v10/router/complete", json={"prompt": "Test", "mode": "FAST"}, headers=headers)
    assert comp.status_code == 200
    assert comp.json()["requiresPaidKey"] is False

    rot = client.post("/api/v10/auth/refresh", json={"refreshToken": pair["refreshToken"]})
    assert rot.status_code == 200
`,
    },
    {
      path: 'README.md',
      language: 'markdown',
      content: `# COPILOTGEN NEXUS X · FastAPI V10 Package

Produkční šablona FastAPI V10 s vlastní HS256 JWT autentizací (rotace refresh tokenů), lokálním AI adaptérem bez placených API klíčů, All-in-One MCP serverem (JSON-RPC 2.0), pasivními OSINT nástroji a full-duplex WebSocket kanálem.

## Lokální spuštění
\`\`\`bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
\`\`\`

## Testy
\`\`\`bash
pytest -q
\`\`\`

## Docker
\`\`\`bash
docker build -t nexus-fastapi-v10 .
docker run -p 8000:8000 -e NEXUS_JWT_SECRET="$(openssl rand -hex 32)" nexus-fastapi-v10
\`\`\`
`,
    },
  ];
}
