import crypto from 'node:crypto';
import { db } from './db.ts';
import { createInitialRlQTable, sanitizeRlQTable } from '../src/domain/rlThinking.ts';

export const WORKSPACE_BACKUP_SCHEMA = 'nexus-workspace-backup/v1';

export interface WorkspaceBackupPayload {
  schema: typeof WORKSPACE_BACKUP_SCHEMA;
  exportedAt: string;
  userSummary: {
    email: string;
    plan: string;
  };
  data: {
    threads: Array<Record<string, unknown>>;
    messages: Array<Record<string, unknown>>;
    workspaceDocs: Array<Record<string, unknown>>;
    studioProjects: Array<Record<string, unknown>>;
    researchSessions: Array<Record<string, unknown>>;
    installedAgents: Array<Record<string, unknown>>;
    agentExecutions: Array<Record<string, unknown>>;
    rlPolicyState: Record<string, unknown> | null;
    apiTokenMetadata: Array<Record<string, unknown>>;
  };
}

export function exportUserWorkspaceBackup(userId: string): WorkspaceBackupPayload | null {
  const user = db
    .prepare('SELECT email, plan FROM users WHERE id = ?')
    .get(userId) as { email: string; plan: string } | undefined;
  if (!user) return null;

  const threads = db
    .prepare(
      'SELECT id, title, created_at, updated_at, last_message_preview FROM threads WHERE user_id = ? ORDER BY updated_at DESC LIMIT 200'
    )
    .all(userId) as Array<Record<string, unknown>>;

  const messages = db
    .prepare(
      'SELECT id, thread_id, role, content, model, tokens, attachments_json, created_at FROM messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 2000'
    )
    .all(userId) as Array<Record<string, unknown>>;

  const workspaceDocs = db
    .prepare(
      'SELECT id, title, mime_type, size_bytes, content_text, created_at FROM workspace_docs WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
    )
    .all(userId) as Array<Record<string, unknown>>;

  const studioProjects = db
    .prepare(
      'SELECT id, kind, title, payload_json, created_at, updated_at FROM studio_projects WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100'
    )
    .all(userId) as Array<Record<string, unknown>>;

  const researchSessions = db
    .prepare(
      'SELECT id, query, sources_json, synthesis, created_at FROM research_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
    )
    .all(userId) as Array<Record<string, unknown>>;

  const installedAgents = db
    .prepare(
      'SELECT agent_id, version, checksum_sha256, manifest_json, status, custom_system_notes, run_count, last_run_at, installed_at, updated_at FROM installed_agents WHERE user_id = ?'
    )
    .all(userId) as Array<Record<string, unknown>>;

  const agentExecutions = db
    .prepare(
      'SELECT id, agent_id, agent_name, mode, autonomy_level, prompt, draft_output, critique_output, final_output, code_artifact, status, model, latency_ms, input_tokens, output_tokens, used_reflection, created_at FROM agent_executions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
    )
    .all(userId) as Array<Record<string, unknown>>;

  const rlRow = db
    .prepare(
      'SELECT q_table_json, total_episodes, total_reward, exploration_rate, updated_at FROM rl_policy_state WHERE user_id = ?'
    )
    .get(userId) as Record<string, unknown> | undefined;

  // Export non-secret metadata only (never token_hash or raw tokens)
  const apiTokenMetadata = db
    .prepare(
      'SELECT id, name, token_prefix, scopes_json, expires_at, revoked_at, created_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
    )
    .all(userId) as Array<Record<string, unknown>>;

  return {
    schema: WORKSPACE_BACKUP_SCHEMA,
    exportedAt: new Date().toISOString(),
    userSummary: { email: user.email, plan: user.plan },
    data: {
      threads,
      messages,
      workspaceDocs,
      studioProjects,
      researchSessions,
      installedAgents,
      agentExecutions,
      rlPolicyState: rlRow || null,
      apiTokenMetadata,
    },
  };
}

