import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, getTodayDateString } from './db.ts';
import { getSmtpConfigFromEnv, sendMailViaSmtp } from './smtp.ts';

const OTP_TTL_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const SERVER_SALT =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export const SESSION_COOKIE_NAME = 'nexus_session';

export interface AuthUserRow {
  id: string;
  email: string;
  plan: string;
  daily_quota: number;
  used_today: number;
  quota_date: string;
  created_at: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUserRow;
  sessionId?: string;
}

interface RateBucket {
  timestamps: number[];
}

const rateBuckets = new Map<string, RateBucket>();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);
  if (bucket.timestamps.length >= limit) {
    rateBuckets.set(key, bucket);
    return false;
  }
  bucket.timestamps.push(now);
  rateBuckets.set(key, bucket);
  return true;
}

function hashValue(value: string): string {
  return crypto
    .createHmac('sha256', SERVER_SALT)
    .update(value)
    .digest('hex');
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 254;
}

export function maskEmailForLog(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

export async function createAndDispatchOtp(
  email: string
): Promise<{
  ok: boolean;
  deliveryMode: 'email' | 'preview';
  previewCode?: string;
  expiresInMinutes: number;
  message: string;
}> {
  const normalized = normalizeEmail(email);
  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashValue(`${normalized}:${code}`);
  const now = Date.now();
  const id = crypto.randomUUID();

  // Invalidate prior unused tokens for this email
  db.prepare('UPDATE otp_tokens SET used = 1 WHERE email = ? AND used = 0').run(
    normalized
  );

  db.prepare(
    'INSERT INTO otp_tokens (id, email, code_hash, expires_at, attempts, used, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)'
  ).run(id, normalized, codeHash, now + OTP_TTL_MS, now);

  const smtpCfg = getSmtpConfigFromEnv();
  if (smtpCfg) {
    const smtpRes = await sendMailViaSmtp({
      to: normalized,
      subject: 'Přihlašovací kód do COPILOTGEN NEXUS X',
      text: `Váš jednorázový přihlašovací kód je: ${code}\nKód platí 15 minut a lze jej použít pouze jednou.`,
      config: smtpCfg,
    });
    if (smtpRes.sent) {
      return {
        ok: true,
        deliveryMode: 'email',
        expiresInMinutes: 15,
        message:
          'Pokud je adresa platná, odeslali jsme na ni jednorázový kód přes SMTP s platností 15 minut.',
      };
    }
  }

  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey && resendKey.trim().length > 0) {
    try {
      const fromAddr =
        process.env.OTP_FROM_EMAIL || 'COPILOTGEN NEXUS X <noreply@resend.dev>';
      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [normalized],
          subject: 'Přihlašovací kód do COPILOTGEN NEXUS X',
          text: `Váš jednorázový přihlašovací kód je: ${code}\nKód platí 15 minut a lze jej použít pouze jednou.`,
        }),
      });
      if (mailRes.ok) {
        return {
          ok: true,
          deliveryMode: 'email',
          expiresInMinutes: 15,
          message:
            'Pokud je adresa platná, odeslali jsme na ni jednorázový kód s platností 15 minut.',
        };
      }
    } catch {
      // Fall through cleanly if outbound mail fails without exposing secrets
    }
  }

  return {
    ok: true,
    deliveryMode: 'preview',
    previewCode: code,
    expiresInMinutes: 15,
    message:
      'Jednorázový kód byl vytvořen na serveru (platnost 15 minut). E-mailový odesílač není v tomto prostředí připojen, proto je kód zobrazen níže.',
  };
}

