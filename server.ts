import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  checkRateLimit,
  clearSessionCookie,
  consumeUserQuota,
  createAndDispatchOtp,
  deleteUserAccountById,
  isValidEmail,
  maskEmailForLog,
  requireAuth,
  resolveSessionUser,
  revokeSessionById,
  setSessionCookie,
  verifyOtpAndCreateSession,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { closeDatabase, db } from './server/db.ts';
import { getSmtpConfigFromEnv } from './server/smtp.ts';
import {
  getUserRlPolicySnapshot,
  getUserRlRecommendation,
  recordUserRlFeedback,
  resetUserRlPolicy,
} from './server/rlThinkingService.ts';
import {
  exportUserWorkspaceBackup,
  importUserWorkspaceBackup,
} from './server/workspaceService.ts';
import {
  buildGeminiContentsFromHistory,
  buildSystemInstruction,
  getGeminiClient,
  MODEL_ROUTER_CONFIG,
  runSearchGroundedResearch,
  sanitizeModelError,
  SYSTEM_PROMPT_PRESETS,
} from './server/ai.ts';
import {
  estimateCostUsd,
  estimateTokens,
  evaluatePromptGuardrails,
} from './src/domain/guardrails.ts';
import type {
  AgentAutonomyLevel,
  AgentModelTier,
  AgentTaskPriority,
} from './src/domain/agentCore.ts';
import type { ModelMode } from './src/domain/types.ts';
import type { TelemetryModeFilter, TelemetryTimeRange } from './src/domain/telemetry.ts';
import {
  agentQueue,
  approveAndExecuteAgentTask,
  createWorkspaceDocument,
  deleteWorkspaceDocument,
  enqueueAndPlanAgentTask,
  getAgentTaskForUser,
  getUserTelemetrySnapshot,
  listAgentTasksForUser,
  listWorkspaceDocuments,
  runCodeSandboxVerification,
  runGroundedDocsQuery,
} from './server/agentService.ts';
import {
  executeInstalledAgent,
  getAgentDownloadPackage,
  listAgentExecutionsForUser,
  listRegistryAgentsForUser,
  pullAgentFromRegistry,
  removeInstalledAgent,
  updateInstalledAgentSettings,
  verifyAgentExecutionCodeInSandbox,
} from './server/agentRegistryService.ts';
import {
  buildFastApiV10Files,
  buildOpenApiV10Spec,
  MCP_TOOLS_CATALOG,
} from './src/domain/apiV10.ts';
import {
  createScopedApiToken,
  issueJwtTokenPair,
  JWT_AUDIENCE,
  JWT_ISSUER,
  listScopedApiTokens,
  requireV10Auth,
  revokeJwtRefreshTokenFamily,
  revokeScopedApiToken,
  rotateJwtRefreshToken,
  type V10AuthenticatedRequest,
} from './server/jwtAuth.ts';
import { getAiAdapter, listAiProviders } from './server/localAiAdapter.ts';
import { executeOsintTool, handleMcpJsonRpc } from './server/mcpOsintService.ts';
import { getFastApiV10ZipBuffer } from './server/fastapiExport.ts';
import {
  attachDuplexWebSocketServer,
  closeDuplexWebSocketServer,
  getDuplexStats,
  listDuplexHistory,
} from './server/duplexHub.ts';
import {
  addOrUpdateWorkspaceMember,
  createApprovalRequest,
  createWorkspaceForUser,
  ensureDefaultWorkspaceForUser,
  getActiveWorkspaceForUser,
  listApprovalInbox,
  listUserWorkspaces,
  listWorkspaceMembers,
  normalizeWorkspaceRole,
  removeWorkspaceMember,
  resolveApprovalRequest,
  switchActiveWorkspace,
  type ApprovalRiskTier,
} from './server/rbacService.ts';
import {
  benchmarkLocalModel,
  CURATED_OPEN_WEIGHT_CATALOG,
  deleteLocalModel,
  FRONTIER_SYSTEM_PROMPTS,
  getUserAiPreferences,
  inspectLocalModel,
  probeOllamaServer,
  pullLocalModelStream,
  saveUserAiPreferences,
  validateModelTag,
} from './server/ollamaService.ts';
import {
  exportAuditLogsCsv,
  listAuditLogs,
  recordAuditLog,
  runLiveDiagnostics,
} from './server/auditDiagnosticsService.ts';

