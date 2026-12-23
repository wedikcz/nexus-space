import { useEffect, useState } from 'react';
import { IconClose } from './Icons';
import type { UserProfile } from '../domain/types';
import type { RlPolicySnapshot } from '../domain/rlThinking';
import {
  deleteAccountPermanently,
  downloadWorkspaceBackup,
  fetchRlState,
  importWorkspaceBackup,
  resetRlPolicy,
  type RlFeedbackEventView,
} from '../services/productionApi';

interface AccountBackupModalProps {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
  onWorkspaceMutated: () => void;
  onAccountDeleted: () => void;
}

export function AccountBackupModal({
  open,
  user,
  onClose,
  onWorkspaceMutated,
  onAccountDeleted,
}: AccountBackupModalProps) {
  const [tab, setTab] = useState<'backup' | 'rl' | 'danger'>('backup');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [rlSnapshot, setRlSnapshot] = useState<RlPolicySnapshot | null>(null);
  const [rlEvents, setRlEvents] = useState<RlFeedbackEventView[]>([]);

  useEffect(() => {
    if (!open) return;
    setStatus(null);
    setError(null);
    fetchRlState()
      .then((res) => {
        setRlSnapshot(res.snapshot);
        setRlEvents(res.recentEvents);
      })
      .catch(() => {
        // leave null cleanly
      });
  }, [open]);

  if (!open) return null;

  const handleExport = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const { filename, bytes } = await downloadWorkspaceBackup();
      setStatus(`Záloha ${filename} (${bytes} B) byla stažena bez tajných klíčů a hašů.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export zálohy selhal.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as unknown;
      const summary = await importWorkspaceBackup(parsed, importMode);
      setStatus(
        `Import hotov: ${summary.threadsImported} vláken, ${summary.messagesImported} zpráv, ${summary.docsImported} dokumentů, ${summary.projectsImported} projektů, ${summary.agentsImported} agentů.`
      );
      onWorkspaceMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import souboru zálohy selhal.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetRl = async () => {
    setBusy(true);
    setError(null);
    try {
      const snap = await resetRlPolicy();
      setRlSnapshot(snap);
      setRlEvents([]);
      setStatus('Politika RL-Thinking byla obnovena do výchozího stavu.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Obnovení RL politiky selhalo.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteConfirm.trim() !== 'SMAZAT') {
      setError('Pro potvrzení napište přesně slovo SMAZAT.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await deleteAccountPermanently(deleteConfirm.trim());
      onAccountDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Smazání účtu selhalo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Účet, záloha a RL-Thinking"
      data-testid="account-backup-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] overflow-hidden">
        <header className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Účet, záloha a RL-Thinking</h2>
            <p className="text-xs font-mono text-[var(--text-muted)]">
              {user.email} · {user.plan}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít správu účtu"
            className="p-2 rounded-[8px] border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </header>

        <nav className="px-5 pt-3 flex flex-wrap gap-1.5 border-b border-[var(--border-subtle)] pb-2.5">
          {(
            [
              { id: 'backup', label: 'Export a import zálohy' },
              { id: 'rl', label: 'RL-Thinking politika' },
              { id: 'danger', label: 'Smazání účtu' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`account-tab-${item.id}`}
              aria-pressed={tab === item.id}
              onClick={() => {
                setTab(item.id);
                setError(null);
                setStatus(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-[9px] cursor-pointer ${
                tab === item.id
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div role="alert" className="px-3 py-2.5 rounded-[9px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs">
              {error}
            </div>
          )}
          {status && (
            <div role="status" className="px-3 py-2.5 rounded-[9px] border border-[var(--border-strong)] bg-[var(--accent-soft)] text-xs">
              {status}
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-4">
              <div className="p-4 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3">
                <h3 className="text-sm font-semibold">Export celého pracovního prostoru</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Stáhne verzi zálohy JSON s vlákny, zprávami, dokumenty znalostní báze, projekty, staženými agenty a stavem RL-Thinking politiky. API tokeny jsou exportovány pouze jako necitlivá metadata bez hašů a klíčů.
                </p>
                <button
                  type="button"
                  data-testid="workspace-export-btn"
                  disabled={busy}
                  onClick={() => void handleExport()}
                  className="px-3.5 py-2 text-xs font-semibold rounded-[9px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer disabled:opacity-50"
                >
                  Stáhnout JSON zálohu
                </button>
              </div>

              <div className="p-4 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3">
                <h3 className="text-sm font-semibold">Import ze zálohy (nexus-workspace-backup/v1)</h3>
                <div className="flex flex-wrap gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                    />
                    Sloučit s aktuálními daty
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                    />
                    Nahradit vlákna, dokumenty a projekty
                  </label>
                </div>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] cursor-pointer">
                  <span>Vybrat soubor zálohy (.json)</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => void handleImportFile(e)}
                    disabled={busy}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>
          )}

          {tab === 'rl' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-xs font-mono tabular-nums">
                <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                  <div className="text-[var(--text-muted)]">Epizody</div>
                  <div className="text-lg font-bold mt-1">{rlSnapshot?.totalEpisodes ?? 0}</div>
                </div>
                <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                  <div className="text-[var(--text-muted)]">Prům. odměna</div>
                  <div className="text-lg font-bold mt-1">{rlSnapshot?.avgReward?.toFixed(2) ?? '0.00'}</div>
                </div>
                <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                  <div className="text-[var(--text-muted)]">Průzkum (ε)</div>
                  <div className="text-lg font-bold mt-1">{rlSnapshot?.explorationRate?.toFixed(3) ?? '0.120'}</div>
                </div>
              </div>

              <div className="p-4 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Nejlepší strategie podle kontextu</h3>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResetRl()}
                    className="px-2.5 py-1 text-xs rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] cursor-pointer disabled:opacity-50"
                  >
                    Obnovit výchozí Q-tabulku
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pt-1">
                  {(rlSnapshot?.bestStrategyByState || []).map((row) => (
                    <div
                      key={row.stateKey}
                      className="px-2.5 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between text-[11px] font-mono tabular-nums"
                    >
                      <span className="text-[var(--text-muted)]">{row.stateKey}</span>
                      <span className="text-[var(--accent-text)] font-semibold">
                        {row.actionId} ({row.confidence}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {rlEvents.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[var(--text-muted)]">
                    Poslední signály zpětné vazby ({rlEvents.length})
                  </h3>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {rlEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="px-2.5 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between text-[11px] font-mono tabular-nums"
                      >
                        <span className="truncate">
                          {ev.source} · {ev.stateKey} · {ev.actionId}
                        </span>
                        <span className={ev.reward >= 0 ? 'text-[var(--accent-text)] font-semibold' : 'text-[var(--danger)] font-semibold'}>
                          {ev.reward >= 0 ? `+${ev.reward}` : ev.reward}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'danger' && (
            <form onSubmit={(e) => void handleDeleteAccount(e)} className="p-4 rounded-[11px] border border-[var(--danger-border)] bg-[var(--danger-soft)] space-y-3">
              <h3 className="text-sm font-bold">Trvalé smazání účtu a všech dat</h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Tato akce je nevratná. Okamžitě smaže váš účet, všechna konverzační vlákna, dokumenty, agenty, tokeny, historii běhů i stav RL-Thinking politiky.
              </p>
              <div className="space-y-1.5">
                <label htmlFor="delete-account-confirm" className="text-xs font-medium block">
                  Pro potvrzení napište přesně <span className="font-mono font-bold">SMAZAT</span>
                </label>
                <input
                  id="delete-account-confirm"
                  data-testid="delete-account-confirm-input"
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder="SMAZAT"
                  className="w-full px-3 py-2 text-xs font-mono rounded-[9px] border border-[var(--danger-border)] bg-[var(--bg-canvas)]"
                />
              </div>
              <button
                type="submit"
                data-testid="delete-account-submit-btn"
                disabled={busy || deleteConfirm.trim() !== 'SMAZAT'}
                className="px-3.5 py-2 text-xs font-semibold rounded-[9px] bg-[var(--danger)] text-white cursor-pointer disabled:opacity-45"
              >
                Trvale smazat účet a data
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
