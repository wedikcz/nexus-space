import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db, getTodayDateString } from './db.ts';
import {
  createWorkspaceDocument,
  deleteWorkspaceDocument,
  getUserTelemetrySnapshot,
  inspectCodeForSandboxStaticViolations,
  NodePermissionSandboxRunner,
  retrieveRelevantChunks,
  scoreChunkLexically,
  splitIntoGroundedChunks,
  SqliteAgentTaskQueue,
} from './agentService.ts';
import { HARD_SANDBOX_CEILING } from '../src/domain/agentCore.ts';
import {
  computeManifestSha256,
  getAgentDownloadPackage,
  listRegistryAgentsForUser,
  pullAgentFromRegistry,
  removeInstalledAgent,
  updateInstalledAgentSettings,
} from './agentRegistryService.ts';
import { findCatalogAgent } from '../src/domain/agentRegistry.ts';

test('splitIntoGroundedChunks and lexical scoring produce grounded citations', () => {
  const doc = [
    'První sekce definuje retenční lhůtu záloh na 90 dní v šifrovaném úložišti.',
    'Druhá sekce popisuje správu WireGuard klíčů výhradně na straně klienta.',
    'Třetí sekce zavádí pravidlo čtyř očí pro nasazení nových politik.',
  ].join('\n\n');

  const chunks = splitIntoGroundedChunks(doc, 95, 20);
  assert.ok(chunks.length >= 2);
  const topScore = scoreChunkLexically('retenční lhůta záloh', chunks[0], 'Zálohy');
  const lowScore = scoreChunkLexically('retenční lhůta záloh', chunks[chunks.length - 1], 'Politika');
  assert.ok(topScore > lowScore);
});

test('inspectCodeForSandboxStaticViolations blocks network and breakout primitives', () => {
  const safe = inspectCodeForSandboxStaticViolations('const total = [1,2,3].reduce((a,b)=>a+b,0); console.log(total);');
  assert.equal(safe.length, 0);

  const fetchHit = inspectCodeForSandboxStaticViolations('await fetch("https://example.com")');
  assert.ok(fetchHit.length >= 1);

  const fsOrProcHit = inspectCodeForSandboxStaticViolations('console.log(process.env.GEMINI_API_KEY);');
  assert.ok(fsOrProcHit.length >= 1);
});

test('NodePermissionSandboxRunner executes valid TypeScript and blocks fs access via --permission', async () => {
  const runner = new NodePermissionSandboxRunner();

  const okRes = await runner.execute({
    executionId: 'test-ok',
    taskId: 't-1',
    userId: 'u-1',
    language: 'typescript',
    code: 'const sum = (a: number, b: number): number => a + b;\nconsole.log("SUM=" + sum(20, 22));',
    files: {},
    resourceLimits: HARD_SANDBOX_CEILING,
    networkPolicy: 'deny_all',
    approvedByHuman: true,
  });
  assert.equal(okRes.exitCode, 0);
  assert.equal(okRes.stdout.trim(), 'SUM=42');

  const deniedUnapproved = await runner.execute({
    executionId: 'test-unapproved',
    taskId: 't-1',
    userId: 'u-1',
    language: 'typescript',
    code: 'console.log(1);',
    files: {},
    resourceLimits: HARD_SANDBOX_CEILING,
    networkPolicy: 'deny_all',
    approvedByHuman: false,
  });
  assert.equal(deniedUnapproved.exitCode, 126);
  assert.ok(deniedUnapproved.policyViolations.length >= 1);

  const blockedFs = await runner.execute({
    executionId: 'test-fs-deny',
    taskId: 't-1',
    userId: 'u-1',
    language: 'typescript',
    code: 'import fs from "node:fs"; console.log(fs.readFileSync("/etc/passwd", "utf8"));',
    files: {},
    resourceLimits: HARD_SANDBOX_CEILING,
    networkPolicy: 'deny_all',
    approvedByHuman: true,
  });
  assert.notEqual(blockedFs.exitCode, 0);
  assert.match(blockedFs.stderr, /ERR_ACCESS_DENIED|permission/i);
});

