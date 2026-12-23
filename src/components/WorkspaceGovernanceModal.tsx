import React, { useCallback, useEffect, useState } from 'react';
import {
  activateWorkspace,
  createApprovalRequestApi,
  createWorkspace,
  decideApprovalApi,
  fetchApprovalInbox,
  fetchWorkspaceMembers,
  fetchWorkspaces,
  removeWorkspaceMemberApi,
  upsertWorkspaceMember,
  type ApprovalRequestDto,
  type WorkspaceMemberDto,
  type WorkspaceRole,
  type WorkspaceSummaryDto,
} from '../services/productionApi';
import { IconClose, IconPlus, IconTrash } from './Icons';

interface WorkspaceGovernanceModalProps {
  open: boolean;
  initialTab?: 'workspaces' | 'approvals';
  onClose: () => void;
  onGovernanceChanged?: () => void;
}

const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Owner (plná správa)',
  admin: 'Admin (tým a politiky)',
  operator: 'Operator (exekuce a schvalování)',
  viewer: 'Viewer (pouze čtení)',
};

export const WorkspaceGovernanceModal: React.FC<WorkspaceGovernanceModalProps> = ({
  open,
  initialTab = 'workspaces',
  onClose,
  onGovernanceChanged,
}) => {
  const [tab, setTab] = useState<'workspaces' | 'approvals'>(initialTab);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummaryDto[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceSummaryDto | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberDto[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequestDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create workspace form
  const [newWsName, setNewWsName] = useState('');
  const [newWsPlan, setNewWsPlan] = useState('Team');

  // Add/update member form
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<WorkspaceRole>('operator');

  // Create governance approval request form
  const [aprTitle, setAprTitle] = useState('');
  const [aprCategory, setAprCategory] = useState('policy-exception');
  const [aprTarget, setAprTarget] = useState('');
  const [aprTier, setAprTier] = useState<'T1' | 'T2' | 'T3' | 'T4'>('T2');
  const [decisionNote, setDecisionNote] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [wsData, inboxData] = await Promise.all([
        fetchWorkspaces(),
        fetchApprovalInbox(),
      ]);
      setWorkspaces(wsData.workspaces);
      setActiveWorkspace(wsData.activeWorkspace);
      setApprovals(inboxData.approvals);
      const memList = await fetchWorkspaceMembers(wsData.activeWorkspace.id);
      setMembers(memList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Načtení governance dat selhalo.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadAll();
    }
  }, [open, loadAll]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const pendingCount = approvals.filter((a) => a.status === 'pending').length;
  const canManageMembers =
    activeWorkspace?.role === 'owner' || activeWorkspace?.role === 'admin';
  const canDecideApprovals =
    activeWorkspace?.role === 'owner' ||
    activeWorkspace?.role === 'admin' ||
    activeWorkspace?.role === 'operator';

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const created = await createWorkspace(newWsName, newWsPlan);
      setNewWsName('');
      setNotice(`Pracovní prostor "${created.name}" byl vytvořen a aktivován.`);
      await loadAll();
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vytvoření prostoru selhalo.');
    }
  };

  const handleSwitchWorkspace = async (workspaceId: string) => {
    setError(null);
    setNotice(null);
    try {
      const switched = await activateWorkspace(workspaceId);
      setNotice(`Aktivní prostor přepnut na "${switched.name}" (role: ${switched.role}).`);
      await loadAll();
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Přepnutí prostoru selhalo.');
    }
  };

  const handleUpsertMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace) return;
    setError(null);
    setNotice(null);
    try {
      const saved = await upsertWorkspaceMember(activeWorkspace.id, memberEmail, memberRole);
      setMemberEmail('');
      setNotice(`Člen ${saved.email} má nyní roli ${saved.role}.`);
      await loadAll();
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uložení člena selhalo.');
    }
  };

  const handleChangeMemberRole = async (email: string, role: WorkspaceRole) => {
    if (!activeWorkspace) return;
    setError(null);
    setNotice(null);
    try {
      const saved = await upsertWorkspaceMember(activeWorkspace.id, email, role);
      setNotice(`Role uživatele ${saved.email} změněna na ${saved.role}.`);
      await loadAll();
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Změna role selhala.');
    }
  };

  const handleRemoveMember = async (memberUserId: string) => {
    if (!activeWorkspace) return;
    setError(null);
    try {
      await removeWorkspaceMemberApi(activeWorkspace.id, memberUserId);
      setNotice('Člen byl z pracovního prostoru odebrán.');
      await loadAll();
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Odebrání člena selhalo.');
    }
  };

  const handleCreateApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const created = await createApprovalRequestApi({
        category: aprCategory,
        title: aprTitle,
        target: aprTarget || 'workspace-policy',
        riskTier: aprTier,
      });
      setAprTitle('');
      setAprTarget('');
      setNotice(`Požadavek "${created.title}" byl zařazen do schvalovací fronty.`);
      await loadAll();
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vytvoření požadavku selhalo.');
    }
  };

  const handleDecide = async (id: string, decision: 'approved' | 'rejected') => {
    setError(null);
    setNotice(null);
    try {
      await decideApprovalApi(id, decision, decisionNote);
      setDecisionNote('');
      setNotice(decision === 'approved' ? 'Požadavek byl schválen.' : 'Požadavek byl zamítnut.');
      await loadAll();
      onGovernanceChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rozhodnutí selhalo.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Multi-tenant prostory, RBAC a schvalovací fronta"
        data-testid="workspace-governance-modal"
        className="w-full max-w-[900px] max-h-[88vh] flex flex-col rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div>
            <p className="font-mono text-[11px] uppercase text-[var(--accent-text)]">
              Multi-tenancy · Zero-Trust RBAC
            </p>
            <h2 className="font-display text-lg font-bold">
              Pracovní prostory, role a schvalovací fronta
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít správu pracovních prostorů"
            className="p-2 rounded-[8px] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="px-5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="governance-tab-workspaces"
            onClick={() => setTab('workspaces')}
            className={`px-3 py-1.5 text-xs font-medium rounded-[8px] cursor-pointer ${
              tab === 'workspaces'
                ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border border-transparent'
            }`}
          >
            Prostory & RBAC ({workspaces.length})
          </button>
          <button
            type="button"
            data-testid="governance-tab-approvals"
            onClick={() => setTab('approvals')}
            className={`px-3 py-1.5 text-xs font-medium rounded-[8px] cursor-pointer ${
              tab === 'approvals'
                ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border border-transparent'
            }`}
          >
            Schvalovací fronta ({pendingCount} čeká)
          </button>
          {activeWorkspace && (
            <span className="ml-auto font-mono text-[11px] text-[var(--text-muted)]">
              Aktivní: {activeWorkspace.name} · Role: {activeWorkspace.role}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {error && (
            <div role="alert" className="p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)]">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-[10px] border border-[var(--border-strong)] bg-[var(--ok-soft)]">
              {notice}
            </div>
          )}

          {loading ? (
            <div className="font-mono text-[var(--text-muted)]">Načítám prostory a role...</div>
          ) : tab === 'workspaces' ? (
            <>
              {/* Workspace Switcher & Creator */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <section className="md:col-span-7 p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2.5">
                  <h3 className="font-display text-sm font-bold">Vaše pracovní prostory</h3>
                  <div className="space-y-2">
                    {workspaces.map((ws) => (
                      <div
                        key={ws.id}
                        className={`p-3 rounded-[10px] border flex items-center justify-between gap-2 ${
                          ws.isActive
                            ? 'border-[var(--accent-text)] bg-[var(--bg-elevated)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--text-primary)] truncate">
                            {ws.name}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--text-muted)]">
                            {ws.plan} · Role: {ws.role} · Členů: {ws.memberCount}
                          </div>
                        </div>
                        {ws.isActive ? (
                          <span className="px-2.5 py-1 rounded-[7px] font-mono text-[11px] bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0">
                            Aktivní
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSwitchWorkspace(ws.id)}
                            className="px-3 py-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                          >
                            Přepnout
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                <form
                  onSubmit={handleCreateWorkspace}
                  className="md:col-span-5 p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3"
                >
                  <h3 className="font-display text-sm font-bold">Nový izolovaný prostor</h3>
                  <div>
                    <label htmlFor="new-ws-name" className="block text-[var(--text-secondary)] mb-1">
                      Název prostoru
                    </label>
                    <input
                      id="new-ws-name"
                      data-testid="new-workspace-name"
                      type="text"
                      value={newWsName}
                      onChange={(e) => setNewWsName(e.target.value)}
                      placeholder="Např.: SOC Blue Team"
                      className="w-full px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-ws-plan" className="block text-[var(--text-secondary)] mb-1">
                      Profil
                    </label>
                    <select
                      id="new-ws-plan"
                      value={newWsPlan}
                      onChange={(e) => setNewWsPlan(e.target.value)}
                      className="w-full px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    >
                      <option value="Team">Team</option>
                      <option value="Executive">Executive</option>
                      <option value="Enterprise">Enterprise</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    data-testid="create-workspace-submit"
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
                  >
                    <IconPlus className="w-3.5 h-3.5" />
                    <span>Vytvořit prostor</span>
                  </button>
                </form>
              </div>

              {/* RBAC Member Matrix */}
              <section className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold">
                    Členové a RBAC oprávnění ({members.length})
                  </h3>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    Role: owner &gt; admin &gt; operator &gt; viewer
                  </span>
                </div>

                {canManageMembers && (
                  <form onSubmit={handleUpsertMember} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="email"
                      data-testid="rbac-invite-email"
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                      placeholder="kolega@firma.cz"
                      aria-label="E-mail člena"
                      className="sm:col-span-6 px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    />
                    <select
                      aria-label="RBAC role člena"
                      data-testid="rbac-invite-role"
                      value={memberRole}
                      onChange={(e) => setMemberRole(e.target.value as WorkspaceRole)}
                      className="sm:col-span-4 px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    >
                      <option value="viewer">{ROLE_LABELS.viewer}</option>
                      <option value="operator">{ROLE_LABELS.operator}</option>
                      <option value="admin">{ROLE_LABELS.admin}</option>
                      {activeWorkspace?.role === 'owner' && (
                        <option value="owner">{ROLE_LABELS.owner}</option>
                      )}
                    </select>
                    <button
                      type="submit"
                      data-testid="rbac-invite-submit"
                      className="sm:col-span-2 px-3 py-2 font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
                    >
                      Přidat
                    </button>
                  </form>
                )}

                <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-[10px] bg-[var(--bg-surface)]">
                  {members.map((m) => (
                    <div
                      key={m.userId}
                      className="p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text-primary)]">{m.email}</div>
                        <div className="font-mono text-[10px] text-[var(--text-muted)]">
                          ID: {m.userId} {m.invitedBy ? `· Pozval: ${m.invitedBy}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {canManageMembers ? (
                          <select
                            aria-label={`Role pro ${m.email}`}
                            value={m.role}
                            onChange={(e) =>
                              void handleChangeMemberRole(m.email, e.target.value as WorkspaceRole)
                            }
                            className="px-2.5 py-1 rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] font-mono text-[11px]"
                          >
                            <option value="viewer">viewer</option>
                            <option value="operator">operator</option>
                            <option value="admin">admin</option>
                            <option value="owner">owner</option>
                          </select>
                        ) : (
                          <span className="px-2 py-1 rounded-[7px] border border-[var(--border-subtle)] font-mono text-[11px]">
                            {m.role}
                          </span>
                        )}
                        {canManageMembers && m.role !== 'owner' && (
                          <button
                            type="button"
                            aria-label={`Odebrat ${m.email}`}
                            onClick={() => void handleRemoveMember(m.userId)}
                            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                          >
                            <IconTrash className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <>
              {/* Approval Request Creator */}
              <form
                onSubmit={handleCreateApproval}
                className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold">
                    Nový požadavek ke schválení (Human-in-the-loop)
                  </h3>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    T3/T4 vyžadují potvrzení oprávněným operátorem/adminem
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    data-testid="approval-new-title"
                    value={aprTitle}
                    onChange={(e) => setAprTitle(e.target.value)}
                    placeholder="Název zásahu (např. Povolit výjimku politiky pro interní VLAN)"
                    aria-label="Název požadavku"
                    className="sm:col-span-5 px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                  <input
                    type="text"
                    value={aprTarget}
                    onChange={(e) => setAprTarget(e.target.value)}
                    placeholder="Cíl (např. vlan-30 / agent-pipeline)"
                    aria-label="Cíl požadavku"
                    className="sm:col-span-3 px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                  <select
                    aria-label="Kategorie požadavku"
                    value={aprCategory}
                    onChange={(e) => setAprCategory(e.target.value)}
                    className="sm:col-span-2 px-2.5 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  >
                    <option value="policy-exception">Policy</option>
                    <option value="network-change">Síť</option>
                    <option value="token-scope">Tokeny</option>
                  </select>
                  <select
                    aria-label="Riziková úroveň"
                    value={aprTier}
                    onChange={(e) => setAprTier(e.target.value as 'T1' | 'T2' | 'T3' | 'T4')}
                    className="sm:col-span-2 px-2.5 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono"
                  >
                    <option value="T1">T1 (nízké)</option>
                    <option value="T2">T2 (střední)</option>
                    <option value="T3">T3 (vysoké)</option>
                    <option value="T4">T4 (kritické)</option>
                  </select>
                </div>
                <div className="flex items-center justify-end">
                  <button
                    type="submit"
                    data-testid="approval-create-submit"
                    className="px-3.5 py-2 font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
                  >
                    Odeslat do schvalovací fronty
                  </button>
                </div>
              </form>

              {/* Unified Approval Inbox List */}
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold">
                    Jednotná schvalovací fronta ({approvals.length})
                  </h3>
                  <input
                    type="text"
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder="Volitelná poznámka ke schválení/zamítnutí..."
                    aria-label="Poznámka k rozhodnutí"
                    className="w-full sm:w-72 px-3 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                  />
                </div>

                {approvals.length === 0 ? (
                  <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
                    Schvalovací fronta je prázdná.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {approvals.map((item) => (
                      <div
                        key={item.id}
                        data-testid={`approval-item-${item.id}`}
                        className="p-3.5 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="px-1.5 py-0.5 rounded border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn)]">
                              {item.riskTier}
                            </span>
                            <span className="text-[var(--text-muted)]">
                              {item.category} · {item.target}
                            </span>
                            <span
                              className={
                                item.status === 'approved'
                                  ? 'text-[var(--ok)] font-semibold'
                                  : item.status === 'rejected'
                                    ? 'text-[var(--danger)] font-semibold'
                                    : 'text-[var(--accent-text)] font-semibold'
                              }
                            >
                              {item.status === 'pending'
                                ? 'Čeká na rozhodnutí'
                                : item.status === 'approved'
                                  ? 'Schváleno'
                                  : 'Zamítnuto'}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-[var(--text-primary)]">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            Žadatel: {item.requestedByEmail}
                            {item.decidedByEmail
                              ? ` · Rozhodl: ${item.decidedByEmail}${item.decisionNote ? ` ("${item.decisionNote}")` : ''}`
                              : ''}
                          </div>
                        </div>

                        {item.status === 'pending' && canDecideApprovals && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              data-testid={`approval-approve-${item.id}`}
                              onClick={() => void handleDecide(item.id, 'approved')}
                              className="px-3 py-1.5 font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
                            >
                              Schválit
                            </button>
                            <button
                              type="button"
                              data-testid={`approval-reject-${item.id}`}
                              onClick={() => void handleDecide(item.id, 'rejected')}
                              className="px-3 py-1.5 font-medium rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--text-primary)] cursor-pointer"
                            >
                              Zamítnout
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
