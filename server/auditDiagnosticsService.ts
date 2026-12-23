import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.ts';
import { getDuplexStats } from './duplexHub.ts';
import { issueJwtTokenPair, verifyHs256Jwt } from './jwtAuth.ts';
import { probeSmtpConnection } from './smtp.ts';

export type AuditOutcome = 'ok' | 'blocked' | 'error';

export interface AuditLogDto {
  id: string;
  userId: string | null;
  workspaceId: string | null;
  actorEmail: string;
  category: string;
  action: string;
  target: string;
  outcome: AuditOutcome;
  detail: string;
  createdAt: string;
}

export interface DiagnosticSubsystemCheck {
  id: 'sqlite' | 'smtp' | 'jwt' | 'websocket';
  label: string;
  status: 'healthy' | 'degraded' | 'unconfigured';
  latencyMs: number;
  summary: string;
  details: Record<string, string | number | boolean>;
}

export interface LiveDiagnosticsReport {
  checkedAt: string;
  overallStatus: 'healthy' | 'degraded';
  subsystems: DiagnosticSubsystemCheck[];
}

export function recordAuditLog(params: {
  userId?: string | null;
  workspaceId?: string | null;
  actorEmail?: string;
  category: string;
  action: string;
  target?: string;
  outcome: AuditOutcome;
  detail?: string;
}): AuditLogDto {
  const id = `aud_${crypto.randomUUID().slice(0, 12)}`;
  const createdAt = new Date().toISOString();
  const safeEmail = (params.actorEmail || '').trim().slice(0, 120);
  const safeCategory = params.category.trim().slice(0, 40) || 'system';
  const safeAction = params.action.trim().slice(0, 80) || 'event';
  const safeTarget = (params.target || '').trim().slice(0, 160);
  const safeDetail = (params.detail || '').trim().slice(0, 400);

  try {
    db.prepare(
      `INSERT INTO audit_logs (id, user_id, workspace_id, actor_email, category, action, target, outcome, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.userId ?? null,
      params.workspaceId ?? null,
      safeEmail,
      safeCategory,
      safeAction,
      safeTarget,
      params.outcome,
      safeDetail,
      createdAt
    );
  } catch {
    // Never break request flow on audit append
  }

  return {
    id,
    userId: params.userId ?? null,
    workspaceId: params.workspaceId ?? null,
    actorEmail: safeEmail,
    category: safeCategory,
    action: safeAction,
    target: safeTarget,
    outcome: params.outcome,
    detail: safeDetail,
    createdAt,
  };
}

export function listAuditLogs(params: {
  userId: string;
  category?: string;
  search?: string;
  limit?: number;
}): AuditLogDto[] {
  const limit = Math.max(1, Math.min(200, Math.floor(params.limit || 80)));
  const category = params.category?.trim();
  const search = params.search?.trim().toLowerCase() || '';

  const rows = category && category !== 'all'
    ? (db
        .prepare(
          `SELECT id, user_id, workspace_id, actor_email, category, action, target, outcome, detail, created_at
           FROM audit_logs
           WHERE (user_id = ? OR user_id IS NULL) AND category = ?
           ORDER BY created_at DESC
           LIMIT ?`
        )
        .all(params.userId, category, limit) as Array<{
        id: string;
        user_id: string | null;
        workspace_id: string | null;
        actor_email: string;
        category: string;
        action: string;
        target: string;
        outcome: AuditOutcome;
        detail: string;
        created_at: string;
      }>)
    : (db
        .prepare(
          `SELECT id, user_id, workspace_id, actor_email, category, action, target, outcome, detail, created_at
           FROM audit_logs
           WHERE (user_id = ? OR user_id IS NULL)
           ORDER BY created_at DESC
           LIMIT ?`
        )
        .all(params.userId, limit) as Array<{
        id: string;
        user_id: string | null;
        workspace_id: string | null;
        actor_email: string;
        category: string;
        action: string;
        target: string;
        outcome: AuditOutcome;
        detail: string;
        created_at: string;
      }>);

  const mapped = rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    workspaceId: r.workspace_id,
    actorEmail: r.actor_email,
    category: r.category,
    action: r.action,
    target: r.target,
    outcome: r.outcome,
    detail: r.detail,
    createdAt: r.created_at,
  }));

  if (!search) return mapped;
  return mapped.filter((item) =>
    `${item.category} ${item.action} ${item.target} ${item.actorEmail} ${item.detail}`
      .toLowerCase()
      .includes(search)
  );
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportAuditLogsCsv(logs: AuditLogDto[]): string {
  const header = ['id', 'createdAt', 'category', 'action', 'outcome', 'actorEmail', 'target', 'detail'].join(',');
  const lines = logs.map((l) =>
    [
      escapeCsvCell(l.id),
      escapeCsvCell(l.createdAt),
      escapeCsvCell(l.category),
      escapeCsvCell(l.action),
      escapeCsvCell(l.outcome),
      escapeCsvCell(l.actorEmail),
      escapeCsvCell(l.target),
      escapeCsvCell(l.detail),
    ].join(',')
  );
  return [header, ...lines].join('\n');
}

export async function runLiveDiagnostics(userId: string): Promise<LiveDiagnosticsReport> {
  const checkedAt = new Date().toISOString();

  // 1) SQLite WAL & Integrity Probe
  const sqlStart = Date.now();
  let sqliteCheck: DiagnosticSubsystemCheck;
  try {
    const jmRow = db.prepare('PRAGMA journal_mode;').get() as { journal_mode?: string };
    const fkRow = db.prepare('PRAGMA foreign_keys;').get() as { foreign_keys?: number };
    const usersCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
    const auditCount = (db.prepare('SELECT COUNT(*) as cnt FROM audit_logs').get() as { cnt: number }).cnt;
    const configuredDbPath = process.env.DATABASE_PATH?.trim();
    const dbPath = configuredDbPath
      ? path.resolve(configuredDbPath)
      : path.resolve(process.cwd(), 'data', 'nexus.db');
    let sizeKb = 0;
    try {
      sizeKb = Math.round(fs.statSync(dbPath).size / 1024);
    } catch {
      sizeKb = 0;
    }
    const latency = Math.max(1, Date.now() - sqlStart);
    sqliteCheck = {
      id: 'sqlite',
      label: 'SQLite WAL Databáze',
      status: jmRow.journal_mode?.toLowerCase() === 'wal' && fkRow.foreign_keys === 1 ? 'healthy' : 'degraded',
      latencyMs: latency,
      summary: `Režim ${String(jmRow.journal_mode || 'unknown').toUpperCase()}, cizí klíče ${fkRow.foreign_keys === 1 ? 'ON' : 'OFF'}, velikost ${sizeKb} KB.`,
      details: {
        journalMode: String(jmRow.journal_mode || 'unknown'),
        foreignKeys: fkRow.foreign_keys === 1,
        sizeKb,
        usersCount,
        auditEventsCount: auditCount,
      },
    };
  } catch (err) {
    sqliteCheck = {
      id: 'sqlite',
      label: 'SQLite WAL Databáze',
      status: 'degraded',
      latencyMs: Math.max(1, Date.now() - sqlStart),
      summary: err instanceof Error ? err.message : 'SQLite test selhal.',
      details: {},
    };
  }

  // 2) SMTP Adapter Probe
  const smtpProbe = await probeSmtpConnection();
  const smtpCheck: DiagnosticSubsystemCheck = {
    id: 'smtp',
    label: 'SMTP OTP Adaptér',
    status: !smtpProbe.configured ? 'unconfigured' : smtpProbe.reachable ? 'healthy' : 'degraded',
    latencyMs: smtpProbe.latencyMs,
    summary: !smtpProbe.configured
      ? 'SMTP_HOST není nastaven: OTP poběží v lokálním režimu bez odeslání e-mailu.'
      : smtpProbe.reachable
        ? `Připojeno k ${smtpProbe.host}:${smtpProbe.port} (${smtpProbe.supportsStartTls ? 'STARTTLS OK' : smtpProbe.secure ? 'TLS 465 OK' : 'Plain TCP'}).`
        : smtpProbe.error || 'SMTP server neodpověděl.',
    details: {
      configured: smtpProbe.configured,
      host: smtpProbe.host || '-',
      port: smtpProbe.port,
      supportsStartTls: smtpProbe.supportsStartTls,
      banner: smtpProbe.banner || '-',
    },
  };

  // 3) JWT HS256 & Scoped Token Self-Check
  const jwtStart = Date.now();
  let jwtCheck: DiagnosticSubsystemCheck;
  try {
    const activeSessions = (
      db
        .prepare('SELECT COUNT(*) as cnt FROM sessions WHERE user_id = ? AND expires_at > ?')
        .get(userId, Date.now()) as { cnt: number }
    ).cnt;
    const activeScopedTokens = (
      db
        .prepare('SELECT COUNT(*) as cnt FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?')
        .get(userId, Date.now()) as { cnt: number }
    ).cnt;
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
      | {
          id: string;
          email: string;
          created_at: string;
          plan: string;
          daily_quota: number;
          used_today: number;
          quota_date: string;
        }
      | undefined;

    let selfCheckPassed = false;
    if (userRow) {
      const pair = issueJwtTokenPair(userRow, ['read']);
      const verified = verifyHs256Jwt(pair.accessToken, 'access');
      selfCheckPassed = Boolean(verified && verified.sub === userRow.id);
      // Clean up diagnostic refresh token immediately so DB stays clean
      db.prepare('DELETE FROM jwt_refresh_tokens WHERE family_id = ?').run(pair.familyId);
    }

    jwtCheck = {
      id: 'jwt',
      label: 'JWT HS256 & Tokeny',
      status: selfCheckPassed ? 'healthy' : 'degraded',
      latencyMs: Math.max(1, Date.now() - jwtStart),
      summary: selfCheckPassed
        ? `Podpis a verifikace HS256 ověřena. Aktivní relace: ${activeSessions}, API tokeny: ${activeScopedTokens}.`
        : 'Nepodařilo se ověřit HS256 podpis JWT.',
      details: {
        algorithm: 'HS256',
        persistentSecretConfigured: Boolean(process.env.JWT_SECRET?.trim()),
        activeSessions,
        activeScopedTokens,
        selfCheckPassed,
      },
    };
  } catch (err) {
    jwtCheck = {
      id: 'jwt',
      label: 'JWT HS256 & Tokeny',
      status: 'degraded',
      latencyMs: Math.max(1, Date.now() - jwtStart),
      summary: err instanceof Error ? err.message : 'JWT diagnostika selhala.',
      details: {},
    };
  }

  // 4) WebSocket Duplex Hub Check
  const wsStart = Date.now();
  const duplexStats = getDuplexStats();
  const duplexEventsCount = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM duplex_events WHERE user_id = ?')
      .get(userId) as { cnt: number }
  ).cnt;
  const wsCheck: DiagnosticSubsystemCheck = {
    id: 'websocket',
    label: 'WebSocket Duplex Hub',
    status: 'healthy',
    latencyMs: Math.max(1, Date.now() - wsStart),
    summary: `Endpoint /ws/v10/duplex připraven. Živá spojení: ${duplexStats.activeConnections}, místnosti: ${duplexStats.rooms}.`,
    details: {
      endpoint: '/ws/v10/duplex',
      activeConnections: duplexStats.activeConnections,
      activeRooms: duplexStats.rooms,
      recordedEventsCount: duplexEventsCount,
    },
  };

  const subsystems = [sqliteCheck, smtpCheck, jwtCheck, wsCheck];
  const overallStatus = subsystems.some((s) => s.status === 'degraded') ? 'degraded' : 'healthy';

  return {
    checkedAt,
    overallStatus,
    subsystems,
  };
}