test('SQLite Knowledge Base retrieval, AgentTaskQueue, and Telemetry aggregation', async () => {
  const testUserId = `test_user_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO users (id, email, created_at, plan, daily_quota, used_today, quota_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(testUserId, `${testUserId}@example.local`, now, 'Executive', 60, 2, getTodayDateString());

  try {
    const doc = createWorkspaceDocument({
      userId: testUserId,
      title: 'Interní směrnice VLAN',
      mimeType: 'text/markdown',
      contentText: 'Kamery IoT musí být vždy v izolované VLAN 40 bez přístupu k produkčním serverům.',
    });
    assert.ok(doc.chunkCount >= 1);

    const hits = retrieveRelevantChunks(testUserId, 'VLAN kamery izolace', [doc.id], 3);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].docId, doc.id);

    db.prepare(
      'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      testUserId,
      null,
      'gemini-4-hydrogen',
      'REASONING',
      480,
      150,
      320,
      'completed',
      '[]',
      '[]',
      now
    );

    const queue = new SqliteAgentTaskQueue();
    const task = await queue.enqueue({
      id: `agt_${crypto.randomUUID().slice(0, 8)}`,
      workspaceId: `ws_${testUserId}`,
      userId: testUserId,
      threadId: 'pipeline-agent',
      goal: 'Ověř izolaci VLAN',
      priority: 'normal',
      mode: 'DOCS',
      autonomyLevel: 'human_approved',
      maxBudgetTokens: 12000,
      timeoutMs: 30000,
      contextDocIds: [doc.id],
      idempotencyKey: `idem_${crypto.randomUUID()}`,
    });
    assert.equal(task.id.startsWith('agt_'), true);

    const telemetry = await getUserTelemetrySnapshot({
      userId: testUserId,
      dailyQuota: 60,
      usedToday: 2,
      range: 'all',
      modeFilter: 'ALL',
    });
    assert.equal(telemetry.latency.count, 1);
    assert.equal(telemetry.latency.p95Ms, 480);
    assert.equal(telemetry.tokens.totalTokens, 470);
    assert.equal(telemetry.system.workspaceDocsCount, 1);
    assert.equal(telemetry.system.queueMetrics.queued, 1);

    const cancelled = await queue.cancel(task.id, testUserId);
    assert.equal(cancelled, true);

    const removed = deleteWorkspaceDocument(testUserId, doc.id);
    assert.equal(removed, true);
  } finally {
    db.prepare('DELETE FROM users WHERE id = ?').run(testUserId);
  }
});

test('SQLite Agent Registry pull, checksum verification, settings update, download, and uninstall', () => {
  const testUserId = `test_reg_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO users (id, email, created_at, plan, daily_quota, used_today, quota_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(testUserId, `${testUserId}@example.local`, now, 'Executive', 60, 0, getTodayDateString());

  try {
    const initial = listRegistryAgentsForUser(testUserId);
    assert.ok(initial.length >= 6);
    assert.equal(initial.every((a) => !a.installed), true);

    const pulled = pullAgentFromRegistry(testUserId, 'nexus-code-synth');
    const catalog = findCatalogAgent('nexus-code-synth')!;
    const expectedSha = computeManifestSha256(catalog);
    assert.equal(pulled.installed, true);
    assert.equal(pulled.status, 'installed');
    assert.equal(pulled.checksumSha256, expectedSha);

    const updated = updateInstalledAgentSettings({
      userId: testUserId,
      agentId: 'nexus-code-synth',
      status: 'disabled',
      customSystemNotes: 'Používat striktní TypeScript typy.',
    });
    assert.equal(updated.status, 'disabled');
    assert.equal(updated.customSystemNotes, 'Používat striktní TypeScript typy.');

    const pkg = getAgentDownloadPackage(testUserId, 'nexus-code-synth');
    assert.ok(pkg);
    assert.equal(pkg.filename, `nexus-code-synth-${catalog.version}.agent.json`);
    assert.equal(pkg.sha256, expectedSha);
    assert.equal(getAgentDownloadPackage(testUserId, '../evil'), null);

    assert.equal(removeInstalledAgent(testUserId, 'nexus-code-synth'), true);
    const afterRemove = listRegistryAgentsForUser(testUserId).find((a) => a.id === 'nexus-code-synth');
    assert.equal(afterRemove?.installed, false);
  } finally {
    db.prepare('DELETE FROM users WHERE id = ?').run(testUserId);
  }
});
