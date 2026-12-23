import type {
  AiProviderDescriptor,
  ApiScope,
  GeneratedProjectFile,
  McpToolDefinition,
} from '../domain/apiV10';

export interface JwtTokenPair {
  tokenType: 'Bearer';
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
  expiresAt: string;
  scopes: ApiScope[];
  familyId: string;
}

export interface ScopedApiTokenItem {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiScope[];
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface DuplexHistoryEvent {
  id: string;
  roomId: string;
  eventType: string;
  payload: Record<string, unknown>;
  latencyMs: number;
  createdAt: string;
}

export interface V10HealthResponse {
  ok: boolean;
  version: string;
  authModes: string[];
  jwtIssuer: string;
  jwtAudience: string;
  defaultProvider: string;
  requiresPaidApiKey: boolean;
  duplex: { activeConnections: number; rooms: number };
  mcpToolsCount: number;
}

function buildHeaders(accessToken?: string | null, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'nexus-client',
    ...(extra || {}),
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

async function readJsonOrThrow<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function fetchV10Health(): Promise<V10HealthResponse> {
  const res = await fetch('/api/v10/health', { credentials: 'include' });
  return readJsonOrThrow(res);
}

export async function fetchV10Contracts(accessToken?: string | null): Promise<{
  version: string;
  openapi: string;
  mcpProtocol: string;
  auth: {
    algorithm: string;
    accessTtlSec: number;
    refreshTtlSec: number;
    reuseDetection: boolean;
    activeAuthKind: string;
  };
  providers: AiProviderDescriptor[];
  duplexEndpoint: string;
  duplexEvents: string[];
  mcpTools: McpToolDefinition[];
}> {
  const res = await fetch('/api/v10/contracts', {
    credentials: 'include',
    headers: buildHeaders(accessToken),
  });
  return readJsonOrThrow(res);
}

export async function issueV10JwtPair(scopes: ApiScope[]): Promise<JwtTokenPair> {
  const res = await fetch('/api/v10/auth/token', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(null, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ scopes }),
  });
  return readJsonOrThrow(res);
}

export async function refreshV10JwtPair(refreshToken: string): Promise<JwtTokenPair> {
  const res = await fetch('/api/v10/auth/refresh', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nexus-client' },
    body: JSON.stringify({ refreshToken }),
  });
  return readJsonOrThrow(res);
}

export async function revokeV10JwtPair(refreshToken: string, accessToken?: string | null): Promise<{ ok: boolean }> {
  const res = await fetch('/api/v10/auth/revoke', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ refreshToken }),
  });
  return readJsonOrThrow(res);
}

export async function fetchScopedTokens(accessToken?: string | null): Promise<{ tokens: ScopedApiTokenItem[] }> {
  const res = await fetch('/api/v10/tokens', {
    credentials: 'include',
    headers: buildHeaders(accessToken),
  });
  return readJsonOrThrow(res);
}

export async function createScopedToken(params: {
  name: string;
  scopes: ApiScope[];
  expiresInDays: number;
  accessToken?: string | null;
}): Promise<{ rawToken: string; record: ScopedApiTokenItem }> {
  const res = await fetch('/api/v10/tokens', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(params.accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      name: params.name,
      scopes: params.scopes,
      expiresInDays: params.expiresInDays,
    }),
  });
  return readJsonOrThrow(res);
}

export async function deleteScopedToken(id: string, accessToken?: string | null): Promise<{ ok: boolean }> {
  const res = await fetch(`/api/v10/tokens/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(accessToken),
  });
  return readJsonOrThrow(res);
}

export async function executeV10Request(params: {
  method: string;
  path: string;
  body?: string;
  accessToken?: string | null;
}): Promise<{ status: number; latencyMs: number; contentType: string; bodyText: string }> {
  const started = performance.now();
  const hasBody = params.method !== 'GET' && params.method !== 'DELETE' && params.body?.trim();
  const res = await fetch(params.path, {
    method: params.method,
    credentials: 'include',
    headers: buildHeaders(
      params.accessToken,
      hasBody ? { 'Content-Type': 'application/json' } : undefined
    ),
    body: hasBody ? params.body : undefined,
  });
  const contentType = res.headers.get('content-type') || '';
  const latencyMs = Math.round(performance.now() - started);
  if (contentType.includes('application/zip')) {
    const blob = await res.blob();
    return {
      status: res.status,
      latencyMs,
      contentType,
      bodyText: `ZIP archiv připraven (${blob.size} bajtů). Použijte záložku "Export FastAPI V10" pro stažení souboru.`,
    };
  }
  const bodyText = await res.text();
  return { status: res.status, latencyMs, contentType, bodyText };
}

export async function callMcpEndpoint(
  payload: Record<string, unknown>,
  accessToken?: string | null
): Promise<Record<string, unknown>> {
  const res = await fetch('/api/v10/mcp', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders(accessToken, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res);
}

export async function fetchDuplexHistory(accessToken?: string | null): Promise<{
  stats: { activeConnections: number; rooms: number };
  events: DuplexHistoryEvent[];
}> {
  const res = await fetch('/api/v10/duplex/history', {
    credentials: 'include',
    headers: buildHeaders(accessToken),
  });
  return readJsonOrThrow(res);
}

export async function fetchFastApiBundleFiles(
  accessToken?: string | null
): Promise<{ files: GeneratedProjectFile[] }> {
  const res = await fetch('/api/v10/export/files', {
    credentials: 'include',
    headers: buildHeaders(accessToken),
  });
  return readJsonOrThrow(res);
}

export async function downloadFastApiBundleZip(accessToken?: string | null): Promise<number> {
  const res = await fetch('/api/v10/export/fastapi-bundle.zip', {
    credentials: 'include',
    headers: buildHeaders(accessToken),
  });
  if (!res.ok) {
    throw new Error(`Stažení ZIP archivu selhalo (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nexus-fastapi-v10.zip';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return blob.size;
}
