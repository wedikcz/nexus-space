import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db, getTodayDateString } from './db.ts';
import { deleteUserAccountById } from './auth.ts';
import {
  addOrUpdateWorkspaceMember,
  createApprovalRequest,
  createWorkspaceForUser,
  ensureDefaultWorkspaceForUser,
  listApprovalInbox,
  listUserWorkspaces,
  removeWorkspaceMember,
  resolveApprovalRequest,
  switchActiveWorkspace,
} from './rbacService.ts';
import {
  CURATED_OPEN_WEIGHT_CATALOG,
  DEFAULT_OPEN_WEIGHT_PARAMS,
  FRONTIER_SYSTEM_PROMPTS,
  getUserAiPreferences,
  sanitizeLocalAiBaseUrl,
  saveUserAiPreferences,
  validateModelTag,
} from './ollamaService.ts';
import {
  exportAuditLogsCsv,
  listAuditLogs,
  recordAuditLog,
  runLiveDiagnostics,
} from './auditDiagnosticsService.ts';

function seedTempUser(prefix: string): { id: string; email: string } {
  const id = crypto.randomUUID();
  const email = `${prefix}-${id.slice(0, 8)}@nexus-x.local`;
  db.prepare(
    'INSERT INTO users (id, email, created_at, plan, daily_quota, used_today, quota_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, email, new Date().toISOString(), 'Executive', 60, 0, getTodayDateString());
  return { id, email };
}

test('Multi-tenant workspaces, RBAC isolation, and T2/T4 approval rules work cleanly', () => {
  const owner = seedTempUser('owner');
  const operator = seedTempUser('operator');
  const viewer = seedTempUser('viewer');

  try {
    const defaultId = ensureDefaultWorkspaceForUser(owner.id, owner.email);
    assert.ok(defaultId.startsWith('ws_'));

    const teamWs = createWorkspaceForUser({
      userId: owner.id,
      email: owner.email,
      name: 'Bezpečnostní tým A',
      plan: 'Team',
    });
    assert.equal(teamWs.role, 'owner');

    const switchedRole = switchActiveWorkspace(owner.id, teamWs.id);
    assert.equal(switchedRole, 'owner');

    addOrUpdateWorkspaceMember({
      actorUserId: owner.id,
      actorEmail: owner.email,
      workspaceId: teamWs.id,
      memberEmail: operator.email,
      role: 'operator',
    });

    addOrUpdateWorkspaceMember({
      actorUserId: owner.id,
      actorEmail: owner.email,
      workspaceId: teamWs.id,
      memberEmail: viewer.email,
      role: 'viewer',
    });

    const viewerWorkspaces = listUserWorkspaces(viewer.id, viewer.email);
    assert.ok(viewerWorkspaces.some((w) => w.id === teamWs.id && w.role === 'viewer'));

    // Viewer cannot invite members
    assert.throws(() => {
      addOrUpdateWorkspaceMember({
        actorUserId: viewer.id,
        actorEmail: viewer.email,
        workspaceId: teamWs.id,
        memberEmail: 'extra@nexus-x.local',
        role: 'operator',
      });
    }, /admin nebo owner/);

    // Cannot remove the sole owner
    assert.throws(() => {
      removeWorkspaceMember({
        actorUserId: owner.id,
        workspaceId: teamWs.id,
        targetUserId: owner.id,
      });
    }, /Posledního vlastníka/);

    // Approval workflow T2 (operator allowed) vs T4 (requires admin/owner)
    const reqT2 = createApprovalRequest({
      workspaceId: teamWs.id,
      userId: operator.id,
      userEmail: operator.email,
      category: 'sandbox',
      title: 'Ověření TS modulu v sandboxu',
      target: 'snippet.ts',
      riskTier: 'T2',
    });
    const reqT4 = createApprovalRequest({
      workspaceId: teamWs.id,
      userId: operator.id,
      userEmail: operator.email,
      category: 'security',
      title: 'Produkční změna politiky',
      target: 'policy-bundle',
      riskTier: 'T4',
    });

    // Viewer cannot decide
    assert.throws(() => {
      resolveApprovalRequest({
        actorUserId: viewer.id,
        actorEmail: viewer.email,
        workspaceId: teamWs.id,
        requestId: reqT2.id,
        decision: 'approved',
      });
    }, /operator, admin nebo owner/);

    // Operator can decide T2, blocked on T4
    const approvedT2 = resolveApprovalRequest({
      actorUserId: operator.id,
      actorEmail: operator.email,
      workspaceId: teamWs.id,
      requestId: reqT2.id,
      decision: 'approved',
      note: 'Schváleno pro T2',
    });
    assert.equal(approvedT2.status, 'approved');

    assert.throws(() => {
      resolveApprovalRequest({
        actorUserId: operator.id,
        actorEmail: operator.email,
        workspaceId: teamWs.id,
        requestId: reqT4.id,
        decision: 'approved',
      });
    }, /Kritická úroveň T4/);

    // Owner approves T4
    const approvedT4 = resolveApprovalRequest({
      actorUserId: owner.id,
      actorEmail: owner.email,
      workspaceId: teamWs.id,
      requestId: reqT4.id,
      decision: 'approved',
    });
    assert.equal(approvedT4.status, 'approved');

    const inbox = listApprovalInbox(owner.id, teamWs.id);
    assert.ok(inbox.some((item) => item.id === reqT4.id && item.status === 'approved'));
  } finally {
    deleteUserAccountById(viewer.id);
    deleteUserAccountById(operator.id);
    deleteUserAccountById(owner.id);
  }
});

test('Ollama preferences persist cleanly and block SSRF metadata URLs', () => {
  const user = seedTempUser('ollama');
  try {
    assert.throws(() => {
      sanitizeLocalAiBaseUrl('http://169.254.169.254/latest/meta-data');
    }, /metadata/);

    assert.throws(() => {
      sanitizeLocalAiBaseUrl('ftp://127.0.0.1:11434');
    }, /http:\/\/ nebo https:\/\//);

    const saved = saveUserAiPreferences({
      userId: user.id,
      provider: 'self-hosted-http',
      baseUrl: 'http://127.0.0.1:11434/',
      model: 'qwen2.5-coder:7b',
    });
    assert.equal(saved.provider, 'self-hosted-http');
    assert.equal(saved.baseUrl, 'http://127.0.0.1:11434');
    assert.equal(saved.model, 'qwen2.5-coder:7b');

    const loaded = getUserAiPreferences(user.id);
    assert.equal(loaded.provider, 'self-hosted-http');
    assert.equal(loaded.model, 'qwen2.5-coder:7b');
  } finally {
    deleteUserAccountById(user.id);
  }
});

test('Ollama and HF.co open-weight model tag validation, curated catalog, and Frontier parameters work cleanly', () => {
  // Test validateModelTag
  const llama = validateModelTag('llama3.2');
  assert.equal(llama.sanitized, 'llama3.2');
  assert.equal(llama.isHuggingFace, false);

  const deepseek = validateModelTag('deepseek-r1:8b');
  assert.equal(deepseek.sanitized, 'deepseek-r1:8b');
  assert.equal(deepseek.isHuggingFace, false);

  const hf = validateModelTag('hf.co/bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF:Q4_K_M');
  assert.equal(hf.sanitized, 'hf.co/bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF:Q4_K_M');
  assert.equal(hf.isHuggingFace, true);

  const hfFlux = validateModelTag('hf.co/city96/FLUX.1-dev-gguf:Q4_0');
  assert.equal(hfFlux.sanitized, 'hf.co/city96/FLUX.1-dev-gguf:Q4_0');
  assert.equal(hfFlux.isHuggingFace, true);

  // Reject malicious tags
  assert.equal(validateModelTag('../malicious/model').valid, false);
  assert.equal(validateModelTag('model; rm -rf /').valid, false);
  assert.equal(validateModelTag('').valid, false);

  // Curated catalog has vetted Frontier models
  assert.ok(CURATED_OPEN_WEIGHT_CATALOG.length >= 8);
  const hfModels = CURATED_OPEN_WEIGHT_CATALOG.filter((m) => m.provider === 'hugging-face');
  assert.ok(hfModels.length >= 2);
  for (const model of CURATED_OPEN_WEIGHT_CATALOG) {
    assert.ok(model.pullTag);
    assert.ok(model.name);
    assert.ok(model.category);
    assert.ok(model.recommendedContext >= 4096);
  }

  // Frontier system prompts exist and cover deep-thinker, coder, security-auditor
  assert.ok(FRONTIER_SYSTEM_PROMPTS['deep-thinker']);
  assert.ok(FRONTIER_SYSTEM_PROMPTS['coder']);
  assert.ok(FRONTIER_SYSTEM_PROMPTS['security-auditor']);

  // Parameters clamping & persistence
  const user = seedTempUser('ollama-hf');
  try {
    const saved = saveUserAiPreferences({
      userId: user.id,
      provider: 'self-hosted-http',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M',
      parameters: {
        contextWindow: 9999999, // Should clamp to 131072
        temperature: -5, // Should clamp to 0.0
        topP: 2.5, // Should clamp to 1.0
        topK: -10, // Should clamp to 1
        repeatPenalty: 5.0, // Should clamp to 1.5
        reasoningMode: 'cot',
        systemRole: 'deep-thinker',
      },
    });

    assert.equal(saved.model, 'hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M');
    assert.equal(saved.parameters.contextWindow, 131072);
    assert.equal(saved.parameters.temperature, 0.0);
    assert.equal(saved.parameters.topP, 1.0);
    assert.equal(saved.parameters.topK, 1);
    assert.equal(saved.parameters.repeatPenalty, 1.5);
    assert.equal(saved.parameters.reasoningMode, 'cot');
    assert.equal(saved.parameters.systemRole, 'deep-thinker');

    const retrieved = getUserAiPreferences(user.id);
    assert.equal(retrieved.model, 'hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M');
    assert.equal(retrieved.parameters.contextWindow, 131072);
    assert.equal(retrieved.parameters.reasoningMode, 'cot');
  } finally {
    deleteUserAccountById(user.id);
  }
});

test('Security audit log records entries, neutralizes CSV formulas, and runs live diagnostics', async () => {
  const user = seedTempUser('audit');
  try {
    const entry = recordAuditLog({
      userId: user.id,
      actorEmail: user.email,
      category: 'rbac',
      action: 'member.update',
      target: 'test-ws',
      outcome: 'ok',
      detail: '=cmd|calc!A0',
    });
    assert.ok(entry.id.startsWith('aud_'));

    const logs = listAuditLogs({
      userId: user.id,
      category: 'rbac',
      search: 'member.update',
    });
    assert.ok(logs.length >= 1);

    const csv = exportAuditLogsCsv(logs);
    assert.ok(csv.includes("'=cmd|calc!A0"));

    const report = await runLiveDiagnostics(user.id);
    assert.equal(report.subsystems.length, 4);
    const sqlite = report.subsystems.find((s) => s.id === 'sqlite');
    const jwt = report.subsystems.find((s) => s.id === 'jwt');
    const ws = report.subsystems.find((s) => s.id === 'websocket');
    assert.equal(sqlite?.status, 'healthy');
    assert.equal(jwt?.status, 'healthy');
    assert.equal(ws?.status, 'healthy');
  } finally {
    deleteUserAccountById(user.id);
  }
});
