import React, { useMemo, useState } from 'react';
import type { LatencySummary } from '../domain/lanDiagnostics';
import {
  evaluateMitreAtlasMatrix,
  exportMitreAtlasMarkdown,
  type AtlasCoverageStatus,
} from '../domain/lanMitreAtlas';
import type { LanAnalysisResult } from '../domain/types';
import { IconDownload, IconSearch } from './Icons';

interface LanMitreAtlasTabProps {
  analysis: LanAnalysisResult | null;
  latencySummary: LatencySummary;
}

const STATUS_LABELS: Record<AtlasCoverageStatus, string> = {
  protected: 'Chráněno',
  partial: 'Částečně',
  action_required: 'Vyžaduje zásah',
};

export const LanMitreAtlasTab: React.FC<LanMitreAtlasTabProps> = ({
  analysis,
  latencySummary,
}) => {
  const [frameworkFilter, setFrameworkFilter] = useState<'ALL' | 'MITRE ATLAS' | 'MITRE ATT&CK'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AtlasCoverageStatus>('ALL');
  const [search, setSearch] = useState('');

  const report = useMemo(
    () =>
      evaluateMitreAtlasMatrix({
        lanAnalysis: analysis,
        latencySummary: latencySummary.sent > 0 ? latencySummary : null,
      }),
    [analysis, latencySummary]
  );

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.entries.filter((e) => {
      if (frameworkFilter !== 'ALL' && e.framework !== frameworkFilter) return false;
      if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.techniqueId.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        e.tacticName.toLowerCase().includes(q) ||
        e.mitigationId.toLowerCase().includes(q) ||
        e.platformControl.toLowerCase().includes(q)
      );
    });
  }, [report.entries, frameworkFilter, statusFilter, search]);

  const handleExportMd = () => {
    const md = exportMitreAtlasMarkdown(report);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-mitre-atlas-matice.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-mitre-atlas-matice.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5" data-testid="lan-mitre-atlas-tab">
      {/* Header & Summary KPIs */}
      <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent-text)]">
              MITRE ATLAS (AI Threat Defense) + ATT&amp;CK Infrastructure Mapping
            </p>
            <h2 className="font-display text-lg font-bold mt-0.5">
              Obranná matice hrozeb a protiopatření
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Průběžně vyhodnocuje ochranu AI modelů, RAG znalostní báze, agentního sandboxu i lokální LAN topologie podle rámců MITRE ATLAS a ATT&amp;CK.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="mitre-export-md-btn"
              onClick={handleExportMd}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
            >
              <IconDownload className="w-3.5 h-3.5" />
              <span>Export (.md)</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Export JSON
            </button>
          </div>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Pokrytí obrany</dt>
            <dd
              data-testid="mitre-posture-pct"
              className="font-mono text-2xl font-bold tabular-nums mt-1 text-[var(--accent-text)]"
            >
              {report.overallPosturePct} %
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Chráněno</dt>
            <dd className="font-mono text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--ok)' }}>
              {report.protectedCount}
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Částečně</dt>
            <dd className="font-mono text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--warn)' }}>
              {report.partialCount}
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Vyžaduje zásah</dt>
            <dd
              data-testid="mitre-action-count"
              className="font-mono text-2xl font-bold tabular-nums mt-1"
              style={{ color: report.actionRequiredCount > 0 ? 'var(--danger)' : 'var(--text-secondary)' }}
            >
              {report.actionRequiredCount}
            </dd>
          </div>
        </dl>

        {/* Tactic Coverage Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {report.tacticsSummary.map((t) => (
            <div
              key={t.tacticId}
              className="p-2.5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            >
              <div className="font-mono text-[10px] text-[var(--text-muted)]">{t.tacticId}</div>
              <div className="text-xs font-medium truncate mt-0.5" title={t.tacticName}>
                {t.tacticName}
              </div>
              <div className="font-mono text-[11px] tabular-nums mt-1 text-[var(--accent-text)]">
                {t.protectedCount} / {t.total} chráněno
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <IconSearch className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Hledat techniku MITRE ATLAS"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Hledat AML.T..., taktiku nebo opatření"
              className="pl-8 pr-3 py-1.5 text-xs rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] w-64 max-w-full"
            />
          </div>

          <select
            aria-label="Filtrovat rámec MITRE"
            value={frameworkFilter}
            onChange={(e) =>
              setFrameworkFilter(e.target.value as 'ALL' | 'MITRE ATLAS' | 'MITRE ATT&CK')
            }
            className="px-2.5 py-1.5 text-xs rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
          >
            <option value="ALL">Všechny rámce (ATLAS + ATT&amp;CK)</option>
            <option value="MITRE ATLAS">Pouze MITRE ATLAS (AI)</option>
            <option value="MITRE ATT&CK">Pouze MITRE ATT&amp;CK (Síť)</option>
          </select>
        </div>

        <div
          role="group"
          aria-label="Filtrovat podle stavu ochrany"
          className="inline-flex items-center gap-1 p-1 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          {(
            [
              { id: 'ALL', label: 'Vše' },
              { id: 'action_required', label: 'Vyžaduje zásah' },
              { id: 'partial', label: 'Částečně' },
              { id: 'protected', label: 'Chráněno' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              className={`px-2.5 py-1 text-xs rounded-[6px] whitespace-nowrap cursor-pointer ${
                statusFilter === item.id
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] font-medium border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Techniques List */}
      <div className="space-y-3">
        {filteredEntries.map((entry) => {
          const statusColor =
            entry.status === 'protected'
              ? 'var(--ok)'
              : entry.status === 'partial'
                ? 'var(--warn)'
                : 'var(--danger)';

          return (
            <article
              key={entry.techniqueId}
              data-testid={`mitre-tech-${entry.techniqueId}`}
              className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-[var(--accent-text)]">{entry.techniqueId}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--text-muted)]">{entry.framework}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--text-secondary)]">
                      {entry.tacticId} {entry.tacticName}
                    </span>
                  </div>
                  <h3 className="font-display text-base font-bold mt-0.5 text-[var(--text-primary)]">
                    {entry.name}
                  </h3>
                </div>

                <div className="text-right font-mono text-xs shrink-0">
                  <div className="font-semibold" style={{ color: statusColor }}>
                    {STATUS_LABELS[entry.status]}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {entry.mitigationId}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-1">
                <div>
                  <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    Protiopatření &amp; Řízení
                  </div>
                  <p className="text-[var(--text-primary)] mt-0.5">
                    <span className="font-mono text-[var(--accent-text)]">{entry.mitigationId}</span>{' '}
                    ({entry.mitigationName}) · {entry.platformControl}
                  </p>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    Aktuální zjištění
                  </div>
                  <p className="text-[var(--text-secondary)] mt-0.5">{entry.liveEvidence}</p>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    Doporučený postup
                  </div>
                  <p className="text-[var(--text-primary)] mt-0.5">{entry.recommendedAction}</p>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
