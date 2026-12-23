import crypto from 'node:crypto';
import { db } from './db.ts';

export type WorkspaceRole = 'owner' | 'admin' | 'operator' | 'viewer';
export type ApprovalRiskTier = 'T1' | 'T2' | 'T3' | 'T4';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  operator: 2,
  admin: 3,
  owner: 4,
};

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  plan: string;
  ownerUserId: string;
  role: WorkspaceRole;
  memberCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface WorkspaceMemberDto {
  workspaceId: string;
  userId: string;
  email: string;
  role: WorkspaceRole;
  invitedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalRequestDto {
  id: string;
  workspaceId: string;
  source: 'governance' | 'agent_task';
  category: string;
  title: string;
  target: string;
  riskTier: ApprovalRiskTier;
  status: ApprovalStatus;
  requestedByEmail: string;
  decisionNote: string;
  decidedByEmail: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export function normalizeWorkspaceRole(raw: unknown): WorkspaceRole {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'owner' || val === 'admin' || val === 'operator' || val === 'viewer') {
    return val;
  }
  return 'viewer';
}

export function hasMinimumWorkspaceRole(
  role: WorkspaceRole | null | undefined,
  minimum: WorkspaceRole
): boolean {
  if (!role) return false;
  return WORKSPACE_ROLE_RANK[role] >= WORKSPACE_ROLE_RANK[minimum];
}

function slugifyWorkspaceName(name: string): string {
  const clean = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean || 'workspace';
}

export function ensureDefaultWorkspaceForUser(userId: string, email: string): string {
  const existingMembership = db
    .prepare(
      `SELECT wm.workspace_id
       FROM workspace_memberships wm
       JOIN workspaces w ON w.id = wm.workspace_id
       WHERE wm.user_id = ?
       ORDER BY wm.created_at ASC
       LIMIT 1`
    )
    .get(userId) as { workspace_id: string } | undefined;

  if (existingMembership) {
    const activeRow = db
      .prepare('SELECT active_workspace_id FROM workspace_active_state WHERE user_id = ?')
      .get(userId) as { active_workspace_id: string } | undefined;
    if (!activeRow) {
      db.prepare(
        'INSERT OR REPLACE INTO workspace_active_state (user_id, active_workspace_id, updated_at) VALUES (?, ?, ?)'
      ).run(userId, existingMembership.workspace_id, new Date().toISOString());
      return existingMembership.workspace_id;
    }
    return activeRow.active_workspace_id;
  }

  const now = new Date().toISOString();
  const wsId = `ws_${crypto.randomUUID().slice(0, 10)}`;
  const localName = email.split('@')[0] || 'Osobní';
  const wsName = `Prostor · ${localName.slice(0, 32)}`;
  const slug = `${slugifyWorkspaceName(localName)}-${wsId.slice(-4)}`;

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(
      `INSERT INTO workspaces (id, name, slug, owner_user_id, plan, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'Executive', ?, ?)`
    ).run(wsId, wsName, slug, userId, now, now);

    db.prepare(
      `INSERT INTO workspace_memberships (workspace_id, user_id, email, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', NULL, ?, ?)`
    ).run(wsId, userId, email.toLowerCase(), now, now);

    db.prepare(
      `INSERT OR REPLACE INTO workspace_active_state (user_id, active_workspace_id, updated_at)
       VALUES (?, ?, ?)`
    ).run(userId, wsId, now);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return wsId;
}

export function getActiveWorkspaceForUser(userId: string, email: string): WorkspaceSummary {
  const fallbackId = ensureDefaultWorkspaceForUser(userId, email);
  const stateRow = db
    .prepare('SELECT active_workspace_id FROM workspace_active_state WHERE user_id = ?')
    .get(userId) as { active_workspace_id: string } | undefined;

  const targetId = stateRow?.active_workspace_id || fallbackId;
  const list = listUserWorkspaces(userId, email);
  const found = list.find((w) => w.id === targetId);
  if (found) return found;
  return list[0];
}

export function listUserWorkspaces(userId: string, email: string): WorkspaceSummary[] {
  ensureDefaultWorkspaceForUser(userId, email);
  const activeRow = db
    .prepare('SELECT active_workspace_id FROM workspace_active_state WHERE user_id = ?')
    .get(userId) as { active_workspace_id: string } | undefined;
  const activeId = activeRow?.active_workspace_id || '';

  const rows = db
    .prepare(
      `SELECT w.id, w.name, w.slug, w.owner_user_id, w.plan, w.created_at, wm.role,
              (SELECT COUNT(*) FROM workspace_memberships wm2 WHERE wm2.workspace_id = w.id) AS member_count
       FROM workspaces w
       JOIN workspace_memberships wm ON wm.workspace_id = w.id
       WHERE wm.user_id = ?
       ORDER BY w.created_at ASC`
    )
    .all(userId) as Array<{
    id: string;
    name: string;
    slug: string;
    owner_user_id: string;
    plan: string;
    created_at: string;
    role: WorkspaceRole;
    member_count: number;
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    plan: r.plan,
    ownerUserId: r.owner_user_id,
    role: normalizeWorkspaceRole(r.role),
    memberCount: r.member_count,
    isActive: r.id === activeId,
    createdAt: r.created_at,
  }));
}

