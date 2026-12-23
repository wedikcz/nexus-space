import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  ALL_API_SCOPES,
  sanitizeScopes,
  type ApiScope,
} from '../src/domain/apiV10.ts';
import {
  extractSessionToken,
  resolveSessionUser,
  type AuthUserRow,
  type AuthenticatedRequest,
} from './auth.ts';
import { db, getTodayDateString } from './db.ts';

const JWT_SECRET =
  process.env.JWT_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const TOKEN_HASH_SALT =
  process.env.TOKEN_HASH_SALT?.trim() || JWT_SECRET;

export const JWT_ISSUER = 'copilotgen-nexus-x';
export const JWT_AUDIENCE = 'nexus-v10-api';
export const JWT_ACCESS_TTL_SEC = 15 * 60;
export const JWT_REFRESH_TTL_SEC = 7 * 24 * 60 * 60;

export interface JwtClaims {
  sub: string;
  email: string;
  plan: string;
  scopes: ApiScope[];
  typ: 'access' | 'refresh';
  fam?: string;
  iss: string;
  aud: string;
  jti: string;
  iat: number;
  exp: number;
}

export interface V10AuthPrincipal {
  user: AuthUserRow;
  authKind: 'jwt' | 'scoped_token' | 'session';
  scopes: ApiScope[];
  tokenId?: string;
  tokenPrefix?: string;
  expiresAt?: number;
  viaCookie: boolean;
}

export interface V10AuthenticatedRequest extends AuthenticatedRequest {
  v10Principal?: V10AuthPrincipal;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function hmacHex(value: string): string {
  return crypto
    .createHmac('sha256', TOKEN_HASH_SALT)
    .update(value)
    .digest('hex');
}

function signHs256(claims: JwtClaims): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify(claims));
  const data = `${header}.${payload}`;
  const sig = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(data)
    .digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

export function verifyHs256Jwt(
  rawToken: string,
  expectedType: 'access' | 'refresh'
): JwtClaims | null {
  const parts = rawToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== 'HS256') return null;

    const data = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac('sha256', JWT_SECRET)
      .update(data)
      .digest();
    const actualSig = base64UrlDecode(sigB64);
    if (
      expectedSig.length !== actualSig.length ||
      !crypto.timingSafeEqual(expectedSig, actualSig)
    ) {
      return null;
    }

    const claims = JSON.parse(
      base64UrlDecode(payloadB64).toString('utf8')
    ) as JwtClaims;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      claims.iss !== JWT_ISSUER ||
      claims.aud !== JWT_AUDIENCE ||
      claims.typ !== expectedType ||
      typeof claims.exp !== 'number' ||
      claims.exp < nowSec ||
      typeof claims.sub !== 'string' ||
      !claims.sub
    ) {
      return null;
    }
    return {
      ...claims,
      scopes: sanitizeScopes(claims.scopes),
    };
  } catch {
    return null;
  }
}

export function issueJwtTokenPair(
  user: AuthUserRow,
  requestedScopes?: unknown,
  existingFamilyId?: string
): {
  tokenType: 'Bearer';
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
  expiresAt: string;
  scopes: ApiScope[];
  familyId: string;
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const scopes = sanitizeScopes(requestedScopes);
  const familyId = existingFamilyId || crypto.randomUUID();
  const accessJti = crypto.randomUUID();
  const refreshJti = crypto.randomUUID();

  const accessClaims: JwtClaims = {
    sub: user.id,
    email: user.email,
    plan: user.plan,
    scopes,
    typ: 'access',
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    jti: accessJti,
    iat: nowSec,
    exp: nowSec + JWT_ACCESS_TTL_SEC,
  };

  const refreshClaims: JwtClaims = {
    sub: user.id,
    email: user.email,
    plan: user.plan,
    scopes,
    typ: 'refresh',
    fam: familyId,
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    jti: refreshJti,
    iat: nowSec,
    exp: nowSec + JWT_REFRESH_TTL_SEC,
  };

  const accessToken = signHs256(accessClaims);
  const refreshToken = signHs256(refreshClaims);
  const nowMs = Date.now();

  db.prepare(
    `INSERT INTO jwt_refresh_tokens (id, jti, user_id, token_hash, family_id, scopes_json, expires_at, revoked_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`
  ).run(
    crypto.randomUUID(),
    refreshJti,
    user.id,
    hmacHex(refreshToken),
    familyId,
    JSON.stringify(scopes),
    (nowSec + JWT_REFRESH_TTL_SEC) * 1000,
    nowMs
  );

  return {
    tokenType: 'Bearer',
    accessToken,
    refreshToken,
    expiresIn: JWT_ACCESS_TTL_SEC,
    refreshExpiresIn: JWT_REFRESH_TTL_SEC,
    expiresAt: new Date(accessClaims.exp * 1000).toISOString(),
    scopes,
    familyId,
  };
}

