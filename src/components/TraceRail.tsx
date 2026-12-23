import React from 'react';
import type { RunTrace } from '../domain/types';
import { IconClose, IconTrace } from './Icons';

interface TraceRailProps {
  trace: RunTrace | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const TraceRail: React.FC<TraceRailProps> = ({
  trace,
  mobileOpen,
  onCloseMobile,
}) => {
  const body = (
    <div className="h-full flex flex-col bg-[var(--bg-surface)] text-[var(--text-primary)]">
      <div className="px-4 h-14 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <IconTrace className="w-4 h-4 text-[var(--accent-text)]" />
          <h2 className="font-mono text-xs uppercase tracking-wider font-semibold">
            Trace běhu
          </h2>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Zavřít panel trace"
          className="xl:hidden p-1.5 rounded-[8px] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <IconClose className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {!trace ? (
          <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)]">
            Po odeslání zprávy nebo spuštění dotazu se zde zobrazí model, latence, spotřeba tokenů, kroky a bezpečnostní rozhodnutí.
          </div>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <dt className="text-[var(--text-muted)] mb-1">Model</dt>
                <dd className="font-mono text-[11px] font-medium break-words leading-snug" title={trace.model}>
                  {trace.model}
                </dd>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <dt className="text-[var(--text-muted)] mb-1">Latence</dt>
                <dd className="font-mono font-medium tabular-nums">{trace.latencyMs} ms</dd>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <dt className="text-[var(--text-muted)] mb-1">Vstup / Výstup</dt>
                <dd className="font-mono font-medium tabular-nums">
                  {trace.inputTokens} / {trace.outputTokens} tok
                </dd>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <dt className="text-[var(--text-muted)] mb-1">Odhad ceny</dt>
                <dd className="font-mono font-medium tabular-nums">
                  ${trace.estimatedCostUsd.toFixed(5)}
                </dd>
              </div>
            </dl>

            <section className="space-y-2">
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Kroky zpracování
              </h3>
              <ul className="space-y-2">
                {trace.steps.map((s, i) => (
                  <li
                    key={i}
                    className="p-2.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[var(--text-primary)]">{s.label}</span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                      {s.durationMs} ms
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="space-y-2">
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Bezpečnostní rozhodnutí
              </h3>
              <div
                className={`p-3 rounded-[10px] border text-xs ${
                  trace.safetyFlags.length > 0
                    ? 'border-[var(--warn-border)] bg-[var(--warn-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                }`}
              >
                {trace.safetyFlags.length > 0
                  ? `Zásah guardrails: ${trace.safetyFlags.join(', ')}`
                  : 'Vstup i výstup prošly kontrolou guardrails bez příznaků.'}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Zdroje ({trace.sources.length})
              </h3>
              {trace.sources.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  V tomto běhu nebyly připojeny externí webové zdroje.
                </p>
              ) : (
                <ul className="space-y-2">
                  {trace.sources.map((src, i) => (
                    <li
                      key={i}
                      className="p-2.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                    >
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-[var(--accent-text)] hover:underline break-all"
                      >
                        {src.title}
                      </a>
                      <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">
                        {src.domain}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        aria-label="Trace panel"
        className="hidden xl:block w-[290px] shrink-0 border-l border-[var(--border-subtle)] h-full"
      >
        {body}
      </aside>

      {mobileOpen && (
        <div
          className="xl:hidden fixed inset-0 z-50 flex justify-end bg-black/60"
          role="dialog"
          aria-modal="true"
          aria-label="Trace běhu"
        >
          <div className="w-full max-w-[340px] h-full border-l border-[var(--border-strong)] bg-[var(--bg-surface)]">
            {body}
          </div>
        </div>
      )}
    </>
  );
};