export function createWorkspaceForUser(params: {
  userId: string;
  email: string;
  name: string;
  plan?: string;
}): WorkspaceSummary {
  const cleanName = params.name.trim().slice(0, 64);
  if (cleanName.length < 2) {
    throw new Error('Název pracovního prostoru musí mít alespoň 2 znaky.');
  }
  const now = new Date().toISOString();
  const wsId = `ws_${crypto.randomUUID().slice(0, 10)}`;
  const slug = `${slugifyWorkspaceName(cleanName)}-${wsId.slice(-4)}`;
  const plan = params.plan?.trim().slice(0, 24) || 'Team';

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(
      `INSERT INTO workspaces (id, name, slug, owner_user_id, plan, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(wsId, cleanName, slug, params.userId, plan, now, now);

    db.prepare(
      `INSERT INTO workspace_memberships (workspace_id, user_id, email, role, invited_by, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', NULL, ?, ?)`
    ).run(wsId, params.userId, params.email.toLowerCase(), now, now);

    db.prepare(
      `INSERT OR REPLACE INTO workspace_active_state (user_id, active_workspace_id, updated_at)
       VALUES (?, ?, ?)`
    ).run(params.userId, wsId, now);

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return {
    id: wsId,
    name: cleanName,
    slug,
    plan,
    ownerUserId: params.userId,
    role: 'owner',
    memberCount: 1,
    isActive: true,
    createdAt: now,
  };
}

export function switchActiveWorkspace(userId: string, workspaceId: string): WorkspaceRole {
  const membership = db
    .prepare('SELECT role FROM workspace_memberships WHERE workspace_id = ? AND user_id = ?')
    .get(workspaceId, userId) as { role: WorkspaceRole } | undefined;
  if (!membership) {
    throw new Error('K tomuto pracovnímu prostoru nemáte přístup.');
  }
  db.prepare(
    'INSERT OR REPLACE INTO workspace_active_state (user_id, active_workspace_id, updated_at) VALUES (?, ?, ?)'
  ).run(userId, workspaceId, new Date().toISOString());
  return normalizeWorkspaceRole(membership.role);
}

export function getMemberRoleInWorkspace(
  workspaceId: string,
  userId: string
): WorkspaceRole | null {
  const row = db
    .prepare('SELECT role FROM workspace_memberships WHERE workspace_id = ? AND user_id = ?')
    .get(workspaceId, userId) as { role: WorkspaceRole } | undefined;
  return row ? normalizeWorkspaceRole(row.role) : null;
}

export function listWorkspaceMembers(
  actorUserId: string,
  workspaceId: string
): WorkspaceMemberDto[] {
  const role = getMemberRoleInWorkspace(workspaceId, actorUserId);
  if (!role) {
    throw new Error('K tomuto pracovnímu prostoru nemáte přístup.');
  }

  const rows = db
    .prepare(
      `SELECT workspace_id, user_id, email, role, invited_by, created_at, updated_at
       FROM workspace_memberships
       WHERE workspace_id = ?
       ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'operator' THEN 2 ELSE 3 END, created_at ASC`
    )
    .all(workspaceId) as Array<{
    workspace_id: string;
    user_id: string;
    email: string;
    role: WorkspaceRole;
    invited_by: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((r) => ({
    workspaceId: r.workspace_id,
    userId: r.user_id,
    email: r.email,
    role: normalizeWorkspaceRole(r.role),
    invitedBy: r.invited_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export function addOrUpdateWorkspaceMember(params: {
  actorUserId: string;
  actorEmail: string;
  workspaceId: string;
  memberEmail: string;
  role: WorkspaceRole;
}): WorkspaceMemberDto {
  const actorRole = getMemberRoleInWorkspace(params.workspaceId, params.actorUserId);
  if (!hasMinimumWorkspaceRole(actorRole, 'admin')) {
    throw new Error('Správa členů a rolí vyžaduje oprávnění admin nebo owner.');
  }

  const cleanEmail = params.memberEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error('Zadejte platný e-mail člena.');
  }

  const nextRole = normalizeWorkspaceRole(params.role);
  if (nextRole === 'owner' && actorRole !== 'owner') {
    throw new Error('Roli owner může přidělit pouze stávající owner pracovního prostoru.');
  }

  const existingUser = db
    .prepare('SELECT id, email FROM users WHERE email = ?')
    .get(cleanEmail) as { id: string; email: string } | undefined;

  const targetUserId =
    existingUser?.id ||
    `invited_${crypto.createHash('sha256').update(cleanEmail).digest('hex').slice(0, 12)}`;

  const now = new Date().toISOString();
  const existingMembership = db
    .prepare(
      'SELECT role, created_at FROM workspace_memberships WHERE workspace_id = ? AND (user_id = ? OR email = ?)'
    )
    .get(params.workspaceId, targetUserId, cleanEmail) as
    | { role: WorkspaceRole; created_at: string }
    | undefined;

  if (existingMembership?.role === 'owner' && nextRole !== 'owner') {
    const ownerCountRow = db
      .prepare("SELECT COUNT(*) as cnt FROM workspace_memberships WHERE workspace_id = ? AND role = 'owner'")
      .get(params.workspaceId) as { cnt: number };
    if (ownerCountRow.cnt <= 1) {
      throw new Error('Pracovní prostor musí mít alespoň jednoho vlastníka (owner).');
    }
  }

  db.prepare(
    `INSERT OR REPLACE INTO workspace_memberships (workspace_id, user_id, email, role, invited_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.workspaceId,
    targetUserId,
    cleanEmail,
    nextRole,
    params.actorEmail,
    existingMembership?.created_at || now,
    now
  );

  return {
    workspaceId: params.workspaceId,
    userId: targetUserId,
    email: cleanEmail,
    role: nextRole,
    invitedBy: params.actorEmail,
    createdAt: existingMembership?.created_at || now,
    updatedAt: now,
  };
}

export function removeWorkspaceMember(params: {
  actorUserId: string;
  workspaceId: string;
  targetUserId: string;
}): void {
  const actorRole = getMemberRoleInWorkspace(params.workspaceId, params.actorUserId);
  if (!hasMinimumWorkspaceRole(actorRole, 'admin')) {
    throw new Error('Odebrání člena vyžaduje oprávnění admin nebo owner.');
  }

  const target = db
    .prepare('SELECT role FROM workspace_memberships WHERE workspace_id = ? AND user_id = ?')
    .get(params.workspaceId, params.targetUserId) as { role: WorkspaceRole } | undefined;

  if (!target) {
    throw new Error('Člen nebyl v pracovním prostoru nalezen.');
  }
  if (target.role === 'owner') {
    const ownerCountRow = db
      .prepare("SELECT COUNT(*) as cnt FROM workspace_memberships WHERE workspace_id = ? AND role = 'owner'")
      .get(params.workspaceId) as { cnt: number };
    if (ownerCountRow.cnt <= 1) {
      throw new Error('Posledního vlastníka (owner) nelze z prostoru odebrat.');
    }
  }

  db.prepare('DELETE FROM workspace_memberships WHERE workspace_id = ? AND user_id = ?').run(
    params.workspaceId,
    params.targetUserId
  );
}

export function createApprovalRequest(params: {
  workspaceId: string;
  userId: string;
  userEmail: string;
  category: string;
  title: string;
  target: string;
  riskTier?: ApprovalRiskTier;
}): ApprovalRequestDto {
  const role = getMemberRoleInWorkspace(params.workspaceId, params.userId);
  if (!role) {
    throw new Error('K tomuto pracovnímu prostoru nemáte přístup.');
  }

  const id = `apr_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const tier: ApprovalRiskTier = ['T1', 'T2', 'T3', 'T4'].includes(String(params.riskTier))
    ? (params.riskTier as ApprovalRiskTier)
    : 'T2';
  const category = params.category.trim().slice(0, 48) || 'governance';
  const title = params.title.trim().slice(0, 140) || 'Požadavek ke schválení';
  const target = params.target.trim().slice(0, 240) || 'workspace';

  db.prepare(
    `INSERT INTO approval_requests (
      id, workspace_id, requested_by_user_id, requested_by_email, category, title, target,
      risk_tier, status, decision_note, decided_by_user_id, decided_by_email, decided_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', NULL, NULL, NULL, ?)`
  ).run(id, params.workspaceId, params.userId, params.userEmail, category, title, target, tier, now);

  return {
    id,
    workspaceId: params.workspaceId,
    source: 'governance',
    category,
    title,
    target,
    riskTier: tier,
    status: 'pending',
    requestedByEmail: params.userEmail,
    decisionNote: '',
    decidedByEmail: null,
    decidedAt: null,
    createdAt: now,
  };
}

export function listApprovalInbox(
  actorUserId: string,
  workspaceId: string
): ApprovalRequestDto[] {
  const role = getMemberRoleInWorkspace(workspaceId, actorUserId);
  if (!role) {
    throw new Error('K tomuto pracovnímu prostoru nemáte přístup.');
  }

  const rows = db
    .prepare(
      `SELECT id, workspace_id, category, title, target, risk_tier, status,
              requested_by_email, decision_note, decided_by_email, decided_at, created_at
       FROM approval_requests
       WHERE workspace_id = ?
       ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC
       LIMIT 60`
    )
    .all(workspaceId) as Array<{
    id: string;
    workspace_id: string;
    category: string;
    title: string;
    target: string;
    risk_tier: ApprovalRiskTier;
    status: ApprovalStatus;
    requested_by_email: string;
    decision_note: string;
    decided_by_email: string | null;
    decided_at: string | null;
    created_at: string;
  }>;

  const manualApprovals: ApprovalRequestDto[] = rows.map((r) => ({
    id: r.id,
    workspaceId: r.workspace_id,
    source: 'governance',
    category: r.category,
    title: r.title,
    target: r.target,
    riskTier: r.risk_tier,
    status: r.status,
    requestedByEmail: r.requested_by_email,
    decisionNote: r.decision_note,
    decidedByEmail: r.decided_by_email,
    decidedAt: r.decided_at,
    createdAt: r.created_at,
  }));

  // Also project awaiting_approval agent tasks owned by the actor into unified inbox
  const taskRows = db
    .prepare(
      `SELECT id, goal, mode, autonomy_level, created_at
       FROM agent_tasks
       WHERE user_id = ? AND status = 'awaiting_approval'
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(actorUserId) as Array<{
    id: string;
    goal: string;
    mode: string;
    autonomy_level: string;
    created_at: string;
  }>;

  const taskApprovals: ApprovalRequestDto[] = taskRows.map((t) => ({
    id: t.id,
    workspaceId,
    source: 'agent_task',
    category: 'agent-dag',
    title: `Agent úloha (${t.mode}): ${t.goal.slice(0, 96)}`,
    target: `${t.id} (${t.autonomy_level})`,
    riskTier: 'T3',
    status: 'pending',
    requestedByEmail: 'system-agent-queue',
    decisionNote: '',
    decidedByEmail: null,
    decidedAt: null,
    createdAt: t.created_at,
  }));

  return [...taskApprovals, ...manualApprovals];
}

export function resolveApprovalRequest(params: {
  actorUserId: string;
  actorEmail: string;
  workspaceId: string;
  requestId: string;
  decision: 'approved' | 'rejected';
  note?: string;
}): ApprovalRequestDto {
  const actorRole = getMemberRoleInWorkspace(params.workspaceId, params.actorUserId);
  if (!hasMinimumWorkspaceRole(actorRole, 'operator')) {
    throw new Error('Schvalování a zamítání vyžaduje roli operator, admin nebo owner.');
  }

  const row = db
    .prepare(
      'SELECT * FROM approval_requests WHERE id = ? AND workspace_id = ?'
    )
    .get(params.requestId, params.workspaceId) as
    | {
        id: string;
        workspace_id: string;
        category: string;
        title: string;
        target: string;
        risk_tier: ApprovalRiskTier;
        status: ApprovalStatus;
        requested_by_email: string;
        created_at: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Schvalovací požadavek nebyl nalezen.');
  }
  if (row.status !== 'pending') {
    throw new Error('Tento požadavek již byl vyřízen.');
  }

  // T4 critical actions require admin or owner
  if (row.risk_tier === 'T4' && !hasMinimumWorkspaceRole(actorRole, 'admin')) {
    throw new Error('Kritická úroveň T4 vyžaduje schválení rolí admin nebo owner.');
  }

  const now = new Date().toISOString();
  const safeNote = (params.note || '').trim().slice(0, 300);

  db.prepare(
    `UPDATE approval_requests
     SET status = ?, decision_note = ?, decided_by_user_id = ?, decided_by_email = ?, decided_at = ?
     WHERE id = ? AND workspace_id = ?`
  ).run(
    params.decision,
    safeNote,
    params.actorUserId,
    params.actorEmail,
    now,
    params.requestId,
    params.workspaceId
  );

  return {
    id: row.id,
    workspaceId: row.workspace_id,
    source: 'governance',
    category: row.category,
    title: row.title,
    target: row.target,
    riskTier: row.risk_tier,
    status: params.decision,
    requestedByEmail: row.requested_by_email,
    decisionNote: safeNote,
    decidedByEmail: params.actorEmail,
    decidedAt: now,
    createdAt: row.created_at,
  };
}