function loadUserById(userId: string): AuthUserRow | null {
  const user = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(userId) as AuthUserRow | undefined;
  if (!user) return null;
  const today = getTodayDateString();
  if (user.quota_date !== today) {
    db.prepare('UPDATE users SET used_today = 0, quota_date = ? WHERE id = ?').run(
      today,
      user.id
    );
    user.used_today = 0;
    user.quota_date = today;
  }
  return user;
}

export function rotateJwtRefreshToken(rawRefreshToken: string):
  | {
      ok: true;
      pair: ReturnType<typeof issueJwtTokenPair>;
    }
  | { ok: false; error: string } {
  const claims = verifyHs256Jwt(rawRefreshToken.trim(), 'refresh');
  if (!claims || !claims.jti || !claims.fam) {
    return { ok: false, error: 'Refresh token je neplatný nebo vypršel.' };
  }

  const row = db
    .prepare(
      'SELECT id, user_id, token_hash, family_id, scopes_json, expires_at, revoked_at FROM jwt_refresh_tokens WHERE jti = ?'
    )
    .get(claims.jti) as
    | {
        id: string;
        user_id: string;
        token_hash: string;
        family_id: string;
        scopes_json: string;
        expires_at: number;
        revoked_at: number | null;
      }
    | undefined;

  const nowMs = Date.now();
  const actualBuf = Buffer.from(hmacHex(rawRefreshToken.trim()), 'hex');
  const expectedBuf = row ? Buffer.from(row.token_hash, 'hex') : Buffer.alloc(0);
  const hashMatches =
    row &&
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);

  if (!row || !hashMatches || row.revoked_at !== null || row.expires_at < nowMs) {
    // Reuse detection: revoke entire token family immediately
    db.prepare(
      'UPDATE jwt_refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL'
    ).run(nowMs, claims.fam);
    return {
      ok: false,
      error: 'Refresh token byl již použit nebo zneplatněn. Celá rodina tokenů byla odvolána.',
    };
  }

  const user = loadUserById(row.user_id);
  if (!user) {
    return { ok: false, error: 'Účet spojený s tokenem nebyl nalezen.' };
  }

  db.prepare('UPDATE jwt_refresh_tokens SET revoked_at = ? WHERE id = ?').run(
    nowMs,
    row.id
  );
  const parsedScopes = JSON.parse(row.scopes_json || '[]');
  const pair = issueJwtTokenPair(user, parsedScopes, row.family_id);
  return { ok: true, pair };
}

export function revokeJwtRefreshTokenFamily(
  rawRefreshToken: string,
  restrictToUserId?: string
): boolean {
  const claims = verifyHs256Jwt(rawRefreshToken.trim(), 'refresh');
  if (!claims || !claims.fam) return false;
  if (restrictToUserId && claims.sub !== restrictToUserId) return false;
  const result = db
    .prepare(
      'UPDATE jwt_refresh_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL'
    )
    .run(Date.now(), claims.fam);
  return Number(result.changes || 0) > 0;
}