const PORT = 3000;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/pdf',
]);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers for production hardening
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' ws: wss:; base-uri 'self'; form-action 'self'"
      );
    }
    next();
  });

  // Global sliding-window rate limit for /api/* (protects availability)
  app.use('/api', (req, res, next) => {
    if (req.path === '/health' || req.path === '/ready') {
      next();
      return;
    }
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`api-global:${clientIp}`, 240, 60 * 1000)) {
      res.status(429).json({
        error: 'Příliš mnoho požadavků z této adresy. Zkuste to znovu za chvíli.',
      });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '16mb' }));

  // Health & Readiness endpoints
  app.get('/api/health', (_req, res) => {
    try {
      const probe = db.prepare('SELECT 1 as ok').get() as { ok?: number } | undefined;
      res.json({
        ok: probe?.ok === 1,
        db: 'ready',
        uptimeSec: Math.round(process.uptime()),
        aiConfigured: true,
        localEngine: true,
        selfHostedConfigured: Boolean(process.env.LOCAL_AI_BASE_URL?.trim()),
        smtpConfigured: Boolean(getSmtpConfigFromEnv()),
      });
    } catch {
      res.status(503).json({
        ok: false,
        db: 'unavailable',
        aiConfigured: false,
      });
    }
  });

  app.get('/api/ready', (_req, res) => {
    try {
      const probe = db.prepare('SELECT 1 as ok').get() as { ok?: number } | undefined;
      res.json({
        ready: probe?.ok === 1,
        db: 'wal',
        duplex: getDuplexStats(),
        defaultAiProvider: process.env.LOCAL_AI_BASE_URL?.trim()
          ? 'self-hosted-http'
          : 'local-engine',
        cloudKeyRequired: false,
        smtpReady: Boolean(getSmtpConfigFromEnv()),
        uptimeSec: Math.round(process.uptime()),
      });
    } catch {
      res.status(503).json({ ready: false, db: 'unavailable' });
    }
  });

  // ============================================================
  // AUTH ROUTES (OTP passwordless, rate-limited, no secret logs)
  // ============================================================
  app.post('/api/auth/request-otp', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';

    if (!isValidEmail(rawEmail)) {
      res.status(400).json({ error: 'Zadejte platnou e-mailovou adresu.' });
      return;
    }

    const ipAllowed = checkRateLimit(`otp-ip:${clientIp}`, 10, 15 * 60 * 1000);
    const emailAllowed = checkRateLimit(
      `otp-email:${rawEmail.toLowerCase()}`,
      5,
      15 * 60 * 1000
    );
    if (!ipAllowed || !emailAllowed) {
      res.status(429).json({
        error: 'Příliš mnoho požadavků o kód. Zkuste to znovu za několik minut.',
      });
      return;
    }

    try {
      const result = await createAndDispatchOtp(rawEmail);
      res.json(result);
    } catch {
      res.status(500).json({
        error: 'Nepodařilo se připravit přihlašovací kód. Zkuste to znovu.',
      });
    }
  });

  app.post('/api/auth/verify-otp', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`verify-ip:${clientIp}`, 20, 15 * 60 * 1000)) {
      res.status(429).json({
        error: 'Příliš mnoho pokusů o ověření. Počkejte několik minut.',
      });
      return;
    }

    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!isValidEmail(rawEmail)) {
      res.status(400).json({ error: 'Zadejte platnou e-mailovou adresu.' });
      return;
    }

    const verified = verifyOtpAndCreateSession(rawEmail, rawCode);
    if (!verified.ok) {
      res.status(401).json({ error: verified.error });
      return;
    }

    setSessionCookie(res, verified.rawToken);
    ensureDefaultWorkspaceForUser(verified.user.id, verified.user.email);
    recordAuditLog({
      userId: verified.user.id,
      actorEmail: verified.user.email,
      category: 'auth',
      action: 'otp_login',
      target: 'session',
      outcome: 'ok',
      detail: 'Přihlášení jednorázovým OTP kódem.',
    });
    console.info(`[auth] Session created for ${maskEmailForLog(verified.user.email)}`);

    res.json({
      authenticated: true,
      sessionToken: verified.rawToken,
      user: {
        id: verified.user.id,
        email: verified.user.email,
        plan: verified.user.plan,
        dailyQuota: verified.user.daily_quota,
        usedToday: verified.user.used_today,
        createdAt: verified.user.created_at,
      },
    });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const resolved = resolveSessionUser(req);
    if (!resolved) {
      res.json({
        authenticated: false,
        aiConfigured: true,
        localEngine: true,
        smtpConfigured: Boolean(getSmtpConfigFromEnv()),
      });
      return;
    }

    res.json({
      authenticated: true,
      aiConfigured: true,
      localEngine: true,
      smtpConfigured: Boolean(getSmtpConfigFromEnv()),
      user: {
        id: resolved.user.id,
        email: resolved.user.email,
        plan: resolved.user.plan,
        dailyQuota: resolved.user.daily_quota,
        usedToday: resolved.user.used_today,
        createdAt: resolved.user.created_at,
      },
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const resolved = resolveSessionUser(req);
    if (resolved) {
      revokeSessionById(resolved.sessionId);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ============================================================
  // THREADS & MESSAGES (Strict user ownership)
  // ============================================================
  app.get('/api/threads', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const rows = db
      .prepare(
        'SELECT id, user_id, title, created_at, updated_at, last_message_preview FROM threads WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100'
      )
      .all(userId) as {
      id: string;
      user_id: string;
      title: string;
      created_at: string;
      updated_at: string;
      last_message_preview: string;
    }[];

    res.json({
      threads: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        title: r.title,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        lastMessagePreview: r.last_message_preview,
      })),
    });
  });

  app.post('/api/threads', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const rawTitle =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 120)
        : 'Nová konverzace';
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.prepare(
      'INSERT INTO threads (id, user_id, title, created_at, updated_at, last_message_preview) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, userId, rawTitle, now, now, '');

    res.status(201).json({
      thread: {
        id,
        userId,
        title: rawTitle,
        createdAt: now,
        updatedAt: now,
        lastMessagePreview: '',
      },
    });
  });

  app.patch('/api/threads/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const threadId = req.params.id;
    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    if (!title) {
      res.status(400).json({ error: 'Název vlákna nesmí být prázdný.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM threads WHERE id = ? AND user_id = ?')
      .get(threadId, userId);
    if (!existing) {
      res.status(404).json({ error: 'Vlákno nebylo nalezeno.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE threads SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      title,
      now,
      threadId,
      userId
    );
    res.json({ ok: true, title, updatedAt: now });
  });

  app.delete('/api/threads/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const threadId = req.params.id;
    const info = db
      .prepare('DELETE FROM threads WHERE id = ? AND user_id = ?')
      .run(threadId, userId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Vlákno nebylo nalezeno.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/threads/:id/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const threadId = req.params.id;
    const owned = db
      .prepare('SELECT id FROM threads WHERE id = ? AND user_id = ?')
      .get(threadId, userId);
    if (!owned) {
      res.status(404).json({ error: 'Vlákno nebylo nalezeno.' });
      return;
    }

    const rows = db
      .prepare(
        'SELECT id, thread_id, user_id, role, content, model, tokens, attachments_json, created_at FROM messages WHERE thread_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 200'
      )
      .all(threadId, userId) as {
      id: string;
      thread_id: string;
      user_id: string;
      role: 'user' | 'assistant';
      content: string;
      model: string | null;
      tokens: number | null;
      attachments_json: string;
      created_at: string;
    }[];

    const lastRun = db
      .prepare(
        'SELECT id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at FROM runs WHERE thread_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(threadId, userId) as
      | {
          id: string;
          thread_id: string;
          model: string;
          preset: ModelMode;
          latency_ms: number;
          input_tokens: number;
          output_tokens: number;
          status: 'completed' | 'aborted' | 'blocked' | 'error';
          safety_flags_json: string;
          sources_json: string;
          created_at: string;
        }
      | undefined;

    res.json({
      messages: rows.map((m) => ({
        id: m.id,
        threadId: m.thread_id,
        userId: m.user_id,
        role: m.role,
        content: m.content,
        model: m.model ?? undefined,
        tokens: m.tokens ?? 0,
        attachments: JSON.parse(m.attachments_json || '[]'),
        createdAt: m.created_at,
      })),
      lastTrace: lastRun
        ? {
            id: lastRun.id,
            threadId: lastRun.thread_id,
            model: lastRun.model,
            preset: lastRun.preset,
            latencyMs: lastRun.latency_ms,
            inputTokens: lastRun.input_tokens,
            outputTokens: lastRun.output_tokens,
            estimatedCostUsd: estimateCostUsd(
              lastRun.input_tokens,
              lastRun.output_tokens,
              lastRun.preset
            ),
            status: lastRun.status,
            safetyFlags: JSON.parse(lastRun.safety_flags_json || '[]'),
            sources: JSON.parse(lastRun.sources_json || '[]'),
            steps: [
              { label: 'Validace vstupu a guardrails', durationMs: 4, status: 'done' },
              { label: `Generování (${lastRun.model})`, durationMs: lastRun.latency_ms, status: lastRun.status === 'blocked' ? 'blocked' : 'done' },
              { label: 'Uložení historie vlákna', durationMs: 3, status: 'done' },
            ],
            createdAt: lastRun.created_at,
          }
        : null,
    });
  });

  // ============================================================
  // CHAT STREAMING ENDPOINT (POST /api/chat -> SSE)
  // ============================================================
  app.post('/api/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const threadId = typeof req.body?.threadId === 'string' ? req.body.threadId.trim() : '';
    const preset: ModelMode =
      req.body?.preset && ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(req.body.preset)
        ? req.body.preset
        : 'FAST';
    const systemPromptKey =
      typeof req.body?.systemPrompt === 'string' && SYSTEM_PROMPT_PRESETS[req.body.systemPrompt]
        ? req.body.systemPrompt
        : 'executive';
    const inputMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const attachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];

    if (!threadId) {
      res.status(400).json({ error: 'Chybí identifikátor vlákna.' });
      return;
    }

    const threadOwned = db
      .prepare('SELECT id, title FROM threads WHERE id = ? AND user_id = ?')
      .get(threadId, userId) as { id: string; title: string } | undefined;
    if (!threadOwned) {
      res.status(404).json({ error: 'Vlákno nebylo nalezeno.' });
      return;
    }

    const lastUserMsg = [...inputMessages]
      .reverse()
      .find((m) => m && m.role === 'user' && typeof m.content === 'string');

    if (!lastUserMsg || !lastUserMsg.content.trim()) {
      res.status(400).json({ error: 'Zpráva nesmí být prázdná.' });
      return;
    }

    const userText = String(lastUserMsg.content).slice(0, 32000);

    // Validate attachments on server
    const validatedAttachments: {
      id: string;
      name: string;
      mimeType: string;
      size: number;
      status: 'uploaded';
      textPreview?: string;
      dataBase64?: string;
    }[] = [];

    for (const att of attachments.slice(0, 4)) {
      if (!att || typeof att !== 'object') continue;
      const name = String(att.name || 'soubor').slice(0, 120);
      const mimeType = String(att.mimeType || 'application/octet-stream');
      const size = Number(att.size || 0);
      if (size > MAX_ATTACHMENT_BYTES) {
        res.status(400).json({ error: 'Tento soubor je příliš velký. Maximum je 10 MB.' });
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({ error: `Nepodporovaný typ souboru (${mimeType}).` });
        return;
      }
      validatedAttachments.push({
        id: String(att.id || crypto.randomUUID()),
        name,
        mimeType,
        size,
        status: 'uploaded',
        textPreview:
          typeof att.textPreview === 'string' ? att.textPreview.slice(0, 15000) : undefined,
        dataBase64:
          typeof att.dataBase64 === 'string' ? att.dataBase64 : undefined,
      });
    }

    // Check daily quota
    const quota = consumeUserQuota(userId);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Denní kvóta (${quota.dailyQuota} požadavků) byla vyčerpána.`,
      });
      return;
    }

    // Save user message immediately unless regenerating existing tail
    const skipSaveUser = Boolean(req.body?.regenerate);
    const nowIso = new Date().toISOString();
    if (!skipSaveUser) {
      const storedAttMeta = validatedAttachments.map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
        status: 'uploaded',
      }));
      db.prepare(
        'INSERT INTO messages (id, thread_id, user_id, role, content, model, tokens, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        crypto.randomUUID(),
        threadId,
        userId,
        'user',
        userText,
        null,
        estimateTokens(userText),
        JSON.stringify(storedAttMeta),
        nowIso
      );

      // Update thread title if default and preview
      const nextTitle =
        threadOwned.title === 'Nová konverzace'
          ? userText.replace(/\s+/g, ' ').slice(0, 48)
          : threadOwned.title;
      db.prepare(
        'UPDATE threads SET title = ?, updated_at = ?, last_message_preview = ? WHERE id = ? AND user_id = ?'
      ).run(nextTitle, nowIso, userText.slice(0, 100), threadId, userId);
    }

    // Setup SSE headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const startTime = Date.now();
    const modelCfg = MODEL_ROUTER_CONFIG[preset];

    // Guardrail check
    const guardrail = evaluatePromptGuardrails(userText);
    if (!guardrail.allowed) {
      const refusal = guardrail.refusalMessage!;
      const assistantMsgId = crypto.randomUUID();
      const outTokens = estimateTokens(refusal);
      const inTokens = estimateTokens(userText);
      const created = new Date().toISOString();

      db.prepare(
        'INSERT INTO messages (id, thread_id, user_id, role, content, model, tokens, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        assistantMsgId,
        threadId,
        userId,
        'assistant',
        refusal,
        'guardrail-policy',
        outTokens,
        '[]',
        created
      );

      db.prepare(
        'UPDATE threads SET updated_at = ?, last_message_preview = ? WHERE id = ? AND user_id = ?'
      ).run(created, refusal.slice(0, 100), threadId, userId);

      const trace = {
        id: crypto.randomUUID(),
        threadId,
        model: 'guardrail-policy',
        preset,
        latencyMs: Date.now() - startTime,
        inputTokens: inTokens,
        outputTokens: outTokens,
        estimatedCostUsd: 0,
        status: 'blocked' as const,
        safetyFlags: guardrail.flags,
        sources: [],
        steps: [
          { label: 'Guardrail kontrola vstupu', durationMs: Date.now() - startTime, status: 'blocked' as const },
        ],
        createdAt: created,
      };

      db.prepare(
        'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        trace.id,
        userId,
        threadId,
        trace.model,
        preset,
        trace.latencyMs,
        inTokens,
        outTokens,
        'blocked',
        JSON.stringify(guardrail.flags),
        '[]',
        created
      );

      sendEvent('delta', { text: refusal });
      sendEvent('trace', { trace });
      sendEvent('done', {
        messageId: assistantMsgId,
        usedToday: quota.usedToday,
        dailyQuota: quota.dailyQuota,
      });
      res.end();
      return;
    }

    const userAiPrefs = getUserAiPreferences(userId);
    const preferredLocalProvider =
      userAiPrefs.provider === 'self-hosted-http' || Boolean(process.env.LOCAL_AI_BASE_URL?.trim())
        ? 'self-hosted-http'
        : 'local-engine';
    const forceLocalBackend =
      process.env.AI_DEFAULT_BACKEND?.trim().toLowerCase() === 'local' ||
      userAiPrefs.provider === 'local-engine' ||
      userAiPrefs.provider === 'self-hosted-http' ||
      Boolean(process.env.LOCAL_AI_BASE_URL?.trim());
    const ai = forceLocalBackend ? null : getGeminiClient();

    let aborted = false;
    req.on('close', () => {
      aborted = true;
    });

    const sanitizedHistory = inputMessages
      .slice(-16)
      .filter(
        (m: unknown): m is { role: 'user' | 'assistant'; content: string } =>
          Boolean(m) &&
          typeof m === 'object' &&
          ((m as { role?: string }).role === 'user' ||
            (m as { role?: string }).role === 'assistant') &&
          typeof (m as { content?: unknown }).content === 'string'
      )
      .map((m: { role: 'user' | 'assistant'; content: string }) => ({
        role: m.role,
        content: m.content.slice(0, 32000),
      }));

    const rlRecommendation = getUserRlRecommendation({
      userId,
      prompt: userText,
      mode: preset,
    });

    let fullText = '';
    let activeModel = ai ? modelCfg.primaryModel : preferredLocalProvider;

    try {
      if (!ai) {
        const adapter = getAiAdapter(preferredLocalProvider, {
          baseUrl: userAiPrefs.baseUrl,
          model: userAiPrefs.model,
          parameters: userAiPrefs.parameters,
        });
        const gen = adapter.stream(userText, preset);
        let step = await gen.next();
        while (!step.done) {
          if (aborted) break;
          if (step.value) {
            fullText += step.value;
            sendEvent('delta', { text: step.value });
          }
          step = await gen.next();
        }
        if (step.done && step.value) {
          activeModel = step.value.model;
        }
      } else {
        const contents = buildGeminiContentsFromHistory(
          sanitizedHistory,
          validatedAttachments
        );
        let stream;
        try {
          stream = await ai.models.generateContentStream({
            model: modelCfg.primaryModel,
            contents,
            config: {
              systemInstruction: `${buildSystemInstruction(systemPromptKey)}\nStrategie RL-Thinking: ${rlRecommendation.action.label}.`,
              thinkingConfig: modelCfg.thinkingLevel
                ? { thinkingLevel: modelCfg.thinkingLevel }
                : undefined,
            },
          });
        } catch {
          // Automatic fallback to built-in local / self-hosted engine
          const adapter = getAiAdapter(preferredLocalProvider, {
            baseUrl: userAiPrefs.baseUrl,
            model: userAiPrefs.model,
            parameters: userAiPrefs.parameters,
          });
          const localRes = await adapter.complete(userText, preset);
          activeModel = localRes.model;
          fullText = localRes.content;
          sendEvent('delta', { text: localRes.content });
          stream = null;
        }

        if (stream) {
          for await (const chunk of stream) {
            if (aborted) break;
            const delta = chunk.text ?? '';
            if (delta) {
              fullText += delta;
              sendEvent('delta', { text: delta });
            }
          }
        }
      }

      const latencyMs = Date.now() - startTime;
      const inTokens = estimateTokens(
        sanitizedHistory
          .map((h: { role: 'user' | 'assistant'; content: string }) => h.content)
          .join('\n')
      );
      const outTokens = estimateTokens(fullText);
      const created = new Date().toISOString();
      const assistantMsgId = crypto.randomUUID();
      const finalContent =
        fullText.trim() ||
        (aborted
          ? '[Generování zastaveno uživatelem]'
          : 'Model nevrátil žádný text.');

      db.prepare(
        'INSERT INTO messages (id, thread_id, user_id, role, content, model, tokens, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        assistantMsgId,
        threadId,
        userId,
        'assistant',
        finalContent,
        activeModel,
        outTokens,
        '[]',
        created
      );

      db.prepare(
        'UPDATE threads SET updated_at = ?, last_message_preview = ? WHERE id = ? AND user_id = ?'
      ).run(created, finalContent.slice(0, 100), threadId, userId);

      const status = aborted ? 'aborted' : 'completed';
      const trace = {
        id: crypto.randomUUID(),
        threadId,
        model: activeModel,
        preset,
        latencyMs,
        inputTokens: inTokens,
        outputTokens: outTokens,
        estimatedCostUsd: estimateCostUsd(inTokens, outTokens, preset),
        status,
        safetyFlags: [],
        sources: [],
        steps: [
          { label: 'Guardrail kontrola vstupu', durationMs: 4, status: 'done' as const },
          { label: `Stream odpovědi (${activeModel})`, durationMs: latencyMs, status: 'done' as const },
          { label: 'Uložení historie vlákna', durationMs: 3, status: 'done' as const },
        ],
        createdAt: created,
      };

      db.prepare(
        'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        trace.id,
        userId,
        threadId,
        activeModel,
        preset,
        latencyMs,
        inTokens,
        outTokens,
        status,
        '[]',
        '[]',
        created
      );

      if (!aborted) {
        sendEvent('trace', { trace });
        sendEvent('done', {
          messageId: assistantMsgId,
          usedToday: quota.usedToday,
          dailyQuota: quota.dailyQuota,
        });
      }
      res.end();
    } catch (err) {
      const errorMessage = sanitizeModelError(err);
      const inTokens = estimateTokens(
        sanitizedHistory
          .map((h: { role: 'user' | 'assistant'; content: string }) => h.content)
          .join('\n')
      );
      db.prepare(
        'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        crypto.randomUUID(),
        userId,
        threadId,
        activeModel,
        preset,
        Math.max(1, Date.now() - startTime),
        inTokens,
        0,
        'error',
        '[]',
        '[]',
        new Date().toISOString()
      );
      sendEvent('error', { message: errorMessage });
      res.end();
    }
  });

  // ============================================================
  // RESEARCH ENDPOINT (POST /api/research)
  // ============================================================
  app.post('/api/research', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const pastedText =
      typeof req.body?.pastedText === 'string' ? req.body.pastedText.trim() : '';

    if (!query && !pastedText) {
      res.status(400).json({ error: 'Zadejte výzkumný dotaz nebo vložený text.' });
      return;
    }

    const guardrail = evaluatePromptGuardrails(`${query}\n${pastedText}`);
    if (!guardrail.allowed) {
      res.status(400).json({ error: guardrail.refusalMessage });
      return;
    }

    const quota = consumeUserQuota(userId);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Denní kvóta (${quota.dailyQuota} požadavků) byla vyčerpána.`,
      });
      return;
    }

    const startTime = Date.now();
    try {
      if (pastedText) {
        const ai = getGeminiClient();
        if (!ai) {
          const lines = String(pastedText)
            .split(/\r?\n/)
            .map((l: string) => l.trim())
            .filter((l: string) => l.length > 10)
            .slice(0, 6);
          const localSynthesis = [
            `Lokální extraktivní analýza pro dotaz „${query || 'Analýza textu'}“ (bez externího cloud klíče):`,
            '',
            '1. Klíčová fakta z vloženého textu:',
            ...(lines.length > 0 ? lines.map((l: string) => `- ${l.slice(0, 220)}`) : ['- Text obsahuje méně než jednu smysluplnou větu.']),
            '',
            '2. Doporučení: Pro sémantickou syntézu můžete nastavit LOCAL_AI_BASE_URL (Ollama/vLLM) nebo vložit podrobnější podklad.',
          ].join('\n');
          res.json({
            query: query || 'Analýza vloženého textu',
            synthesis: localSynthesis,
            facts: lines.slice(0, 6),
            interpretations: ['Syntéza byla provedena lokálně bez odeslání dat mimo server.'],
            sources: [],
            usedFallbackTextOnly: true,
            notice: 'Lokální režim analýzy bez externího cloud API klíče.',
            usedToday: quota.usedToday,
            dailyQuota: quota.dailyQuota,
          });
          return;
        }
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Analyzuj výhradně následující text uživatele k dotazu "${query || 'Analýza textu'}". Odděl fakta z textu od interpretací a nevymýšlej žádné externí URL.\n\nText:\n${pastedText.slice(0, 20000)}`,
          config: {
            systemInstruction: SYSTEM_PROMPT_PRESETS.editor,
          },
        });
        const synthesis = (response.text ?? '').trim();
        res.json({
          query: query || 'Analýza vloženého textu',
          synthesis,
          facts: [],
          interpretations: [],
          sources: [],
          usedFallbackTextOnly: true,
          notice: 'Režim práce s vloženým textem bez externího webového vyhledávání.',
          usedToday: quota.usedToday,
          dailyQuota: quota.dailyQuota,
        });
        return;
      }

      const result = await runSearchGroundedResearch(query.slice(0, 500));
      const nowIso = new Date().toISOString();
      db.prepare(
        'INSERT INTO research_sessions (id, user_id, query, sources_json, synthesis, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        crypto.randomUUID(),
        userId,
        query.slice(0, 500),
        JSON.stringify(result.sources),
        result.synthesis,
        nowIso
      );

      db.prepare(
        'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        crypto.randomUUID(),
        userId,
        null,
        'gemini-4-hydrogen+googleSearch',
        'DOCS',
        Date.now() - startTime,
        estimateTokens(query),
        estimateTokens(result.synthesis),
        'completed',
        '[]',
        JSON.stringify(result.sources),
        nowIso
      );

      res.json({
        query,
        ...result,
        usedToday: quota.usedToday,
        dailyQuota: quota.dailyQuota,
      });
    } catch (err) {
      const preferredLocal = process.env.LOCAL_AI_BASE_URL?.trim()
        ? 'self-hosted-http'
        : 'local-engine';
      const localRes = await getAiAdapter(preferredLocal).complete(
        `Rešerše (lokální přehled bez webového vyhledávání): ${query}`,
        'DOCS'
      );
      res.json({
        query,
        synthesis: localRes.content,
        facts: ['Lokální analýza neprovádí aktivní webový dotaz a nevymýšlí externí URL.'],
        interpretations: [
          'Pro ověřené externí odkazy vložte zdrojový text ručně do režimu analýzy vloženého textu.',
        ],
        sources: [],
        usedFallbackTextOnly: true,
        notice:
          err instanceof Error && err.message === 'AI_NOT_CONFIGURED'
            ? 'Běží lokální režim bez placeného web search klíče. Externí URL nejsou generována.'
            : `${sanitizeModelError(err)} Použit lokální přehled.`,
        usedToday: quota.usedToday,
        dailyQuota: quota.dailyQuota,
      });
    }
  });

  // ============================================================
  // SPECIALIZED AI MODULES (Script, Shots, Code Copilot, Pipeline)
  // ============================================================
  app.post('/api/module/generate', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const moduleKind = typeof req.body?.module === 'string' ? req.body.module : '';
    const promptInput = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';

    if (!['script', 'shots', 'code', 'pipeline'].includes(moduleKind) || !promptInput) {
      res.status(400).json({ error: 'Neplatný požadavek modulu.' });
      return;
    }

    const guardrail = evaluatePromptGuardrails(promptInput);
    if (!guardrail.allowed) {
      res.status(400).json({ error: guardrail.refusalMessage });
      return;
    }

    const quota = consumeUserQuota(userId);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Denní kvóta (${quota.dailyQuota} požadavků) byla vyčerpána.`,
      });
      return;
    }

    const preferredLocal = process.env.LOCAL_AI_BASE_URL?.trim()
      ? 'self-hosted-http'
      : 'local-engine';
    const ai =
      process.env.AI_DEFAULT_BACKEND?.trim().toLowerCase() === 'local' ||
      Boolean(process.env.LOCAL_AI_BASE_URL?.trim())
        ? null
        : getGeminiClient();
    if (!ai) {
      const mode: ModelMode = moduleKind === 'code' ? 'CODE' : 'DOCS';
      const localRes = await getAiAdapter(preferredLocal).complete(promptInput, mode);
      db.prepare(
        'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        crypto.randomUUID(),
        userId,
        null,
        localRes.model,
        mode,
        localRes.latencyMs,
        localRes.inputTokens,
        localRes.outputTokens,
        'completed',
        '[]',
        '[]',
        new Date().toISOString()
      );
      res.json({
        output: localRes.content,
        model: localRes.model,
        latencyMs: localRes.latencyMs,
        inputTokens: localRes.inputTokens,
        outputTokens: localRes.outputTokens,
        usedToday: quota.usedToday,
        dailyQuota: quota.dailyQuota,
      });
      return;
    }

    const startTime = Date.now();
    const systemKey = moduleKind === 'code' ? 'coder' : 'editor';

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptInput.slice(0, 24000),
        config: {
          systemInstruction: buildSystemInstruction(systemKey),
        },
      });
      const text = (response.text ?? '').trim();
      const latencyMs = Date.now() - startTime;
      const inTokens = estimateTokens(promptInput);
      const outTokens = estimateTokens(text);

      db.prepare(
        'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        crypto.randomUUID(),
        userId,
        null,
        'gemini-4-hydrogen',
        moduleKind === 'code' ? 'CODE' : 'DOCS',
        latencyMs,
        inTokens,
        outTokens,
        'completed',
        '[]',
        '[]',
        new Date().toISOString()
      );

      res.json({
        output: text,
        model: 'gemini-4-hydrogen',
        latencyMs,
        inputTokens: inTokens,
        outputTokens: outTokens,
        usedToday: quota.usedToday,
        dailyQuota: quota.dailyQuota,
      });
    } catch (err) {
      db.prepare(
        'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        crypto.randomUUID(),
        userId,
        null,
        'gemini-4-hydrogen',
        moduleKind === 'code' ? 'CODE' : 'DOCS',
        Math.max(1, Date.now() - startTime),
        estimateTokens(promptInput),
        0,
        'error',
        '[]',
        '[]',
        new Date().toISOString()
      );
      res.status(502).json({ error: sanitizeModelError(err) });
    }
  });

  // ============================================================
  // STUDIO PROJECTS PERSISTENCE (Shots, Scripts)
  // ============================================================
  app.get('/api/projects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const kind = typeof req.query.kind === 'string' ? req.query.kind : '';
    const rows = kind
      ? db
          .prepare(
            'SELECT id, kind, title, payload_json, created_at, updated_at FROM studio_projects WHERE user_id = ? AND kind = ? ORDER BY updated_at DESC LIMIT 30'
          )
          .all(userId, kind)
      : db
          .prepare(
            'SELECT id, kind, title, payload_json, created_at, updated_at FROM studio_projects WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30'
          )
          .all(userId);

    res.json({
      projects: (
        rows as {
          id: string;
          kind: string;
          title: string;
          payload_json: string;
          created_at: string;
          updated_at: string;
        }[]
      ).map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        payload: JSON.parse(r.payload_json),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    });
  });

  app.post('/api/projects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const kind = typeof req.body?.kind === 'string' ? req.body.kind.slice(0, 40) : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';
    const payload = req.body?.payload;
    if (!kind || !title || !payload) {
      res.status(400).json({ error: 'Chybí název nebo data projektu.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO studio_projects (id, user_id, kind, title, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(id, userId, kind, title, JSON.stringify(payload), now, now);

    res.status(201).json({ id, kind, title, createdAt: now, updatedAt: now });
  });

  // ============================================================
  // RUNS TRACE HISTORY
  // ============================================================
  app.get('/api/runs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const rows = db
      .prepare(
        'SELECT id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at FROM runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 20'
      )
      .all(userId) as {
      id: string;
      thread_id: string | null;
      model: string;
      preset: ModelMode;
      latency_ms: number;
      input_tokens: number;
      output_tokens: number;
      status: 'completed' | 'aborted' | 'blocked' | 'error';
      safety_flags_json: string;
      sources_json: string;
      created_at: string;
    }[];

    res.json({
      runs: rows.map((r) => ({
        id: r.id,
        threadId: r.thread_id ?? undefined,
        model: r.model,
        preset: r.preset,
        latencyMs: r.latency_ms,
        inputTokens: r.input_tokens,
        outputTokens: r.output_tokens,
        estimatedCostUsd: estimateCostUsd(r.input_tokens, r.output_tokens, r.preset),
        status: r.status,
        safetyFlags: JSON.parse(r.safety_flags_json || '[]'),
        sources: JSON.parse(r.sources_json || '[]'),
        steps: [],
        createdAt: r.created_at,
      })),
    });
  });

  app.get('/api/telemetry', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const rawRange = typeof req.query.range === 'string' ? req.query.range : 'all';
    const range: TelemetryTimeRange = ['24h', '7d', '30d', 'all'].includes(rawRange)
      ? (rawRange as TelemetryTimeRange)
      : 'all';
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode : 'ALL';
    const modeFilter: TelemetryModeFilter = ['ALL', 'FAST', 'DOCS', 'CODE', 'REASONING'].includes(
      rawMode
    )
      ? (rawMode as TelemetryModeFilter)
      : 'ALL';

    const snapshot = await getUserTelemetrySnapshot({
      userId,
      dailyQuota: req.authUser!.daily_quota,
      usedToday: req.authUser!.used_today,
      range,
      modeFilter,
    });
    res.json({ telemetry: snapshot });
  });

  // ============================================================
  // WORKSPACE KNOWLEDGE BASE (NotebookLM-style Grounded Docs)
  // ============================================================
  app.get('/api/docs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    res.json({ docs: listWorkspaceDocuments(userId) });
  });

  app.post('/api/docs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const mimeType =
      typeof req.body?.mimeType === 'string' &&
      ['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(req.body.mimeType)
        ? req.body.mimeType
        : 'text/plain';
    const contentText =
      typeof req.body?.contentText === 'string' ? req.body.contentText : '';

    if (!title || !contentText.trim()) {
      res.status(400).json({ error: 'Zadejte název dokumentu a jeho textový obsah.' });
      return;
    }

    if (Buffer.byteLength(contentText, 'utf8') > 300_000) {
      res.status(400).json({ error: 'Dokument překračuje povolenou velikost 300 KB textu.' });
      return;
    }

    try {
      const doc = createWorkspaceDocument({
        userId,
        title,
        mimeType,
        contentText,
      });
      res.status(201).json({ doc });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Dokument se nepodařilo uložit.',
      });
    }
  });

  app.delete('/api/docs/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const deleted = deleteWorkspaceDocument(userId, String(req.params.id || ''));
    if (!deleted) {
      res.status(404).json({ error: 'Dokument nebyl nalezen.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/docs/query', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const docIds = Array.isArray(req.body?.docIds)
      ? req.body.docIds.filter((id: unknown): id is string => typeof id === 'string').slice(0, 12)
      : undefined;

    if (!query) {
      res.status(400).json({ error: 'Zadejte dotaz nad znalostní bází.' });
      return;
    }

    const guardrail = evaluatePromptGuardrails(query);
    if (!guardrail.allowed) {
      res.status(400).json({ error: guardrail.refusalMessage });
      return;
    }

    const quota = consumeUserQuota(userId);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Denní kvóta (${quota.dailyQuota} požadavků) byla vyčerpána.`,
      });
      return;
    }

    try {
      const result = await runGroundedDocsQuery({
        userId,
        query: query.slice(0, 1000),
        docIds,
      });

      db.prepare(
        'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        crypto.randomUUID(),
        userId,
        null,
        `${result.model}+rag`,
        'DOCS',
        result.latencyMs,
        result.inputTokens,
        result.outputTokens,
        'completed',
        '[]',
        '[]',
        new Date().toISOString()
      );

      res.json({
        ...result,
        usedToday: quota.usedToday,
        dailyQuota: quota.dailyQuota,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NO_WORKSPACE_DOCS') {
        res.status(400).json({
          error: 'Znalostní báze je prázdná. Nejprve nahrajte alespoň jeden dokument.',
        });
        return;
      }
      if (err instanceof Error && err.message === 'AI_NOT_CONFIGURED') {
        res.status(503).json({
          error: 'Serverová AI služba není v prostředí nakonfigurována.',
        });
        return;
      }
      res.status(502).json({ error: sanitizeModelError(err) });
    }
  });

  // ============================================================
  // AI AGENT TASK QUEUE & SANDBOX VERIFICATION
  // ============================================================
  app.get('/api/agent/tasks', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const tasks = listAgentTasksForUser(userId);
    const metrics = await agentQueue.getMetrics(`ws_${userId}`);
    res.json({ tasks, metrics });
  });

  app.post('/api/agent/tasks', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const goal = typeof req.body?.goal === 'string' ? req.body.goal.trim() : '';
    const mode: AgentModelTier = ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(req.body?.mode)
      ? req.body.mode
      : 'REASONING';
    const autonomyLevel: AgentAutonomyLevel = ['plan_only', 'human_approved', 'sandbox_auto'].includes(
      req.body?.autonomyLevel
    )
      ? req.body.autonomyLevel
      : 'human_approved';
    const priority: AgentTaskPriority = ['critical', 'high', 'normal', 'low'].includes(
      req.body?.priority
    )
      ? req.body.priority
      : 'normal';
    const contextDocIds = Array.isArray(req.body?.contextDocIds)
      ? req.body.contextDocIds.filter((d: unknown): d is string => typeof d === 'string').slice(0, 10)
      : [];
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined;

    if (!goal) {
      res.status(400).json({ error: 'Zadejte cíl úlohy pro AI agenta.' });
      return;
    }

    const guardrail = evaluatePromptGuardrails(goal);
    if (!guardrail.allowed) {
      res.status(400).json({ error: guardrail.refusalMessage });
      return;
    }

    const quota = consumeUserQuota(userId);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Denní kvóta (${quota.dailyQuota} požadavků) byla vyčerpána.`,
      });
      return;
    }

    try {
      const task = await enqueueAndPlanAgentTask({
        userId,
        goal,
        mode,
        autonomyLevel,
        priority,
        contextDocIds,
        idempotencyKey,
      });
      res.status(201).json({
        task,
        usedToday: quota.usedToday,
        dailyQuota: quota.dailyQuota,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Plánování úlohy selhalo.',
      });
    }
  });

  app.post(
    '/api/agent/tasks/:id/approve',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.authUser!.id;
      const taskId = String(req.params.id || '');
      const existing = getAgentTaskForUser(userId, taskId);
      if (!existing) {
        res.status(404).json({ error: 'Úloha agenta nebyla nalezena.' });
        return;
      }

      const quota = consumeUserQuota(userId);
      if (!quota.allowed) {
        res.status(429).json({
          error: `Denní kvóta (${quota.dailyQuota} požadavků) byla vyčerpána.`,
        });
        return;
      }

      try {
        const task = await approveAndExecuteAgentTask({ userId, taskId });
        res.json({
          task,
          usedToday: quota.usedToday,
          dailyQuota: quota.dailyQuota,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Spuštění úlohy se nezdařilo.',
        });
      }
    }
  );

  app.post(
    '/api/agent/tasks/:id/cancel',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.authUser!.id;
      const taskId = String(req.params.id || '');
      const cancelled = await agentQueue.cancel(taskId, userId);
      if (!cancelled) {
        res.status(404).json({ error: 'Aktivní úlohu ke zrušení se nepodařilo najít.' });
        return;
      }
      res.json({ ok: true, task: getAgentTaskForUser(userId, taskId) });
    }
  );

  app.post('/api/sandbox/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const approvedByHuman = Boolean(req.body?.approvedByHuman);
    const taskId = typeof req.body?.taskId === 'string' ? req.body.taskId.trim() : undefined;

    if (taskId) {
      const owned = getAgentTaskForUser(userId, taskId);
      if (!owned) {
        res.status(404).json({ error: 'Cílová úloha agenta nebyla nalezena.' });
        return;
      }
    }

    const result = await runCodeSandboxVerification({
      userId,
      taskId,
      code,
      approvedByHuman,
    });

    recordAuditLog({
      userId,
      actorEmail: req.authUser!.email,
      category: 'sandbox',
      action: 'sandbox_verify',
      target: taskId || 'code-copilot',
      outcome: result.policyViolations.length > 0 ? 'blocked' : result.exitCode === 0 ? 'ok' : 'error',
      detail: `exit=${result.exitCode}, duration=${result.durationMs}ms, violations=${result.policyViolations.length}`,
    });

    res.json({ result });
  });

  // ============================================================
  // AGENT REGISTRY, DOWNLOAD & SELF-REFLECTIVE ORCHESTRATION
  // ============================================================
  app.get('/api/agents/registry', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    res.json({
      agents: listRegistryAgentsForUser(userId),
      executions: listAgentExecutionsForUser(userId, 20),
    });
  });

  app.get('/api/agents/executions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    res.json({ executions: listAgentExecutionsForUser(userId, 25) });
  });

  app.post('/api/agents/registry/:id/pull', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const agentId = String(req.params.id || '').trim();
    try {
      const agent = pullAgentFromRegistry(userId, agentId);
      res.status(201).json({ agent });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Stažení agenta z registru selhalo.',
      });
    }
  });

  app.get('/api/agents/registry/:id/download', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const agentId = String(req.params.id || '').trim();
    const pkg = getAgentDownloadPackage(userId, agentId);
    if (!pkg) {
      res.status(404).json({ error: 'Balíček agenta nebyl v registru nalezen.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${pkg.filename}"`);
    res.setHeader('X-Agent-SHA256', pkg.sha256);
    res.send(pkg.json);
  });

  app.patch('/api/agents/registry/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const agentId = String(req.params.id || '').trim();
    const status =
      req.body?.status === 'installed' || req.body?.status === 'disabled'
        ? req.body.status
        : undefined;
    const customSystemNotes =
      typeof req.body?.customSystemNotes === 'string'
        ? req.body.customSystemNotes
        : undefined;
    try {
      const agent = updateInstalledAgentSettings({
        userId,
        agentId,
        status,
        customSystemNotes,
      });
      res.json({ agent });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Aktualizace agenta selhala.',
      });
    }
  });

  app.delete('/api/agents/registry/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const agentId = String(req.params.id || '').trim();
    const removed = removeInstalledAgent(userId, agentId);
    if (!removed) {
      res.status(404).json({ error: 'Stažený agent nebyl nalezen.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/agents/registry/:id/run', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.authUser!.id;
    const agentId = String(req.params.id || '').trim();
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
    const mode: AgentModelTier | undefined = ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(
      req.body?.mode
    )
      ? req.body.mode
      : undefined;
    const autonomyLevel: AgentAutonomyLevel | undefined = [
      'plan_only',
      'human_approved',
      'sandbox_auto',
    ].includes(req.body?.autonomyLevel)
      ? req.body.autonomyLevel
      : undefined;
    const useReflection = req.body?.useReflection !== false;
    const useWorkspaceDocs = Boolean(req.body?.useWorkspaceDocs);

    const quota = consumeUserQuota(userId);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Denní kvóta (${quota.dailyQuota} požadavků) byla vyčerpána.`,
      });
      return;
    }

    try {
      const execution = await executeInstalledAgent({
        userId,
        agentId,
        prompt,
        mode,
        autonomyLevel,
        useReflection,
        useWorkspaceDocs,
      });
      res.json({
        execution,
        usedToday: quota.usedToday,
        dailyQuota: quota.dailyQuota,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Spuštění agenta se nezdařilo.',
      });
    }
  });

  app.post(
    '/api/agents/executions/:id/sandbox',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const userId = req.authUser!.id;
      const executionId = String(req.params.id || '').trim();
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const approvedByHuman = Boolean(req.body?.approvedByHuman);
      try {
        const result = await verifyAgentExecutionCodeInSandbox({
          userId,
          executionId,
          code,
          approvedByHuman,
        });
        res.json({ result });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Ověření kódu v sandboxu selhalo.',
        });
      }
    }
  );

  // ============================================================
  // FASTAPI V10 · JWT · FULL-DUPLEX · MCP · OSINT · EXPORT HUB
  // ============================================================
  const deriveRequestBaseUrl = (req: Request): string => {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
      .split(',')[0]
      .trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`)
      .split(',')[0]
      .trim();
    return `${proto}://${host}`;
  };

  app.get('/api/v10/health', (_req, res) => {
    const duplex = getDuplexStats();
    res.json({
      ok: true,
      version: '10.0.0',
      authModes: ['jwt_hs256_rotating', 'scoped_internal_token', 'otp_session'],
      jwtIssuer: JWT_ISSUER,
      jwtAudience: JWT_AUDIENCE,
      defaultProvider: 'local-engine',
      requiresPaidApiKey: false,
      duplex,
      mcpToolsCount: MCP_TOOLS_CATALOG.length,
    });
  });

  app.get('/api/v10/openapi.json', (req, res) => {
    res.json(buildOpenApiV10Spec(deriveRequestBaseUrl(req)));
  });

  app.get('/api/v10/contracts', requireV10Auth('read'), (req: V10AuthenticatedRequest, res: Response) => {
    res.json({
      version: '10.0.0',
      openapi: '3.1.0',
      mcpProtocol: '2025-03-26',
      auth: {
        algorithm: 'HS256',
        accessTtlSec: 900,
        refreshTtlSec: 604800,
        reuseDetection: true,
        activeAuthKind: req.v10Principal?.authKind,
      },
      providers: listAiProviders(),
      duplexEndpoint: '/ws/v10/duplex',
      duplexEvents: ['auth', 'auth:ok', 'ping', 'pong', 'room:join', 'presence:update', 'router:prompt', 'router:chunk', 'router:done', 'mcp:call', 'mcp:result', 'broadcast:event'],
      mcpTools: MCP_TOOLS_CATALOG,
    });
  });

  app.post('/api/v10/auth/token', requireV10Auth(), (req: V10AuthenticatedRequest, res: Response) => {
    const user = req.v10Principal!.user;
    const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : undefined;
    const pair = issueJwtTokenPair(user, scopes);
    recordAuditLog({
      userId: user.id,
      actorEmail: user.email,
      category: 'token',
      action: 'jwt_issue',
      target: pair.familyId,
      outcome: 'ok',
      detail: `scopes=${pair.scopes.join(',')}`,
    });
    res.json(pair);
  });

  app.post('/api/v10/auth/refresh', (req: Request, res: Response) => {
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
    if (!refreshToken) {
      res.status(400).json({ error: 'Chybí refreshToken.' });
      return;
    }
    const rotated = rotateJwtRefreshToken(refreshToken);
    if (!rotated.ok) {
      res.status(401).json({ error: rotated.error });
      return;
    }
    res.json(rotated.pair);
  });

  app.post('/api/v10/auth/revoke', requireV10Auth(), (req: V10AuthenticatedRequest, res: Response) => {
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
    if (!refreshToken) {
      res.status(400).json({ error: 'Chybí refreshToken.' });
      return;
    }
    const revoked = revokeJwtRefreshTokenFamily(refreshToken, req.v10Principal!.user.id);
    recordAuditLog({
      userId: req.v10Principal!.user.id,
      actorEmail: req.v10Principal!.user.email,
      category: 'token',
      action: 'jwt_revoke',
      target: 'refresh_family',
      outcome: revoked ? 'ok' : 'error',
    });
    res.json({ ok: revoked });
  });

  app.get('/api/v10/auth/verify', requireV10Auth(), (req: V10AuthenticatedRequest, res: Response) => {
    const p = req.v10Principal!;
    res.json({
      authenticated: true,
      authKind: p.authKind,
      email: p.user.email,
      plan: p.user.plan,
      scopes: p.scopes,
      tokenPrefix: p.tokenPrefix || null,
      expiresAt: p.expiresAt ? new Date(p.expiresAt).toISOString() : null,
    });
  });

  app.get('/api/v10/tokens', requireV10Auth('read'), (req: V10AuthenticatedRequest, res: Response) => {
    res.json({ tokens: listScopedApiTokens(req.v10Principal!.user.id) });
  });

  app.post('/api/v10/tokens', requireV10Auth('admin'), (req: V10AuthenticatedRequest, res: Response) => {
    const name = typeof req.body?.name === 'string' ? req.body.name : 'Interní klient';
    const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : ['read', 'router'];
    const expiresInDays = Number(req.body?.expiresInDays) || 30;
    const created = createScopedApiToken({
      userId: req.v10Principal!.user.id,
      name,
      scopes,
      expiresInDays,
    });
    recordAuditLog({
      userId: req.v10Principal!.user.id,
      actorEmail: req.v10Principal!.user.email,
      category: 'token',
      action: 'scoped_token_create',
      target: created.record.prefix,
      outcome: 'ok',
      detail: `name=${created.record.name}`,
    });
    res.status(201).json(created);
  });

  app.delete('/api/v10/tokens/:id', requireV10Auth('admin'), (req: V10AuthenticatedRequest, res: Response) => {
    const tokenId = String(req.params.id || '').trim();
    const ok = revokeScopedApiToken(req.v10Principal!.user.id, tokenId);
    if (!ok) {
      res.status(404).json({ error: 'Token nebyl nalezen nebo je již odvolán.' });
      return;
    }
    recordAuditLog({
      userId: req.v10Principal!.user.id,
      actorEmail: req.v10Principal!.user.email,
      category: 'token',
      action: 'scoped_token_revoke',
      target: tokenId,
      outcome: 'ok',
    });
    res.json({ ok: true });
  });

  app.get('/api/v10/providers', requireV10Auth('read'), (_req: V10AuthenticatedRequest, res: Response) => {
    res.json({ providers: listAiProviders(), defaultProvider: 'local-engine' });
  });

  app.post('/api/v10/router/complete', requireV10Auth('router'), async (req: V10AuthenticatedRequest, res: Response) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const mode: ModelMode = ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(req.body?.mode)
      ? req.body.mode
      : 'FAST';
    const provider = typeof req.body?.provider === 'string' ? req.body.provider : 'local-engine';
    if (!prompt) {
      res.status(400).json({ error: 'Zadejte zadání (prompt).' });
      return;
    }
    const result = await getAiAdapter(provider).complete(prompt, mode);
    res.json(result);
  });

  app.post('/api/v10/router/stream', requireV10Auth('router'), async (req: V10AuthenticatedRequest, res: Response) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const mode: ModelMode = ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(req.body?.mode)
      ? req.body.mode
      : 'FAST';
    const provider = typeof req.body?.provider === 'string' ? req.body.provider : 'local-engine';
    if (!prompt) {
      res.status(400).json({ error: 'Zadejte zadání (prompt).' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const gen = getAiAdapter(provider).stream(prompt, mode);
    let step = await gen.next();
    while (!step.done) {
      res.write(`data: ${JSON.stringify({ delta: step.value })}\n\n`);
      step = await gen.next();
    }
    res.write(`event: done\ndata: ${JSON.stringify(step.value)}\n\n`);
    res.end();
  });

  app.post('/api/v10/mcp', requireV10Auth('mcp'), async (req: V10AuthenticatedRequest, res: Response) => {
    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await handleMcpJsonRpc({
      userId: req.v10Principal!.user.id,
      baseUrl: deriveRequestBaseUrl(req),
      payload,
    });
    res.json(result);
  });

  app.get('/api/v10/osint/tools', requireV10Auth('read'), (_req: V10AuthenticatedRequest, res: Response) => {
    res.json({ tools: MCP_TOOLS_CATALOG.filter((t) => t.category === 'osint') });
  });

  app.post('/api/v10/osint/run', requireV10Auth('osint'), async (req: V10AuthenticatedRequest, res: Response) => {
    const tool = typeof req.body?.tool === 'string' ? req.body.tool.trim() : '';
    const input = req.body?.input && typeof req.body.input === 'object' ? req.body.input : {};
    const out = await executeOsintTool(tool, input);
    if (!out.ok) {
      res.status(400).json({ error: out.error || 'OSINT nástroj selhal.' });
      return;
    }
    res.json(out);
  });

  app.get('/api/v10/duplex/history', requireV10Auth('read'), (req: V10AuthenticatedRequest, res: Response) => {
    res.json({
      stats: getDuplexStats(),
      events: listDuplexHistory(req.v10Principal!.user.id, 30),
    });
  });

  app.get('/api/v10/export/files', requireV10Auth('export'), (_req: V10AuthenticatedRequest, res: Response) => {
    res.json({ files: buildFastApiV10Files() });
  });

  app.get('/api/v10/export/fastapi-bundle.zip', requireV10Auth('export'), (_req: V10AuthenticatedRequest, res: Response) => {
    const zipBuf = getFastApiV10ZipBuffer();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="nexus-fastapi-v10.zip"');
    res.setHeader('Content-Length', String(zipBuf.length));
    res.send(zipBuf);
  });

  // ============================================================
  // RL-THINKING-SUPERINTELIGENCE (Persistent Q-Policy & Feedback)
  // ============================================================
  app.get('/api/rl/state', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json(getUserRlPolicySnapshot(req.authUser!.id));
  });

  app.post('/api/rl/recommend', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
    const mode: ModelMode = ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(req.body?.mode)
      ? req.body.mode
      : 'REASONING';
    res.json({
      recommendation: getUserRlRecommendation({
        userId: req.authUser!.id,
        prompt,
        mode,
      }),
    });
  });

  app.post('/api/rl/feedback', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const stateKey = typeof req.body?.stateKey === 'string' ? req.body.stateKey : 'REASONING:moderate';
    const actionId = typeof req.body?.actionId === 'string' ? req.body.actionId : 'reflective_critique';
    const reward = Number(req.body?.reward);
    const source = typeof req.body?.source === 'string' ? req.body.source : 'ui';
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    if (!Number.isFinite(reward)) {
      res.status(400).json({ error: 'Hodnota odměny (reward) musí být číslo mezi -1 a 1.' });
      return;
    }
    const result = recordUserRlFeedback({
      userId: req.authUser!.id,
      source,
      stateKey,
      actionId,
      reward,
      note,
    });
    res.json(result);
  });

  app.post('/api/rl/reset', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ snapshot: resetUserRlPolicy(req.authUser!.id) });
  });

  app.get('/api/v10/rl/state', requireV10Auth('read'), (req: V10AuthenticatedRequest, res: Response) => {
    res.json(getUserRlPolicySnapshot(req.v10Principal!.user.id));
  });

  app.post('/api/v10/rl/feedback', requireV10Auth('router'), (req: V10AuthenticatedRequest, res: Response) => {
    const reward = Number(req.body?.reward);
    if (!Number.isFinite(reward)) {
      res.status(400).json({ error: 'Neplatná hodnota odměny.' });
      return;
    }
    res.json(
      recordUserRlFeedback({
        userId: req.v10Principal!.user.id,
        source: 'api-v10',
        stateKey: typeof req.body?.stateKey === 'string' ? req.body.stateKey : 'REASONING:moderate',
        actionId: typeof req.body?.actionId === 'string' ? req.body.actionId : 'reflective_critique',
        reward,
        note: typeof req.body?.note === 'string' ? req.body.note : '',
      })
    );
  });

  // ============================================================
  // WORKSPACE BACKUP EXPORT/IMPORT & ACCOUNT DELETION
  // ============================================================
  app.get('/api/workspace/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const backup = exportUserWorkspaceBackup(req.authUser!.id);
    if (!backup) {
      res.status(404).json({ error: 'Účet nebyl nalezen.' });
      return;
    }
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="nexus-workspace-backup-${dateStamp}.json"`
    );
    res.send(JSON.stringify(backup, null, 2));
  });

  app.post('/api/workspace/import', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
    const payload = req.body?.backup ?? req.body;
    try {
      const summary = importUserWorkspaceBackup({
        userId: req.authUser!.id,
        payload,
        mode,
      });
      res.json({ ok: true, mode, summary });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Import zálohy selhal.',
      });
    }
  });

  app.delete('/api/account', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const confirmation =
      typeof req.body?.confirmation === 'string' ? req.body.confirmation.trim() : '';
    if (confirmation !== 'SMAZAT') {
      res.status(400).json({ error: 'Pro potvrzení smazání účtu napište přesně SMAZAT.' });
      return;
    }
    const deleted = deleteUserAccountById(req.authUser!.id);
    clearSessionCookie(res);
    if (!deleted) {
      res.status(404).json({ error: 'Účet nebyl nalezen.' });
      return;
    }
    res.json({ ok: true, message: 'Účet a veškerá data byla trvale odstraněna.' });
  });

  // ============================================================
  // MULTI-TENANT WORKSPACES, RBAC & APPROVAL INBOX
  // ============================================================
  app.get('/api/workspaces', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const workspaces = listUserWorkspaces(user.id, user.email);
    const activeWorkspace = getActiveWorkspaceForUser(user.id, user.email);
    const inbox = listApprovalInbox(user.id, activeWorkspace.id);
    const pendingCount = inbox.filter((item) => item.status === 'pending').length;
    res.json({
      workspaces,
      activeWorkspace,
      pendingApprovalsCount: pendingCount,
    });
  });

  app.post('/api/workspaces', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const plan = typeof req.body?.plan === 'string' ? req.body.plan : 'Team';
    try {
      const workspace = createWorkspaceForUser({
        userId: user.id,
        email: user.email,
        name,
        plan,
      });
      recordAuditLog({
        userId: user.id,
        workspaceId: workspace.id,
        actorEmail: user.email,
        category: 'rbac',
        action: 'workspace_create',
        target: workspace.name,
        outcome: 'ok',
      });
      res.status(201).json({ workspace });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Vytvoření pracovního prostoru selhalo.',
      });
    }
  });

  app.post('/api/workspaces/:id/activate', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const workspaceId = String(req.params.id || '').trim();
    try {
      const role = switchActiveWorkspace(user.id, workspaceId);
      const activeWorkspace = getActiveWorkspaceForUser(user.id, user.email);
      recordAuditLog({
        userId: user.id,
        workspaceId,
        actorEmail: user.email,
        category: 'rbac',
        action: 'workspace_switch',
        target: activeWorkspace.name,
        outcome: 'ok',
        detail: `role=${role}`,
      });
      res.json({ ok: true, activeWorkspace, role });
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Přepnutí pracovního prostoru selhalo.',
      });
    }
  });

  app.get('/api/workspaces/:id/members', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const workspaceId = String(req.params.id || '').trim();
    try {
      const members = listWorkspaceMembers(user.id, workspaceId);
      res.json({ members });
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Členy nelze načíst.',
      });
    }
  });

  app.post('/api/workspaces/:id/members', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const workspaceId = String(req.params.id || '').trim();
    const memberEmail = typeof req.body?.email === 'string' ? req.body.email : '';
    const role = normalizeWorkspaceRole(req.body?.role);
    try {
      const member = addOrUpdateWorkspaceMember({
        actorUserId: user.id,
        actorEmail: user.email,
        workspaceId,
        memberEmail,
        role,
      });
      recordAuditLog({
        userId: user.id,
        workspaceId,
        actorEmail: user.email,
        category: 'rbac',
        action: 'member_upsert',
        target: member.email,
        outcome: 'ok',
        detail: `role=${member.role}`,
      });
      res.status(201).json({ member });
    } catch (err) {
      recordAuditLog({
        userId: user.id,
        workspaceId,
        actorEmail: user.email,
        category: 'rbac',
        action: 'member_upsert',
        target: memberEmail,
        outcome: 'blocked',
        detail: err instanceof Error ? err.message : 'denied',
      });
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Změna člena nebo role selhala.',
      });
    }
  });

  app.delete('/api/workspaces/:id/members/:memberUserId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const workspaceId = String(req.params.id || '').trim();
    const targetUserId = String(req.params.memberUserId || '').trim();
    try {
      removeWorkspaceMember({
        actorUserId: user.id,
        workspaceId,
        targetUserId,
      });
      recordAuditLog({
        userId: user.id,
        workspaceId,
        actorEmail: user.email,
        category: 'rbac',
        action: 'member_remove',
        target: targetUserId,
        outcome: 'ok',
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Odebrání člena selhalo.',
      });
    }
  });

  app.get('/api/approvals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const activeWorkspace = getActiveWorkspaceForUser(user.id, user.email);
    const approvals = listApprovalInbox(user.id, activeWorkspace.id);
    res.json({ workspace: activeWorkspace, approvals });
  });

  app.post('/api/approvals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const activeWorkspace = getActiveWorkspaceForUser(user.id, user.email);
    const category = typeof req.body?.category === 'string' ? req.body.category : 'governance';
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    const target = typeof req.body?.target === 'string' ? req.body.target : '';
    const riskTier = (['T1', 'T2', 'T3', 'T4'].includes(String(req.body?.riskTier))
      ? req.body.riskTier
      : 'T2') as ApprovalRiskTier;

    if (!title.trim()) {
      res.status(400).json({ error: 'Zadejte název schvalovacího požadavku.' });
      return;
    }

    const request = createApprovalRequest({
      workspaceId: activeWorkspace.id,
      userId: user.id,
      userEmail: user.email,
      category,
      title,
      target,
      riskTier,
    });
    recordAuditLog({
      userId: user.id,
      workspaceId: activeWorkspace.id,
      actorEmail: user.email,
      category: 'approval',
      action: 'approval_request_create',
      target: request.id,
      outcome: 'ok',
      detail: `${request.riskTier}: ${request.title}`,
    });
    res.status(201).json({ approval: request });
  });

  app.post('/api/approvals/:id/decide', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const activeWorkspace = getActiveWorkspaceForUser(user.id, user.email);
    const requestId = String(req.params.id || '').trim();
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    const note = typeof req.body?.note === 'string' ? req.body.note : '';

    // Support direct resolution of agent_tasks inside unified inbox
    if (requestId.startsWith('agt_')) {
      try {
        if (decision === 'approved') {
          await approveAndExecuteAgentTask({ userId: user.id, taskId: requestId });
        } else {
          await agentQueue.cancel(requestId, user.id);
        }
        recordAuditLog({
          userId: user.id,
          workspaceId: activeWorkspace.id,
          actorEmail: user.email,
          category: 'approval',
          action: `agent_task_${decision}`,
          target: requestId,
          outcome: 'ok',
          detail: note,
        });
        res.json({ ok: true, id: requestId, decision });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Vyřízení úlohy agenta selhalo.',
        });
      }
      return;
    }

    try {
      const approval = resolveApprovalRequest({
        actorUserId: user.id,
        actorEmail: user.email,
        workspaceId: activeWorkspace.id,
        requestId,
        decision,
        note,
      });
      recordAuditLog({
        userId: user.id,
        workspaceId: activeWorkspace.id,
        actorEmail: user.email,
        category: 'approval',
        action: `approval_${decision}`,
        target: approval.id,
        outcome: 'ok',
        detail: `${approval.riskTier} ${approval.title}`,
      });
      res.json({ approval });
    } catch (err) {
      recordAuditLog({
        userId: user.id,
        workspaceId: activeWorkspace.id,
        actorEmail: user.email,
        category: 'approval',
        action: `approval_${decision}`,
        target: requestId,
        outcome: 'blocked',
        detail: err instanceof Error ? err.message : 'denied',
      });
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Rozhodnutí schválení selhalo.',
      });
    }
  });

  // ============================================================
  // OLLAMA / SELF-HOSTED AI MODEL MANAGER
  // ============================================================
  app.get('/api/ai/ollama/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const prefs = getUserAiPreferences(req.authUser!.id);
    res.json({
      preferences: prefs,
      providers: listAiProviders(),
      catalog: CURATED_OPEN_WEIGHT_CATALOG,
      frontierPrompts: FRONTIER_SYSTEM_PROMPTS,
    });
  });

  app.post('/api/ai/ollama/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const provider = typeof req.body?.provider === 'string' ? req.body.provider : 'local-engine';
    const baseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : '';
    const model = typeof req.body?.model === 'string' ? req.body.model : '';
    const parameters = typeof req.body?.parameters === 'object' && req.body.parameters !== null ? req.body.parameters : undefined;
    try {
      const preferences = saveUserAiPreferences({
        userId: user.id,
        provider,
        baseUrl,
        model,
        parameters,
      });
      recordAuditLog({
        userId: user.id,
        actorEmail: user.email,
        category: 'ai-backend',
        action: 'ai_preferences_save',
        target: preferences.provider,
        outcome: 'ok',
        detail: `model=${preferences.model}, ctx=${preferences.parameters.contextWindow}, role=${preferences.parameters.systemRole}`,
      });
      res.json({ preferences });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Uložení AI profilu selhalo.',
      });
    }
  });

  app.post('/api/ai/ollama/probe', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const userPrefs = getUserAiPreferences(user.id);
    const baseUrl = typeof req.body?.baseUrl === 'string' && req.body.baseUrl.trim()
      ? req.body.baseUrl.trim()
      : userPrefs.baseUrl;
    try {
      const result = await probeOllamaServer(baseUrl);
      recordAuditLog({
        userId: user.id,
        actorEmail: user.email,
        category: 'ai-backend',
        action: 'ollama_probe',
        target: result.baseUrl,
        outcome: result.reachable ? 'ok' : 'error',
        detail: result.reachable
          ? `${result.backendKind}, models=${result.models.length}, ${result.latencyMs}ms`
          : result.error || 'unreachable',
      });
      res.json({ result });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Test připojení k Ollama/vLLM selhal.',
      });
    }
  });

  app.get('/api/ai/ollama/catalog', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      catalog: CURATED_OPEN_WEIGHT_CATALOG,
      frontierPrompts: FRONTIER_SYSTEM_PROMPTS,
    });
  });

  app.post('/api/ai/ollama/show', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const userPrefs = getUserAiPreferences(user.id);
    const baseUrl = typeof req.body?.baseUrl === 'string' && req.body.baseUrl.trim()
      ? req.body.baseUrl.trim()
      : userPrefs.baseUrl;
    const model = typeof req.body?.model === 'string' ? req.body.model.trim() : '';
    if (!model) {
      res.status(400).json({ error: 'Zadejte název modelu pro inspekci.' });
      return;
    }
    try {
      const details = await inspectLocalModel(baseUrl, model);
      res.json({ details });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Inspekce modelu selhala.',
      });
    }
  });

  app.delete('/api/ai/ollama/models/:modelName', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const userPrefs = getUserAiPreferences(user.id);
    const baseUrl = typeof req.query?.baseUrl === 'string' && req.query.baseUrl.trim()
      ? req.query.baseUrl.trim()
      : userPrefs.baseUrl;
    const modelName = req.params.modelName;
    try {
      await deleteLocalModel(baseUrl, modelName);
      recordAuditLog({
        userId: user.id,
        actorEmail: user.email,
        category: 'ai-backend',
        action: 'ollama_model_delete',
        target: modelName,
        outcome: 'ok',
        detail: `Smazán lokální model ze serveru ${baseUrl}`,
      });
      res.json({ ok: true, deletedModel: modelName });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Smazání modelu selhalo.',
      });
    }
  });

  app.post('/api/ai/ollama/test-run', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const userPrefs = getUserAiPreferences(user.id);
    const baseUrl = typeof req.body?.baseUrl === 'string' && req.body.baseUrl.trim()
      ? req.body.baseUrl.trim()
      : userPrefs.baseUrl;
    const model = typeof req.body?.model === 'string' && req.body.model.trim()
      ? req.body.model.trim()
      : userPrefs.model;
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : undefined;
    try {
      const benchmark = await benchmarkLocalModel(baseUrl, model, prompt);
      recordAuditLog({
        userId: user.id,
        actorEmail: user.email,
        category: 'ai-backend',
        action: 'ollama_benchmark',
        target: model,
        outcome: 'ok',
        detail: `${benchmark.tokensPerSecond} tok/s, eval=${benchmark.evalDurationMs}ms, total=${benchmark.totalDurationMs}ms`,
      });
      res.json({ benchmark });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Benchmark modelu selhal.',
      });
    }
  });

  app.post('/api/ai/ollama/pull', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const userPrefs = getUserAiPreferences(user.id);
    const baseUrl = typeof req.body?.baseUrl === 'string' && req.body.baseUrl.trim()
      ? req.body.baseUrl.trim()
      : userPrefs.baseUrl;
    const model = typeof req.body?.model === 'string' ? req.body.model.trim() : '';

    const val = validateModelTag(model);
    if (!val.valid) {
      res.status(400).json({ error: val.error });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const ctrl = new AbortController();
    req.on('close', () => {
      ctrl.abort();
    });

    try {
      await pullLocalModelStream(
        baseUrl,
        val.sanitized,
        (progress) => {
          sendEvent('pull:progress', progress);
        },
        ctrl.signal
      );

      recordAuditLog({
        userId: user.id,
        actorEmail: user.email,
        category: 'ai-backend',
        action: 'ollama_model_pull',
        target: val.sanitized,
        outcome: 'ok',
        detail: val.isHuggingFace ? 'Stažen GGUF model z Hugging Face' : 'Stažen model z Ollama Library',
      });
      sendEvent('pull:done', { ok: true, model: val.sanitized });
      res.end();
    } catch (err) {
      if (!ctrl.signal.aborted) {
        sendEvent('pull:error', {
          error: err instanceof Error ? err.message : 'Stahování modelu selhalo.',
        });
      }
      res.end();
    }
  });

  // ============================================================
  // LIVE DIAGNOSTICS (SMTP, SQLite, JWT, WebSocket) & AUDIT LOG
  // ============================================================
  app.get('/api/diagnostics/live', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const report = await runLiveDiagnostics(user.id);
    recordAuditLog({
      userId: user.id,
      actorEmail: user.email,
      category: 'diagnostics',
      action: 'live_probe_run',
      target: 'infrastructure',
      outcome: report.overallStatus === 'healthy' ? 'ok' : 'error',
      detail: report.subsystems.map((s) => `${s.id}:${s.status}`).join(', '),
    });
    res.json({ report });
  });

  app.get('/api/audit-logs', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const limit = Number(req.query.limit) || 80;
    const logs = listAuditLogs({
      userId: user.id,
      category,
      search,
      limit,
    });
    res.json({ logs });
  });

  app.get('/api/audit-logs/export', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    const logs = listAuditLogs({ userId: user.id, limit: 200 });
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="nexus-audit-${stamp}.csv"`);
      res.send(exportAuditLogsCsv(logs));
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="nexus-audit-${stamp}.json"`);
    res.send(JSON.stringify({ exportedAt: new Date().toISOString(), count: logs.length, logs }, null, 2));
  });

  // Global Express error handler (no stack trace leaks)
  app.use((err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    console.error('[http-error]', err instanceof Error ? err.message : 'unknown');
    if (res.headersSent) return;
    res.status(500).json({
      error: 'Na serveru došlo k neočekávané chybě. Zkuste požadavek zopakovat.',
    });
  });

  // ============================================================
  // VITE DEV MIDDLEWARE OR STATIC PROD ASSETS
  // ============================================================
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);
  const httpServer = http.createServer(app);
  let viteServer: Awaited<ReturnType<typeof createViteServer>> | null = null;

  if (!isProd) {
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        allowedHosts: true,
        ws: {
          server: httpServer,
          path: '/__vite_ws',
        },
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  attachDuplexWebSocketServer(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.info(`COPILOTGEN NEXUS X server (HTTP + SSE + WS V10) listening on http://localhost:${PORT}`);
  });

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[shutdown] Received ${signal}, closing HTTP, WebSocket, and SQLite cleanly...`);
    try {
      await closeDuplexWebSocketServer();
    } catch {
      // ignore
    }
    try {
      await viteServer?.close();
    } catch {
      // ignore
    }
    await new Promise<void>((resolve) => {
      const forceTimer = setTimeout(resolve, 4000);
      httpServer.close(() => {
        clearTimeout(forceTimer);
        resolve();
      });
    });
    closeDatabase();
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void gracefulShutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void gracefulShutdown('SIGINT');
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err instanceof Error ? err.message : 'unknown');
  process.exit(1);
});