export function verifyOtpAndCreateSession(
  email: string,
  code: string
):
  | { ok: true; user: AuthUserRow; rawToken: string }
  | { ok: false; error: string } {
  const normalized = normalizeEmail(email);
  const cleanCode = code.trim();
  const now = Date.now();

  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, error: 'Zadejte platný šestimístný kód.' };
  }

  const tokenRow = db
    .prepare(
      'SELECT id, code_hash, expires_at, attempts, used FROM otp_tokens WHERE email = ? AND used = 0 ORDER BY created_at DESC LIMIT 1'
    )
    .get(normalized) as
    | {
        id: string;
        code_hash: string;
        expires_at: number;
        attempts: number;
        used: number;
      }
    | undefined;

  if (!tokenRow) {
    return { ok: false, error: 'Přihlášení vypršelo nebo je kód neplatný. Pošlete nový kód.' };
  }

  if (tokenRow.expires_at < now) {
    db.prepare('UPDATE otp_tokens SET used = 1 WHERE id = ?').run(tokenRow.id);
    return { ok: false, error: 'Přihlášení vypršelo. Pošlete nový kód.' };
  }

  if (tokenRow.attempts >= MAX_OTP_ATTEMPTS) {
    db.prepare('UPDATE otp_tokens SET used = 1 WHERE id = ?').run(tokenRow.id);
    return { ok: false, error: 'Překročen limit pokusů. Pošlete nový kód.' };
  }

  const expectedBuf = Buffer.from(tokenRow.code_hash, 'hex');
  const actualBuf = Buffer.from(hashValue(`${normalized}:${cleanCode}`), 'hex');
  const match =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);

  if (!match) {
    const nextAttempts = tokenRow.attempts + 1;
    db.prepare('UPDATE otp_tokens SET attempts = ? WHERE id = ?').run(
      nextAttempts,
      tokenRow.id
    );
    if (nextAttempts >= MAX_OTP_ATTEMPTS) {
      db.prepare('UPDATE otp_tokens SET used = 1 WHERE id = ?').run(tokenRow.id);
      return { ok: false, error: 'Překročen limit pokusů. Pošlete nový kód.' };
    }
    return { ok: false, error: 'Neplatný kód nebo vypršelá platnost.' };
  }

  // Mark OTP as used (one-time)
  db.prepare('UPDATE otp_tokens SET used = 1 WHERE id = ?').run(tokenRow.id);

  // Find or create user
  const today = getTodayDateString();
  let user = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(normalized) as AuthUserRow | undefined;

  if (!user) {
    const userId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(
      'INSERT INTO users (id, email, created_at, plan, daily_quota, used_today, quota_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(userId, normalized, createdAt, 'Executive', 60, 0, today);
    user = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(userId) as unknown as AuthUserRow;
  } else if (user.quota_date !== today) {
    db.prepare('UPDATE users SET used_today = 0, quota_date = ? WHERE id = ?').run(
      today,
      user.id
    );
    user.used_today = 0;
    user.quota_date = today;
  }

  // Create session
  const rawToken = crypto.randomBytes(32).toString('hex');
  const sessionId = crypto.randomUUID();
  db.prepare(
    'INSERT INTO sessions (id, token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(sessionId, hashValue(rawToken), user.id, now + SESSION_TTL_MS, now);

  return { ok: true, user, rawToken };
}

export function parseCookieHeader(
  cookieHeader: string | undefined,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractSessionToken(req: Request): {
  token: string | null;
  viaCookie: boolean;
} {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

export function setSessionCookie(res: Response, rawToken: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(
      rawToken
    )}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function resolveSessionUser(req: Request): {
  user: AuthUserRow;
  sessionId: string;
  viaCookie: boolean;
} | null {
  const { token, viaCookie } = extractSessionToken(req);
  if (!token) return null;

  const tokenHash = hashValue(token);
  const now = Date.now();
  const sess = db
    .prepare(
      'SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?'
    )
    .get(tokenHash) as
    | { id: string; user_id: string; expires_at: number }
    | undefined;

  if (!sess) return null;
  if (sess.expires_at < now) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sess.id);
    return null;
  }

  const user = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(sess.user_id) as AuthUserRow | undefined;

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

  return { user, sessionId: sess.id, viaCookie };
}

export function revokeSessionById(sessionId: string): void {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

export function deleteUserAccountById(userId: string): boolean {
  const user = db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as
    | { email: string }
    | undefined;
  if (!user) return false;
  db.prepare('DELETE FROM otp_tokens WHERE email = ?').run(user.email);
  const info = db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  return info.changes > 0;
}

function isSameOriginMutationAllowed(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (xrw === 'nexus-client') return true;
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser or same-origin fetch without Origin header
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

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const resolved = resolveSessionUser(req);
  if (!resolved) {
    res.status(401).json({
      error: 'Přihlášení vypršelo nebo není aktivní. Přihlaste se znovu.',
    });
    return;
  }

  if (
    resolved.viaCookie &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    !isSameOriginMutationAllowed(req)
  ) {
    res.status(403).json({ error: 'Neplatný původ požadavku.' });
    return;
  }

  req.authUser = resolved.user;
  req.sessionId = resolved.sessionId;
  next();
}

export function consumeUserQuota(userId: string): {
  allowed: boolean;
  usedToday: number;
  dailyQuota: number;
} {
  const today = getTodayDateString();
  db.prepare(
    'UPDATE users SET used_today = 0, quota_date = ? WHERE id = ? AND quota_date != ?'
  ).run(today, userId, today);

  const user = db
    .prepare('SELECT used_today, daily_quota FROM users WHERE id = ?')
    .get(userId) as { used_today: number; daily_quota: number } | undefined;

  if (!user) return { allowed: false, usedToday: 0, dailyQuota: 0 };
  if (user.used_today >= user.daily_quota) {
    return {
      allowed: false,
      usedToday: user.used_today,
      dailyQuota: user.daily_quota,
    };
  }

  const nextUsed = user.used_today + 1;
  db.prepare('UPDATE users SET used_today = ? WHERE id = ?').run(nextUsed, userId);
  return {
    allowed: true,
    usedToday: nextUsed,
    dailyQuota: user.daily_quota,
  };
}
