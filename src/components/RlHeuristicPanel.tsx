import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RL_STRATEGIES,
  buildStateKey,
  classifyPromptComplexity,
  computeSoftmaxProbabilities,
  createInitialRlQTable,
  getStrategyMeta,
  type RlPolicySnapshot,
  type RlStrategyMeta,
} from '../domain/rlThinking';
import type { ModelMode } from '../domain/types';
import {
  fetchRlState,
  resetRlPolicy,
  type RlFeedbackEventView,
} from '../services/productionApi';

interface RlHeuristicPanelProps {
  promptText: string;
  currentMode: ModelMode;
  refreshSignal: number;
  onApplyStrategy: (strategy: RlStrategyMeta, stateKey: string) => void;
}

const COMPLEXITY_LABELS: Record<'simple' | 'moderate' | 'complex', string> = {
  simple: 'Nízká',
  moderate: 'Střední',
  complex: 'Vysoká',
};

export const RlHeuristicPanel: React.FC<RlHeuristicPanelProps> = ({
  promptText,
  currentMode,
  refreshSignal,
  onApplyStrategy,
}) => {
  const [snapshot, setSnapshot] = useState<RlPolicySnapshot | null>(null);
  const [recentEvents, setRecentEvents] = useState<RlFeedbackEventView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [temperature, setTemperature] = useState(0.28);
  const [showMatrix, setShowMatrix] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [appliedNote, setAppliedNote] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchRlState();
      setSnapshot(data.snapshot);
      setRecentEvents(data.recentEvents.slice(0, 4));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nepodařilo se načíst RL heuristiku.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState, refreshSignal]);

  const complexity = useMemo(() => classifyPromptComplexity(promptText), [promptText]);
  const stateKey = useMemo(
    () => buildStateKey(currentMode, complexity),
    [currentMode, complexity]
  );

  const rankedStrategies = useMemo(() => {
    const qTable = snapshot?.qTable || createInitialRlQTable();
    const row = qTable[stateKey] || createInitialRlQTable()[stateKey];
    return computeSoftmaxProbabilities(row, temperature).map((entry) => ({
      ...entry,
      meta: getStrategyMeta(entry.actionId),
      pct: Math.round(entry.prob * 100),
    }));
  }, [snapshot, stateKey, temperature]);

  const topChoice = rankedStrategies[0];
  const entropyScore = useMemo(() => {
    const h = rankedStrategies.reduce((acc, item) => {
      if (item.prob <= 0) return acc;
      return acc - item.prob * Math.log(item.prob);
    }, 0);
    const maxH = Math.log(RL_STRATEGIES.length) || 1;
    return Math.round((1 - h / maxH) * 100);
  }, [rankedStrategies]);

  const handleApply = (strategy: RlStrategyMeta) => {
    onApplyStrategy(strategy, stateKey);
    setAppliedNote(`Použita strategie „${strategy.label}“ (${stateKey}).`);
    window.setTimeout(() => setAppliedNote(null), 3500);
  };

  const handleReset = async () => {
    setResetting(true);
    setError(null);
    try {
      const next = await resetRlPolicy();
      setSnapshot(next);
      setRecentEvents([]);
      setAppliedNote('Q-tabulka byla obnovena na výchozí hodnoty.');
      window.setTimeout(() => setAppliedNote(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Obnovení politiky selhalo.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <section
      aria-label="RL-Thinking heuristický panel"
      data-testid="rl-heuristic-panel"
      className="p-4 sm:p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              RL-THINKING-SUPERINTELIGENCE heuristika
            </h2>
            <span className="font-mono text-[11px] text-[var(--accent-text)]">
              {stateKey}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Průběžná optimalizace exekutivních úloh podle Q-hodnot uložených na serveru. Kliknutím na libovolnou strategii nastavíte profil agenta.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {topChoice && (
            <button
              type="button"
              data-testid="rl-apply-optimal-btn"
              onClick={() => handleApply(topChoice.meta)}
              className="px-3 py-1.5 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] whitespace-nowrap cursor-pointer"
            >
              Použít optimální heuristiku
            </button>
          )}
          <button
            type="button"
            data-testid="rl-toggle-matrix-btn"
            onClick={() => setShowMatrix((v) => !v)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
          >
            {showMatrix ? 'Skrýt matici stavů' : 'Matice stavů (12)'}
          </button>
          <button
            type="button"
            onClick={() => void loadState()}
            className="px-2.5 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
          >
            Obnovit
          </button>
        </div>
      </div>

      {error && (
        <div className="px-3 py-2 rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs text-[var(--text-primary)]">
          {error}
        </div>
      )}

      {appliedNote && (
        <div
          role="status"
          className="px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--accent-soft)] text-xs text-[var(--accent-text)]"
        >
          {appliedNote}
        </div>
      )}

      {/* Key metrics & temperature slider */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Složitost zadání
          </div>
          <div className="font-display text-sm font-bold mt-1 text-[var(--text-primary)]">
            {COMPLEXITY_LABELS[complexity]}
          </div>
        </div>
        <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Jistota volby
          </div>
          <div className="font-mono text-sm font-bold tabular-nums mt-1 text-[var(--accent-text)]">
            {entropyScore} %
          </div>
        </div>
        <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Epizody
          </div>
          <div
            data-testid="rl-panel-episodes"
            className="font-mono text-sm font-bold tabular-nums mt-1 text-[var(--text-primary)]"
          >
            {loading ? '...' : snapshot?.totalEpisodes ?? 0}
          </div>
        </div>
        <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Prům. odměna
          </div>
          <div className="font-mono text-sm font-bold tabular-nums mt-1 text-[var(--text-primary)]">
            {loading ? '...' : (snapshot?.avgReward ?? 0).toFixed(2)}
          </div>
        </div>
        <div className="col-span-2 lg:col-span-1 p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <label htmlFor="rl-temp-slider" className="text-[var(--text-muted)] uppercase">
              Teplota
            </label>
            <span className="tabular-nums text-[var(--text-primary)] font-semibold">
              {temperature.toFixed(2)}
            </span>
          </div>
          <input
            id="rl-temp-slider"
            type="range"
            min={0.08}
            max={0.8}
            step={0.02}
            value={temperature}
            onChange={(e) => setTemperature(Number(e.target.value))}
            className="w-full accent-[var(--accent)] cursor-pointer"
          />
        </div>
      </div>

      {/* Live Softmax Ranking Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)] uppercase tracking-wider">
            <span>Rozdělení strategií (Softmax)</span>
            <span>Q-hodnota · Pravděpodobnost</span>
          </div>
          <div className="space-y-1.5">
            {rankedStrategies.map((item, idx) => (
              <button
                key={item.actionId}
                type="button"
                data-testid={`rl-strategy-row-${item.actionId}`}
                onClick={() => handleApply(item.meta)}
                className={`w-full text-left p-2.5 rounded-[9px] border transition-colors cursor-pointer ${
                  idx === 0
                    ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {idx + 1}.
                    </span>
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {item.meta.label}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {item.meta.recommendedMode}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] tabular-nums shrink-0 flex items-center gap-2">
                    <span className="text-[var(--text-secondary)]">
                      Q={item.qValue.toFixed(2)}
                    </span>
                    <span
                      className={
                        idx === 0
                          ? 'font-bold text-[var(--accent-text)]'
                          : 'text-[var(--text-primary)]'
                      }
                    >
                      {item.pct} %
                    </span>
                  </div>
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-[var(--border-subtle)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(2, item.pct)}%`,
                      backgroundColor: idx === 0 ? 'var(--accent)' : 'var(--text-muted)',
                    }}
                  />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Recent persisted reward events */}
        <div className="lg:col-span-4 flex flex-col justify-between gap-3 p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
          <div className="space-y-2">
            <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Poslední RL signály
            </div>
            {recentEvents.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Zatím bez zaznamenaných odměn. Použijte tlačítka RL +1 / RL -1 v chatu nebo u výsledku běhu agenta a model se přizpůsobí.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)] text-[11px] font-mono">
                {recentEvents.map((ev) => (
                  <li key={ev.id} className="py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate text-[var(--text-secondary)]">
                      <span className="text-[var(--text-primary)]">{ev.source}</span>
                      {' · '}
                      <span>{ev.stateKey}</span>
                      {' · '}
                      <span>{ev.actionId}</span>
                    </div>
                    <span
                      className="shrink-0 font-bold tabular-nums"
                      style={{ color: ev.reward >= 0 ? 'var(--ok)' : 'var(--danger)' }}
                    >
                      {ev.reward >= 0 ? `+${ev.reward}` : ev.reward}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono text-[var(--text-muted)] tabular-nums">
              ε = {(snapshot?.explorationRate ?? 0.15).toFixed(2)}
            </span>
            <button
              type="button"
              disabled={resetting}
              onClick={() => void handleReset()}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline cursor-pointer disabled:opacity-50"
            >
              {resetting ? 'Obnovuji...' : 'Resetovat politiku'}
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible 12-state policy matrix */}
      {showMatrix && snapshot && (
        <div
          data-testid="rl-state-matrix"
          className="pt-3 border-t border-[var(--border-subtle)] space-y-2"
        >
          <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            Nejlepší naučená strategie podle stavu (režim : složitost)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {snapshot.bestStrategyByState.map((entry) => {
              const meta = getStrategyMeta(entry.actionId);
              const isActive = entry.stateKey === stateKey;
              return (
                <button
                  key={entry.stateKey}
                  type="button"
                  onClick={() => handleApply(meta)}
                  className={`text-left p-2.5 rounded-[9px] border cursor-pointer transition-colors ${
                    isActive
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {entry.stateKey}
                    </span>
                    <span className="tabular-nums text-[var(--accent-text)]">
                      {entry.confidence} %
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                    {meta.label}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
