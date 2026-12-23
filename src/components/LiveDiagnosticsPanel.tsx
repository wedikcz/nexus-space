import React, { useCallback, useEffect, useState } from 'react';
import {
  downloadAuditLogs,
  fetchAuditLogs,
  runLiveDiagnosticsProbe,
  type AuditLogEntryDto,
  type LiveDiagnosticsReportDto,
} from '../services/productionApi';
import { IconDownload } from './Icons';

const STATUS_BADGE: Record<
  'healthy' | 'degraded' | 'unconfigured',
  { label: string; cls: string }
> = {
  healthy: {
    label: 'V pořádku',
    cls: 'border-[var(--border-strong)] bg-[var(--ok-soft)] text-[var(--ok)]',
  },
  degraded: {
    label: 'Varování',
    cls: 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]',
  },
  unconfigured: {
    label: 'Nenakonfigurováno',
    cls: 'border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn)]',
  },
};

const OUTCOME_BADGE: Record<'ok' | 'blocked' | 'error', { label: string; cls: string }> = {
  ok: {
    label: 'OK',
    cls: 'bg-[var(--ok-soft)] text-[var(--ok)] border-[var(--border-strong)]',
  },
  blocked: {
    label: 'Blokováno',
    cls: 'bg-[var(--warn-soft)] text-[var(--warn)] border-[var(--warn-border)]',
  },
  error: {
    label: 'Chyba',
    cls: 'bg-[var(--danger-soft)] text-[var(--danger)] border-[var(--danger-border)]',
  },
};

const CATEGORY_OPTIONS = [
  { id: 'all', label: 'Všechny kategorie' },
  { id: 'auth', label: 'Autentizace (OTP)' },
  { id: 'rbac', label: 'Pracovní prostory & RBAC' },
  { id: 'approval', label: 'Schvalovací fronta' },
  { id: 'ai-backend', label: 'AI Backend / Ollama' },
  { id: 'sandbox', label: 'Izolovaný sandbox' },
  { id: 'token', label: 'JWT & Scoped tokeny' },
  { id: 'diagnostics', label: 'Live diagnostika' },
];

const DETAIL_LABELS: Record<string, string> = {
  journalMode: 'Režim žurnálu',
  foreignKeys: 'Cizí klíče',
  sizeKb: 'Velikost DB (KB)',
  usersCount: 'Počet uživatelů',
  auditEventsCount: 'Auditních událostí',
  configured: 'Nakonfigurováno',
  host: 'SMTP host',
  port: 'Port',
  supportsStartTls: 'STARTTLS',
  banner: 'Banner',
  algorithm: 'Algoritmus',
  persistentSecretConfigured: 'Trvalý tajný klíč',
  activeSessions: 'Aktivní relace',
  activeScopedTokens: 'Scoped tokeny',
  selfCheckPassed: 'Ověření podpisu',
  endpoint: 'Endpoint',
  activeConnections: 'Živá spojení',
  activeRooms: 'Aktivní místnosti',
  recordedEventsCount: 'Událostí v logu',
};