export function importUserWorkspaceBackup(params: {
  userId: string;
  payload: unknown;
  mode: 'merge' | 'replace';
}): {
  threadsImported: number;
  messagesImported: number;
  docsImported: number;
  projectsImported: number;
  agentsImported: number;
} {
  if (!params.payload || typeof params.payload !== 'object') {
    throw new Error('Neplatný formát zálohy (očekáván JSON objekt).');
  }
  const obj = params.payload as Record<string, unknown>;
  if (obj.schema !== WORKSPACE_BACKUP_SCHEMA) {
    throw new Error(`Nepodporované schéma zálohy. Očekáváno ${WORKSPACE_BACKUP_SCHEMA}.`);
  }
  if (!obj.data || typeof obj.data !== 'object') {
    throw new Error('Záloha postrádá sekci data.');
  }

  const data = obj.data as Record<string, unknown>;
  const rawThreads = Array.isArray(data.threads) ? data.threads.slice(0, 200) : [];
  const rawMessages = Array.isArray(data.messages) ? data.messages.slice(0, 2000) : [];
  const rawDocs = Array.isArray(data.workspaceDocs) ? data.workspaceDocs.slice(0, 100) : [];
  const rawProjects = Array.isArray(data.studioProjects) ? data.studioProjects.slice(0, 100) : [];
  const rawAgents = Array.isArray(data.installedAgents) ? data.installedAgents.slice(0, 30) : [];

  const now = new Date().toISOString();
  let threadsImported = 0;
  let messagesImported = 0;
  let docsImported = 0;
  let projectsImported = 0;
  let agentsImported = 0;

  db.exec('BEGIN IMMEDIATE;');
  try {
    if (params.mode === 'replace') {
      db.prepare('DELETE FROM messages WHERE user_id = ?').run(params.userId);
      db.prepare('DELETE FROM threads WHERE user_id = ?').run(params.userId);
      db.prepare('DELETE FROM doc_chunks WHERE user_id = ?').run(params.userId);
      db.prepare('DELETE FROM workspace_docs WHERE user_id = ?').run(params.userId);
      db.prepare('DELETE FROM studio_projects WHERE user_id = ?').run(params.userId);
    }

    const threadIdMap = new Map<string, string>();
    for (const item of rawThreads) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Record<string, unknown>;
      const origId = typeof t.id === 'string' && t.id.trim() ? t.id.trim() : crypto.randomUUID();
      const targetId = params.mode === 'merge' ? crypto.randomUUID() : `${params.userId.slice(0, 8)}-${origId}`;
      threadIdMap.set(origId, targetId);
      const title = String(t.title || 'Obnovená konverzace').slice(0, 120);
      const createdAt = typeof t.created_at === 'string' ? t.created_at : now;
      const updatedAt = typeof t.updated_at === 'string' ? t.updated_at : now;
      const preview = String(t.last_message_preview || '').slice(0, 120);
      db.prepare(
        `INSERT OR REPLACE INTO threads (id, user_id, title, created_at, updated_at, last_message_preview)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(targetId, params.userId, title, createdAt, updatedAt, preview);
      threadsImported++;
    }

    for (const item of rawMessages) {
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      const origThread = typeof m.thread_id === 'string' ? m.thread_id : '';
      const mappedThread = threadIdMap.get(origThread);
      if (!mappedThread) continue;
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      const content = String(m.content || '').slice(0, 32_000);
      if (!content) continue;
      db.prepare(
        `INSERT INTO messages (id, thread_id, user_id, role, content, model, tokens, attachments_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        mappedThread,
        params.userId,
        role,
        content,
        typeof m.model === 'string' ? m.model.slice(0, 80) : null,
        Math.max(0, Number(m.tokens) || 0),
        '[]',
        typeof m.created_at === 'string' ? m.created_at : now
      );
      messagesImported++;
    }

    for (const item of rawDocs) {
      if (!item || typeof item !== 'object') continue;
      const d = item as Record<string, unknown>;
      const title = String(d.title || 'Obnovený dokument').slice(0, 160);
      const contentText = String(d.content_text || '').slice(0, 300_000);
      if (!contentText.trim()) continue;
      const docId = crypto.randomUUID();
      const mimeType =
        typeof d.mime_type === 'string' &&
        ['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(d.mime_type)
          ? d.mime_type
          : 'text/plain';
      db.prepare(
        `INSERT INTO workspace_docs (id, user_id, title, mime_type, size_bytes, content_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        docId,
        params.userId,
        title,
        mimeType,
        Buffer.byteLength(contentText, 'utf8'),
        contentText,
        typeof d.created_at === 'string' ? d.created_at : now
      );
      db.prepare(
        `INSERT INTO doc_chunks (id, doc_id, user_id, chunk_index, content, tokens, created_at)
         VALUES (?, ?, ?, 0, ?, ?, ?)`
      ).run(crypto.randomUUID(), docId, params.userId, contentText.slice(0, 1200), Math.ceil(contentText.length / 4), now);
      docsImported++;
    }

    for (const item of rawProjects) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Record<string, unknown>;
      const kind = String(p.kind || 'script').slice(0, 40);
      const title = String(p.title || 'Obnovený projekt').slice(0, 120);
      const payloadJson = typeof p.payload_json === 'string' ? p.payload_json.slice(0, 100_000) : '{}';
      db.prepare(
        `INSERT INTO studio_projects (id, user_id, kind, title, payload_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(crypto.randomUUID(), params.userId, kind, title, payloadJson, now, now);
      projectsImported++;
    }

    for (const item of rawAgents) {
      if (!item || typeof item !== 'object') continue;
      const a = item as Record<string, unknown>;
      const agentId = typeof a.agent_id === 'string' ? a.agent_id.trim() : '';
      if (!/^[a-z0-9][a-z0-9-]{2,48}$/.test(agentId)) continue;
      db.prepare(
        `INSERT INTO installed_agents (
          user_id, agent_id, version, checksum_sha256, manifest_json, status,
          custom_system_notes, run_count, last_run_at, installed_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, agent_id) DO UPDATE SET
          custom_system_notes = excluded.custom_system_notes,
          status = excluded.status,
          updated_at = excluded.updated_at`
      ).run(
        params.userId,
        agentId,
        String(a.version || '1.0.0').slice(0, 24),
        String(a.checksum_sha256 || '').slice(0, 64),
        typeof a.manifest_json === 'string' ? a.manifest_json.slice(0, 32_000) : '{}',
        a.status === 'disabled' ? 'disabled' : 'installed',
        String(a.custom_system_notes || '').slice(0, 1200),
        Math.max(0, Number(a.run_count) || 0),
        typeof a.last_run_at === 'string' ? a.last_run_at : null,
        typeof a.installed_at === 'string' ? a.installed_at : now,
        now
      );
      agentsImported++;
    }

    if (data.rlPolicyState && typeof data.rlPolicyState === 'object') {
      const rl = data.rlPolicyState as Record<string, unknown>;
      let table = createInitialRlQTable();
      if (typeof rl.q_table_json === 'string') {
        try {
          table = sanitizeRlQTable(JSON.parse(rl.q_table_json));
        } catch {
          table = createInitialRlQTable();
        }
      }
      db.prepare(
        `INSERT INTO rl_policy_state (user_id, q_table_json, total_episodes, total_reward, exploration_rate, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           q_table_json = excluded.q_table_json,
           total_episodes = excluded.total_episodes,
           total_reward = excluded.total_reward,
           exploration_rate = excluded.exploration_rate,
           updated_at = excluded.updated_at`
      ).run(
        params.userId,
        JSON.stringify(table),
        Math.max(0, Number(rl.total_episodes) || 0),
        Number(rl.total_reward) || 0,
        Math.max(0.03, Math.min(0.5, Number(rl.exploration_rate) || 0.12)),
        now
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return {
    threadsImported,
    messagesImported,
    docsImported,
    projectsImported,
    agentsImported,
  };
}
