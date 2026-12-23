import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ModelMode } from '../src/domain/types.ts';
import { db } from './db.ts';
import {
  resolveAnyV10Principal,
  resolveRawBearerPrincipal,
  type V10AuthPrincipal,
} from './jwtAuth.ts';
import { getAiAdapter } from './localAiAdapter.ts';
import { handleMcpJsonRpc } from './mcpOsintService.ts';

interface DuplexClientMeta {
  id: string;
  ws: WebSocket;
  principal: V10AuthPrincipal | null;
  roomId: string;
  connectedAt: number;
}

const activeClients = new Map<string, DuplexClientMeta>();

export function getDuplexStats(): { activeConnections: number; rooms: number } {
  const rooms = new Set<string>();
  for (const c of activeClients.values()) {
    if (c.principal) {
      rooms.add(`${c.principal.user.id}:${c.roomId}`);
    }
  }
  return {
    activeConnections: activeClients.size,
    rooms: rooms.size,
  };
}

function recordDuplexEvent(params: {
  userId: string;
  roomId: string;
  eventType: string;
  payload: Record<string, unknown>;
  latencyMs?: number;
}): { id: string; createdAt: string } {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  try {
    db.prepare(
      `INSERT INTO duplex_events (id, user_id, room_id, event_type, payload_json, latency_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.userId,
      params.roomId.slice(0, 64),
      params.eventType.slice(0, 64),
      JSON.stringify(params.payload).slice(0, 8000),
      Math.max(0, Math.round(params.latencyMs || 0)),
      createdAt
    );
  } catch {
    // Non-fatal persistence safeguard
  }
  return { id, createdAt };
}

export function listDuplexHistory(userId: string, limit = 30) {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = db
    .prepare(
      'SELECT id, room_id, event_type, payload_json, latency_ms, created_at FROM duplex_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?'
    )
    .all(userId, safeLimit) as Array<{
    id: string;
    room_id: string;
    event_type: string;
    payload_json: string;
    latency_ms: number;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    roomId: r.room_id,
    eventType: r.event_type,
    payload: JSON.parse(r.payload_json || '{}'),
    latencyMs: r.latency_ms,
    createdAt: r.created_at,
  }));
}

function sendJson(ws: WebSocket, obj: Record<string, unknown>): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcastPresence(userId: string, roomId: string): void {
  let count = 0;
  for (const c of activeClients.values()) {
    if (c.principal?.user.id === userId && c.roomId === roomId) {
      count += 1;
    }
  }
  for (const c of activeClients.values()) {
    if (c.principal?.user.id === userId && c.roomId === roomId) {
      sendJson(c.ws, {
        type: 'presence:update',
        roomId,
        connections: count,
        serverTs: Date.now(),
      });
    }
  }
}

function hasDuplexScope(principal: V10AuthPrincipal): boolean {
  return principal.scopes.includes('duplex') || principal.scopes.includes('admin');
}

function deriveBaseUrl(req: IncomingMessage): string {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

let activeWss: WebSocketServer | null = null;

export function closeDuplexWebSocketServer(): Promise<void> {
  return new Promise((resolve) => {
    for (const meta of activeClients.values()) {
      try {
        meta.ws.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    activeClients.clear();
    if (!activeWss) {
      resolve();
      return;
    }
    const target = activeWss;
    activeWss = null;
    target.close(() => resolve());
  });
}

export function attachDuplexWebSocketServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });
  activeWss = wss;

  httpServer.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/ws/v10/duplex') {
      return;
    }

    // Attempt upgrade-level cookie/bearer resolution, while also allowing first-frame JWT auth.
    const upgradePrincipal = resolveAnyV10Principal(req as any);
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, upgradePrincipal);
    });
  });

  wss.on(
    'connection',
    (ws: WebSocket, req: IncomingMessage, upgradePrincipal: V10AuthPrincipal | null) => {
      const clientId = crypto.randomUUID();
      const baseUrl = deriveBaseUrl(req);
      const meta: DuplexClientMeta = {
        id: clientId,
        ws,
        principal: upgradePrincipal && hasDuplexScope(upgradePrincipal) ? upgradePrincipal : null,
        roomId: 'default',
        connectedAt: Date.now(),
      };
      activeClients.set(clientId, meta);

      let authTimer: NodeJS.Timeout | null = null;
      if (meta.principal) {
        sendJson(ws, {
          type: 'auth:ok',
          clientId,
          authKind: meta.principal.authKind,
          sub: meta.principal.user.email,
          scopes: meta.principal.scopes,
          roomId: meta.roomId,
        });
        broadcastPresence(meta.principal.user.id, meta.roomId);
      } else {
        sendJson(ws, {
          type: 'auth:required',
          message: 'Odešlete zprávu {"type":"auth","token":"<JWT>"} do 5 sekund.',
        });
        authTimer = setTimeout(() => {
          if (!meta.principal) {
            sendJson(ws, { type: 'auth:error', error: 'Časový limit autentizace vypršel.' });
            ws.close(4001, 'Auth timeout');
          }
        }, 5000);
      }

      ws.on('message', async (raw) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
        } catch {
          sendJson(ws, { type: 'error', error: 'Neplatný JSON rámec.' });
          return;
        }

        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'auth') {
          const token = typeof msg.token === 'string' ? msg.token : '';
          const principal = resolveRawBearerPrincipal(token, false);
          if (!principal || !hasDuplexScope(principal)) {
            sendJson(ws, {
              type: 'auth:error',
              error: 'Neplatný JWT/interní token nebo chybí oprávnění duplex.',
            });
            ws.close(4003, 'Unauthorized');
            return;
          }
          if (authTimer) {
            clearTimeout(authTimer);
            authTimer = null;
          }
          const wasSameUserAuthed = Boolean(
            meta.principal && meta.principal.user.id === principal.user.id
          );
          meta.principal = principal;
          if (!wasSameUserAuthed) {
            recordDuplexEvent({
              userId: principal.user.id,
              roomId: meta.roomId,
              eventType: 'auth:ok',
              payload: { authKind: principal.authKind, clientId },
            });
          }
          sendJson(ws, {
            type: 'auth:ok',
            clientId,
            authKind: principal.authKind,
            sub: principal.user.email,
            scopes: principal.scopes,
            roomId: meta.roomId,
          });
          if (!wasSameUserAuthed) {
            broadcastPresence(principal.user.id, meta.roomId);
          }
          return;
        }

        if (!meta.principal) {
          sendJson(ws, {
            type: 'auth:error',
            error: 'Kanál není autentizován. Nejprve odešlete auth rámec.',
          });
          return;
        }

        const userId = meta.principal.user.id;

        if (type === 'ping') {
          const clientTs = typeof msg.ts === 'number' ? msg.ts : Date.now();
          const serverTs = Date.now();
          sendJson(ws, {
            type: 'pong',
            clientTs,
            serverTs,
            nonce: typeof msg.nonce === 'string' ? msg.nonce : undefined,
          });
          return;
        }

        if (type === 'room:join') {
          const nextRoom =
            typeof msg.roomId === 'string'
              ? msg.roomId.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 48) || 'default'
              : 'default';
          const prevRoom = meta.roomId;
          meta.roomId = nextRoom;
          broadcastPresence(userId, prevRoom);
          broadcastPresence(userId, nextRoom);
          sendJson(ws, { type: 'room:joined', roomId: nextRoom });
          return;
        }

        if (type === 'broadcast:event') {
          const text = String(msg.text ?? '').trim().slice(0, 1000);
          if (!text) return;
          const ev = recordDuplexEvent({
            userId,
            roomId: meta.roomId,
            eventType: 'broadcast:event',
            payload: { text, fromClientId: clientId },
          });
          for (const c of activeClients.values()) {
            if (c.principal?.user.id === userId && c.roomId === meta.roomId) {
              sendJson(c.ws, {
                type: 'broadcast:event',
                id: ev.id,
                roomId: meta.roomId,
                text,
                createdAt: ev.createdAt,
              });
            }
          }
          return;
        }

        if (type === 'router:prompt') {
          if (
            !meta.principal.scopes.includes('router') &&
            !meta.principal.scopes.includes('admin')
          ) {
            sendJson(ws, { type: 'error', error: 'Chybí oprávnění router.' });
            return;
          }
          const prompt = String(msg.prompt ?? '').trim().slice(0, 8000);
          const mode: ModelMode = ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(String(msg.mode))
            ? (msg.mode as ModelMode)
            : 'FAST';
          if (!prompt) {
            sendJson(ws, { type: 'error', error: 'Zadejte prompt.' });
            return;
          }
          const reqId = typeof msg.requestId === 'string' ? msg.requestId : crypto.randomUUID();
          const started = Date.now();
          const adapter = getAiAdapter(String(msg.provider ?? 'local-engine'));
          const gen = adapter.stream(prompt, mode);
          let accumulated = '';
          let doneRes = await gen.next();
          while (!doneRes.done) {
            accumulated += doneRes.value;
            sendJson(ws, {
              type: 'router:chunk',
              requestId: reqId,
              delta: doneRes.value,
            });
            doneRes = await gen.next();
          }
          const latencyMs = Date.now() - started;
          const ev = recordDuplexEvent({
            userId,
            roomId: meta.roomId,
            eventType: 'router:done',
            payload: { mode, provider: adapter.id, chars: accumulated.length },
            latencyMs,
          });
          sendJson(ws, {
            type: 'router:done',
            requestId: reqId,
            eventId: ev.id,
            provider: adapter.id,
            latencyMs,
            mode,
          });
          return;
        }

        if (type === 'mcp:call') {
          if (
            !meta.principal.scopes.includes('mcp') &&
            !meta.principal.scopes.includes('admin')
          ) {
            sendJson(ws, { type: 'error', error: 'Chybí oprávnění mcp.' });
            return;
          }
          const started = Date.now();
          const payload =
            msg.payload && typeof msg.payload === 'object'
              ? (msg.payload as Record<string, unknown>)
              : {};
          const result = await handleMcpJsonRpc({
            userId,
            baseUrl,
            payload,
          });
          const latencyMs = Date.now() - started;
          const ev = recordDuplexEvent({
            userId,
            roomId: meta.roomId,
            eventType: 'mcp:result',
            payload: { method: payload.method },
            latencyMs,
          });
          sendJson(ws, {
            type: 'mcp:result',
            eventId: ev.id,
            latencyMs,
            result,
          });
          return;
        }

        sendJson(ws, { type: 'error', error: `Neznámý typ WebSocket zprávy: ${type}` });
      });

      ws.on('close', () => {
        if (authTimer) clearTimeout(authTimer);
        activeClients.delete(clientId);
        if (meta.principal) {
          broadcastPresence(meta.principal.user.id, meta.roomId);
        }
      });
    }
  );
}