export const LiveDiagnosticsPanel: React.FC = () => {
  const [report, setReport] = useState<LiveDiagnosticsReportDto | null>(null);
  const [probing, setProbing] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);

  const [logs, setLogs] = useState<AuditLogEntryDto[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);

  const runProbe = useCallback(async () => {
    setProbing(true);
    setProbeError(null);
    try {
      const next = await runLiveDiagnosticsProbe();
      setReport(next);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : 'Live diagnostika se nezdařila.');
    } finally {
      setProbing(false);
    }
  }, []);

  const loadLogs = useCallback(async () => {
    setLoadingLogs(true);
    setLogsError(null);
    try {
      const items = await fetchAuditLogs({
        category: categoryFilter,
        search: searchQuery.trim() || undefined,
        limit: 80,
      });
      setLogs(items);
    } catch (err) {
      setLogsError(err instanceof Error ? err.message : 'Nepodařilo se načíst auditní log.');
    } finally {
      setLoadingLogs(false);
    }
  }, [categoryFilter, searchQuery]);

  useEffect(() => {
    void runProbe();
  }, [runProbe]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleExport = async (format: 'csv' | 'json') => {
    setExporting(format);
    setLogsError(null);
    try {
      await downloadAuditLogs(format);
    } catch (err) {
      setLogsError(err instanceof Error ? err.message : 'Export auditního logu selhal.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-6" data-testid="live-diagnostics-panel">
      {/* Live Subsystems Probe Section */}
      <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold">
                Live diagnostika klíčových subsystémů
              </h2>
              {report && (
                <span
                  className={`px-2 py-0.5 text-[11px] font-mono rounded-[6px] border ${
                    report.overallStatus === 'healthy'
                      ? 'border-[var(--border-strong)] bg-[var(--ok-soft)] text-[var(--ok)]'
                      : 'border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn)]'
                  }`}
                >
                  {report.overallStatus === 'healthy'
                    ? 'Všechny aktivní vrstvy OK'
                    : 'Vyžaduje kontrolu'}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Živé protokolové sondy pro SQLite WAL databázi, SMTP OTP adaptér, HS256 JWT podpis a WebSocket Duplex kanál.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {report && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Ověřeno: {new Date(report.checkedAt).toLocaleTimeString('cs-CZ')}
              </span>
            )}
            <button
              type="button"
              data-testid="run-live-diagnostics-btn"
              disabled={probing}
              onClick={() => void runProbe()}
              className="px-3.5 py-2 text-xs font-semibold rounded-[9px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
            >
              {probing ? 'Testuji subsystémy...' : 'Spustit live test'}
            </button>
          </div>
        </div>

        {probeError && (
          <div
            role="alert"
            className="p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs"
          >
            {probeError}
          </div>
        )}

        {probing && !report ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-32 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
              />
            ))}
          </div>
        ) : report ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report.subsystems.map((sub) => {
              const badge = STATUS_BADGE[sub.status] ?? STATUS_BADGE.degraded;
              return (
                <article
                  key={sub.id}
                  data-testid={`diag-card-${sub.id}`}
                  className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {sub.label}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">{sub.summary}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 text-[11px] font-mono rounded-[6px] border ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                        {sub.latencyMs} ms
                      </span>
                    </div>
                  </div>

                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 pt-2 border-t border-[var(--border-subtle)] text-[11px] font-mono">
                    {Object.entries(sub.details).map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 min-w-0">
                        <dt className="text-[var(--text-muted)] truncate" title={k}>
                          {DETAIL_LABELS[k] ?? k}
                        </dt>
                        <dd className="text-[var(--text-primary)] shrink-0 tabular-nums">
                          {typeof v === 'boolean' ? (v ? 'ano' : 'ne') : String(v)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </article>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* Security Audit Log Section */}
      <section
        aria-label="Jednotný bezpečnostní auditní log"
        className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="font-display text-lg font-bold">
              Jednotný bezpečnostní auditní log
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Nezměnitelná stopa událostí OTP přihlášení, RBAC změn, schvalování rizikových kroků, sandboxu a generování tokenů.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="audit-export-csv"
              disabled={exporting !== null}
              onClick={() => void handleExport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
            >
              <IconDownload className="w-3.5 h-3.5" />
              <span>{exporting === 'csv' ? 'Exportuji...' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              data-testid="audit-export-json"
              disabled={exporting !== null}
              onClick={() => void handleExport('json')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
            >
              <IconDownload className="w-3.5 h-3.5" />
              <span>{exporting === 'json' ? 'Exportuji...' : 'Export JSON'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="sm:w-64">
            <label htmlFor="audit-category-select" className="sr-only">
              Filtrovat kategorii auditu
            </label>
            <select
              id="audit-category-select"
              data-testid="audit-category-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1">
            <label htmlFor="audit-search-input" className="sr-only">
              Hledat v auditním logu
            </label>
            <input
              id="audit-search-input"
              data-testid="audit-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Hledat podle akce, cíle, e-mailu nebo detailu..."
              className="w-full px-3 py-2 text-xs rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>

          <button
            type="button"
            disabled={loadingLogs}
            onClick={() => void loadLogs()}
            className="px-3 py-2 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-60"
          >
            {loadingLogs ? 'Načítám...' : 'Obnovit log'}
          </button>
        </div>

        {logsError && (
          <div
            role="alert"
            className="p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs"
          >
            {logsError}
          </div>
        )}

        <div className="overflow-x-auto rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <table className="w-full text-left border-collapse text-xs" data-testid="audit-logs-table">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-[11px] uppercase text-[var(--text-muted)]">
                <th className="py-2.5 px-3">Čas</th>
                <th className="py-2.5 px-3">Kategorie</th>
                <th className="py-2.5 px-3">Akce</th>
                <th className="py-2.5 px-3">Aktér / Cíl</th>
                <th className="py-2.5 px-3">Stav</th>
                <th className="py-2.5 px-3">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-3 text-center text-[var(--text-secondary)]">
                    {loadingLogs
                      ? 'Načítám auditní záznamy...'
                      : 'Pro zvolený filtr nebyly nalezeny žádné záznamy.'}
                  </td>
                </tr>
              ) : (
                logs.map((entry) => {
                  const badge = OUTCOME_BADGE[entry.outcome] ?? OUTCOME_BADGE.ok;
                  return (
                    <tr key={entry.id} className="hover:bg-[var(--bg-surface)]">
                      <td className="py-2 px-3 font-mono text-[11px] text-[var(--text-muted)] whitespace-nowrap tabular-nums">
                        {new Date(entry.createdAt).toLocaleString('cs-CZ')}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[var(--accent-text)] whitespace-nowrap">
                        {entry.category}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[var(--text-primary)] whitespace-nowrap">
                        {entry.action}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)]">
                        <div className="font-medium text-[var(--text-primary)]">{entry.actorEmail}</div>
                        <div className="font-mono text-[10px] text-[var(--text-muted)] truncate max-w-[200px]">
                          {entry.target}
                        </div>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono rounded-[6px] border ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)] max-w-[320px]">
                        {entry.detail}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