export interface ScopedTokenRecord {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiScope[];
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export function createScopedApiToken(params: {
  userId: string;
  name: string;
  scopes: unknown;
  expiresInDays?: number;
}): { rawToken: string; record: ScopedTokenRecord } {
  const safeName = params.name.trim().slice(0, 80) || 'Interní klient';
  const scopes = sanitizeScopes(params.scopes);
  const days = Math.max(1, Math.min(365, Math.floor(params.expiresInDays || 30)));
  const rawToken = `nx_${crypto.randomBytes(24).toString('base64url')}`;
  const prefix = rawToken.slice(0, 10);
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const expiresAtMs = Date.now() + days * 24 * 60 * 60 * 1000;

  db.prepare(
    `INSERT INTO api_tokens (id, user_id, name, token_prefix, token_hash, scopes_json, expires_at, revoked_at, last_used_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
  ).run(
    id,
    params.userId,
    safeName,
    prefix,
    hmacHex(rawToken),
    JSON.stringify(scopes),
    expiresAtMs,
    createdAt
  );

  return {
    rawToken,
    record: {
      id,
      name: safeName,
      prefix,
      scopes,
      expiresAt: new Date(expiresAtMs).toISOString(),
      revokedAt: null,
      lastUsedAt: null,
      createdAt,
    },
  };
}

export function listScopedApiTokens(userId: string): ScopedTokenRecord[] {
  const rows = db
    .prepare(
      'SELECT id, name, token_prefix, scopes_json, expires_at, revoked_at, last_used_at, created_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC'
    )
    .all(userId) as Array<{
    id: string;
    name: string;
    token_prefix: string;
    scopes_json: string;
    expires_at: number;
    revoked_at: number | null;
    last_used_at: string | null;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    prefix: r.token_prefix,
    scopes: sanitizeScopes(JSON.parse(r.scopes_json || '[]')),
    expiresAt: new Date(r.expires_at).toISOString(),
    revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
    lastUsedAt: r.last_used_at,
    createdAt: r.created_at,
  }));
}

export function revokeScopedApiToken(userId: string, tokenId: string): boolean {
  const res = db
    .prepare(
      'UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL'
    )
    .run(Date.now(), tokenId, userId);
  return Number(res.changes || 0) > 0;
}

export function resolveRawBearerPrincipal(
  rawToken: string,
  viaCookie = false
): V10AuthPrincipal | null {
  const token = rawToken.trim();
  if (!token) return null;

  // 1) Scoped internal API token (nx_...)
  if (token.startsWith('nx_')) {
    const hash = hmacHex(token);
    const row = db
      .prepare(
        'SELECT id, user_id, token_prefix, scopes_json, expires_at, revoked_at FROM api_tokens WHERE token_hash = ?'
      )
      .get(hash) as
      | {
          id: string;
          user_id: string;
          token_prefix: string;
          scopes_json: string;
          expires_at: number;
          revoked_at: number | null;
        }
      | undefined;

    if (!row || row.revoked_at !== null || row.expires_at < Date.now()) {
      return null;
    }
    const user = loadUserById(row.user_id);
    if (!user) return null;
    db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      row.id
    );
    return {
      user,
      authKind: 'scoped_token',
      scopes: sanitizeScopes(JSON.parse(row.scopes_json || '[]')),
      tokenId: row.id,
      tokenPrefix: row.token_prefix,
      expiresAt: row.expires_at,
      viaCookie: false,
    };
  }

  // 2) HS256 JWT Access Token (three dot-separated parts)
  if (token.split('.').length === 3) {
    const claims = verifyHs256Jwt(token, 'access');
    if (!claims) return null;
    const user = loadUserById(claims.sub);
    if (!user) return null;
    return {
      user,
      authKind: 'jwt',
      scopes: sanitizeScopes(claims.scopes),
      tokenId: claims.jti,
      expiresAt: claims.exp * 1000,
      viaCookie: false,
    };
  }

  return null;
}

export function resolveAnyV10Principal(req: Request): V10AuthPrincipal | null {
  const customHeader = req.headers['x-nexus-token'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    const scoped = resolveRawBearerPrincipal(customHeader.trim(), false);
    if (scoped) return scoped;
  }

  const { token } = extractSessionToken(req);
  if (token && (token.startsWith('nx_') || token.split('.').length === 3)) {
    const bearerPrincipal = resolveRawBearerPrincipal(token, false);
    if (bearerPrincipal) return bearerPrincipal;
  }

  // 3) Fallback to existing OTP session auth (full workspace scopes)
  const sess = resolveSessionUser(req);
  if (sess) {
    return {
      user: sess.user,
      authKind: 'session',
      scopes: [...ALL_API_SCOPES],
      tokenId: sess.sessionId,
      viaCookie: sess.viaCookie,
    };
  }
  return null;
}

function isSameOriginMutationAllowed(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (xrw === 'nexus-client') return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const hostHeader = (
      (req.headers['x-forwarded-host'] as string | undefined) ||
      req.headers.host ||
      ''
    )
      .split(',')[0]
      .trim();
    return hostHeader.length > 0 && parsed.host === hostHeader;
  } catch {
    return false;
  }
}

export function requireV10Auth(requiredScope?: ApiScope) {
  return (
    req: V10AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    const principal = resolveAnyV10Principal(req);
    if (!principal) {
      res.status(401).json({
        error:
          'Neautorizovaný přístup. Přiložte platný JWT Access token, interní token nebo se přihlaste.',
      });
      return;
    }

    if (
      principal.viaCookie &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      !isSameOriginMutationAllowed(req)
    ) {
      res.status(403).json({ error: 'Neplatný původ požadavku.' });
      return;
    }

    if (
      requiredScope &&
      !principal.scopes.includes(requiredScope) &&
      !principal.scopes.includes('admin')
    ) {
      res.status(403).json({
        error: `Token postrádá požadované oprávnění: ${requiredScope}.`,
      });
      return;
    }

    req.v10Principal = principal;
    req.authUser = principal.user;
    req.sessionId = principal.tokenId;
    next();
  };
}
