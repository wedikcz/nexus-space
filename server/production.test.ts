import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db, getTodayDateString } from './db.ts';
import { dotStuffSmtpBody, sanitizeSmtpHeader } from './smtp.ts';
import {
  getUserRlPolicySnapshot,
  getUserRlRecommendation,
  recordUserRlFeedback,
  resetUserRlPolicy,
} from './rlThinkingService.ts';
import {
  exportUserWorkspaceBackup,
  importUserWorkspaceBackup,
  WORKSPACE_BACKUP_SCHEMA,
} from './workspaceService.ts';
import { deleteUserAccountById } from './auth.ts';

function seedTempUser(): { id: string; email: string } {
  const id = crypto.randomUUID();
  const email = `prod-test-${id.slice(0, 8)}@nexus-x.local`;
  db.prepare(
    'INSERT INTO users (id, email, created_at, plan, daily_quota, used_today, quota_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, email, new Date().toISOString(), 'Executive', 60, 0, getTodayDateString());
  return { id, email };
}

test('SMTP sanitizer strips CRLF injection and dot-stuffs body lines', () => {
  assert.equal(sanitizeSmtpHeader('Subject\r\nBcc: evil@attacker.tld'), 'Subject Bcc: evil@attacker.tld');
  assert.equal(dotStuffSmtpBody('line1\n.hidden\nline3'), 'line1\r\n..hidden\r\nline3');
});

test('RL-Thinking policy persists recommendations, feedback rewards, and resets cleanly', () => {
  const user = seedTempUser();
  try {
    const recBefore = getUserRlRecommendation({
      userId: user.id,
      prompt: 'Ahoj, jak se mas',
      mode: 'FAST',
    });
    assert.equal(recBefore.action.id, 'fast_local');

    const fb = recordUserRlFeedback({
      userId: user.id,
      source: 'unit-test',
      stateKey: 'FAST:simple',
      actionId: 'reflective_critique',
      reward: 1,
      note: 'Great answer',
    });
    assert.equal(fb.snapshot.totalEpisodes, 1);
    assert.equal(fb.snapshot.totalReward, 1);

    const loaded = getUserRlPolicySnapshot(user.id);
    assert.equal(loaded.recentEvents.length, 1);

    const reset = resetUserRlPolicy(user.id);
    assert.equal(reset.totalEpisodes, 0);
  } finally {
    deleteUserAccountById(user.id);
  }
});

test('Workspace backup exports without secrets, imports safely, and account deletion cascades', () => {
  const user = seedTempUser();
  const targetUser = seedTempUser();
  try {
    const threadId = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO threads (id, user_id, title, created_at, updated_at, last_message_preview) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(threadId, user.id, 'Backup Test Thread', now, now, 'Hello');
    db.prepare(
      'INSERT INTO messages (id, thread_id, user_id, role, content, model, tokens, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), threadId, user.id, 'user', 'Backup message body', 'local-engine', 5, '[]', now);

    // Seed an API token row to prove hashes are never exported
    db.prepare(
      'INSERT INTO api_tokens (id, user_id, name, token_prefix, token_hash, scopes_json, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), user.id, 'Secret Token', 'nx_abc1234', 'SENSITIVE_HASH_VALUE', '["read"]', Date.now() + 86400_000, now);

    const backup = exportUserWorkspaceBackup(user.id);
    assert.ok(backup);
    assert.equal(backup.schema, WORKSPACE_BACKUP_SCHEMA);
    const serialized = JSON.stringify(backup);
    assert.equal(serialized.includes('SENSITIVE_HASH_VALUE'), false);

    const imported = importUserWorkspaceBackup({
      userId: targetUser.id,
      payload: backup,
      mode: 'merge',
    });
    assert.equal(imported.threadsImported, 1);
    assert.equal(imported.messagesImported, 1);

    assert.equal(deleteUserAccountById(user.id), true);
    const remainingThreads = db
      .prepare('SELECT COUNT(*) as c FROM threads WHERE user_id = ?')
      .get(user.id) as { c: number };
    assert.equal(remainingThreads.c, 0);
  } finally {
    deleteUserAccountById(user.id);
    deleteUserAccountById(targetUser.id);
  }
});
