import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  MaturityDimensionId,
  ModeBreakdownItem,
  RunSeriesPoint,
  TelemetryDashboardPayload,
  TelemetryModeFilter,
  TelemetryRunStatus,
  TelemetryTimeRange,
} from '../domain/telemetry';
import type { ModelMode, ModuleId } from '../domain/types';
import { fetchTelemetry } from '../services/api';
import { IconDownload } from './Icons';
import { LiveDiagnosticsPanel } from './LiveDiagnosticsPanel';

interface MetricsModuleProps {
  onNavigateModule: (mod: ModuleId) => void;
}

const TIME_RANGES: { id: TelemetryTimeRange; label: string }[] = [
  { id: '24h', label: '24 hodin' },
  { id: '7d', label: '7 dní' },
  { id: '30d', label: '30 dní' },
  { id: 'all', label: 'Vše' },
];

const MODE_FILTERS: { id: TelemetryModeFilter; label: string }[] = [
  { id: 'ALL', label: 'Všechny profily' },
  { id: 'FAST', label: 'FAST' },
  { id: 'DOCS', label: 'DOCS' },
  { id: 'CODE', label: 'CODE' },
  { id: 'REASONING', label: 'REASONING' },
];

function formatNumber(n: number): string {
  return new Intl.NumberFormat('cs-CZ').format(Math.round(n));
}

function formatDurationSec(sec: number): string {
  if (sec < 60) return `${sec} s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return `${mins} min ${remSec} s`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hrs} h ${remMin} min`;
}

function formatStatusCs(status: TelemetryRunStatus): string {
  if (status === 'completed') return 'Dokončeno';
  if (status === 'error') return 'Chyba';
  if (status === 'blocked') return 'Blokováno guardrails';
  return 'Přerušeno';
}

function getStatusColor(status: TelemetryRunStatus): string {
  if (status === 'completed') return 'var(--ok)';
  if (status === 'error') return 'var(--danger)';
  if (status === 'blocked') return 'var(--warn)';
  return 'var(--text-muted)';
}

export const MetricsModule: React.FC<MetricsModuleProps> = ({ onNavigateModule }) => {
  const [metricsTab, setMetricsTab] = useState<'telemetry' | 'diagnostics'>('telemetry');
  const [range, setRange] = useState<TelemetryTimeRange>('all');
  const [modeFilter, setModeFilter] = useState<TelemetryModeFilter>('ALL');
  const [data, setData] = useState<TelemetryDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);

  // Interactive chart inspection state
  const [timelineView, setTimelineView] = useState<'runs' | 'buckets'>('runs');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);
  const [barMetric, setBarMetric] = useState<'tokens' | 'latency' | 'errors'>('tokens');
  const [selectedBarMode, setSelectedBarMode] = useState<ModelMode | null>(null);
  const [selectedDimensionId, setSelectedDimensionId] =
    useState<MaturityDimensionId>('dag_orchestration');

  const loadTelemetry = useCallback(
    async (silent = false) => {
      if (!silent && !data) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError(null);
      try {
        const res = await fetchTelemetry({ range, mode: modeFilter });
        setData(res);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Nepodařilo se načíst telemetrii systému.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [range, modeFilter] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    void loadTelemetry(false);
  }, [loadTelemetry]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void loadTelemetry(true);
    }, 10_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, loadTelemetry]);

  const activeRunPoint: RunSeriesPoint | null = useMemo(() => {
    if (!data || data.runSeries.length === 0) return null;
    if (selectedRunId) {
      const found = data.runSeries.find((r) => r.id === selectedRunId);
      if (found) return found;
    }
    return data.runSeries[data.runSeries.length - 1];
  }, [data, selectedRunId]);

  const activeBucketPoint = useMemo(() => {
    if (!data || data.bucketSeries.length === 0) return null;
    if (selectedBucketKey) {
      const found = data.bucketSeries.find((b) => b.bucketKey === selectedBucketKey);
      if (found) return found;
    }
    return data.bucketSeries[data.bucketSeries.length - 1];
  }, [data, selectedBucketKey]);

  const activeModeBreakdown: ModeBreakdownItem | null = useMemo(() => {
    if (!data) return null;
    if (selectedBarMode) {
      return data.tokens.byMode.find((m) => m.mode === selectedBarMode) ?? null;
    }
    const nonEmpty = data.tokens.byMode.filter((m) => m.runCount > 0);
    if (nonEmpty.length > 0) {
      return nonEmpty.sort((a, b) => b.totalTokens - a.totalTokens)[0];
    }
    return data.tokens.byMode[0] ?? null;
  }, [data, selectedBarMode]);

  const activeDimension = useMemo(() => {
    if (!data) return null;
    return (
      data.agentMaturity.dimensions.find((d) => d.id === selectedDimensionId) ??
      data.agentMaturity.dimensions[0] ??
      null
    );
  }, [data, selectedDimensionId]);

  const handleExportJson = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-telemetry-${data.range}-${data.modeFilter.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ============================================================
  // SVG GEOMETRY FOR CHART 1: LATENCY & ERRORS TIMELINE
  // ============================================================
  const chart1Geometry = useMemo(() => {
    const width = 820;
    const height = 244;
    const padL = 62;
    const padR = 20;
    const padT = 24;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    if (!data) {
      return { width, height, padL, padR, padT, padB, plotW, plotH, maxVal: 1000, runCoords: [], bucketCoords: [], polyline: '', areaPath: '', p95Polyline: '' };
    }

    if (timelineView === 'runs') {
      const pts = data.runSeries;
      const maxLat = Math.max(100, ...pts.map((p) => p.latencyMs));
      const maxVal = Math.ceil(maxLat * 1.15);
      const runCoords = pts.map((p, idx) => {
        const x =
          pts.length === 1
            ? padL + plotW / 2
            : padL + (idx / Math.max(1, pts.length - 1)) * plotW;
        const y = padT + plotH - (p.latencyMs / maxVal) * plotH;
        return { ...p, x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
      });
      const polyline = runCoords.map((c) => `${c.x},${c.y}`).join(' ');
      const areaPath =
        runCoords.length >= 2
          ? `M ${runCoords[0].x} ${padT + plotH} L ${runCoords
              .map((c) => `${c.x} ${c.y}`)
              .join(' L ')} L ${runCoords[runCoords.length - 1].x} ${padT + plotH} Z`
          : '';
      return {
        width,
        height,
        padL,
        padR,
        padT,
        padB,
        plotW,
        plotH,
        maxVal,
        runCoords,
        bucketCoords: [],
        polyline,
        areaPath,
        p95Polyline: '',
      };
    }

    const buckets = data.bucketSeries;
    const maxLat = Math.max(
      100,
      ...buckets.map((b) => Math.max(b.avgLatencyMs, b.p95LatencyMs))
    );
    const maxVal = Math.ceil(maxLat * 1.15);
    const bucketCoords = buckets.map((b, idx) => {
      const x =
        buckets.length === 1
          ? padL + plotW / 2
          : padL + (idx / Math.max(1, buckets.length - 1)) * plotW;
      const yAvg = padT + plotH - (b.avgLatencyMs / maxVal) * plotH;
      const yP95 = padT + plotH - (b.p95LatencyMs / maxVal) * plotH;
      return {
        ...b,
        x: Number(x.toFixed(1)),
        yAvg: Number(yAvg.toFixed(1)),
        yP95: Number(yP95.toFixed(1)),
      };
    });
    const polyline = bucketCoords.map((c) => `${c.x},${c.yAvg}`).join(' ');
    const p95Polyline = bucketCoords.map((c) => `${c.x},${c.yP95}`).join(' ');
    const areaPath =
      bucketCoords.length >= 2
        ? `M ${bucketCoords[0].x} ${padT + plotH} L ${bucketCoords
            .map((c) => `${c.x} ${c.yAvg}`)
            .join(' L ')} L ${bucketCoords[bucketCoords.length - 1].x} ${padT + plotH} Z`
        : '';

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      maxVal,
      runCoords: [],
      bucketCoords,
      polyline,
      areaPath,
      p95Polyline,
    };
  }, [data, timelineView]);

  // ============================================================
  // SVG GEOMETRY FOR CHART 3: 5-AXIS NEXT-GEN AGENT MATURITY RADAR
  // ============================================================
  const radarGeometry = useMemo(() => {
    const cx = 210;
    const cy = 148;
    const radius = 78;
    const dims = data?.agentMaturity.dimensions ?? [];
    const total = Math.max(5, dims.length);

    const pointFor = (idx: number, pct: number) => {
      const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / total;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const r = (Math.max(0, Math.min(100, pct)) / 100) * radius;
      const textAnchor: 'start' | 'middle' | 'end' =
        cos > 0.25 ? 'start' : cos < -0.25 ? 'end' : 'middle';
      const labelDy = sin < -0.5 ? '-0.35em' : sin > 0.5 ? '0.9em' : '0.35em';
      return {
        x: Number((cx + r * cos).toFixed(1)),
        y: Number((cy + r * sin).toFixed(1)),
        labelX: Number((cx + (radius + 16) * cos).toFixed(1)),
        labelY: Number((cy + (radius + 16) * sin).toFixed(1)),
        textAnchor,
        labelDy,
      };
    };

    const rings = [25, 50, 75, 100].map((level) => ({
      level,
      points: Array.from({ length: total }, (_, idx) => {
        const pt = pointFor(idx, level);
        return `${pt.x},${pt.y}`;
      }).join(' '),
    }));

    const axes = dims.map((dim, idx) => {
      const outer = pointFor(idx, 100);
      const basePt = pointFor(idx, dim.architectureBasePct);
      const actualPt = pointFor(idx, dim.scorePct);
      return {
        dim,
        outer,
        basePt,
        actualPt,
      };
    });

    const basePolygon = axes.map((a) => `${a.basePt.x},${a.basePt.y}`).join(' ');
    const actualPolygon = axes.map((a) => `${a.actualPt.x},${a.actualPt.y}`).join(' ');

    return { cx, cy, radius, rings, axes, basePolygon, actualPolygon };
  }, [data]);

  return (
    <div className="p-4 sm:p-6 max-w-[1200px] mx-auto space-y-6" data-testid="metrics-panel">
      {/* Header & Filter Controls */}
      <div className="border-b border-[var(--border-subtle)] pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
            Telemetrie a diagnostika výkonnosti
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">
            Systémové metriky a výkonnost AI agenta
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1 max-w-2xl">
            Živá analýza latence běhů, spotřeby tokenů, chybovosti a plnohodnotnosti AI agenta nad perzistentní databází pracovního prostoru.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Sekce metrik a diagnostiky"
            className="inline-flex items-center p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={metricsTab === 'telemetry'}
              data-testid="metrics-tab-telemetry"
              onClick={() => setMetricsTab('telemetry')}
              className={`px-3 py-1.5 text-xs font-medium rounded-[7px] cursor-pointer ${
                metricsTab === 'telemetry'
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              Telemetrie výkonnosti
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={metricsTab === 'diagnostics'}
              data-testid="metrics-tab-diagnostics"
              onClick={() => setMetricsTab('diagnostics')}
              className={`px-3 py-1.5 text-xs font-medium rounded-[7px] cursor-pointer ${
                metricsTab === 'diagnostics'
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              Live diagnostika & Audit Log
            </button>
          </div>

          {metricsTab === 'telemetry' && (
            <>
              <button
                type="button"
                data-testid="metrics-autorefresh-btn"
                aria-pressed={autoRefresh}
                onClick={() => setAutoRefresh((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-[9px] border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  autoRefresh
                    ? 'border-[var(--accent-text)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {autoRefresh ? 'Živé obnovení (10 s) zapnuto' : 'Živé obnovení (10 s)'}
              </button>

              <button
                type="button"
                data-testid="metrics-refresh-btn"
                disabled={refreshing}
                onClick={() => void loadTelemetry(true)}
                className="px-3 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {refreshing ? 'Obnovuji...' : 'Obnovit data'}
              </button>

              <button
                type="button"
                data-testid="metrics-export-btn"
                disabled={!data}
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[9px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <IconDownload className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
            </>
          )}
        </div>
      </div>

      {metricsTab === 'diagnostics' ? (
        <LiveDiagnosticsPanel />
      ) : (
        <>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Časový rozsah"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          {TIME_RANGES.map((r) => {
            const active = range === r.id;
            return (
              <button
                key={r.id}
                type="button"
                data-testid={`metrics-range-${r.id}`}
                aria-pressed={active}
                onClick={() => setRange(r.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-[7px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {r.label}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Filtr modelového profilu"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          {MODE_FILTERS.map((m) => {
            const active = modeFilter === m.id;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`metrics-mode-${m.id}`}
                aria-pressed={active}
                onClick={() => setModeFilter(m.id)}
                className={`px-2.5 py-1.5 text-xs font-mono rounded-[7px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-soft)] flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadTelemetry(false)}
            className="px-3 py-1.5 font-semibold rounded-[8px] border border-[var(--danger-border)] bg-[var(--bg-surface)] cursor-pointer"
          >
            Zkusit znovu
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-4" aria-busy="true" aria-label="Načítám systémové metriky">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              >
                <div className="h-3 w-28 rounded bg-[var(--bg-elevated)]" />
                <div className="h-7 w-24 rounded bg-[var(--bg-elevated)] mt-3" />
                <div className="h-3 w-40 rounded bg-[var(--bg-elevated)] mt-3" />
              </div>
            ))}
          </div>
          <div className="h-72 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
        </div>
      ) : data ? (
        <>
          {/* 4-Column KPI Summary Strip */}
          <section
            aria-label="Přehled klíčových metrik"
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
          >
            <div
              data-testid="kpi-latency"
              className="p-4 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-1.5"
            >
              <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Latence běhů (p95)
              </div>
              <div className="font-display text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                {formatNumber(data.latency.p95Ms)} ms
              </div>
              <div className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                Průměr {formatNumber(data.latency.avgMs)} ms · p50 {formatNumber(data.latency.p50Ms)} ms · {data.latency.count} běhů
              </div>
            </div>

            <div
              data-testid="kpi-tokens"
              className="p-4 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-1.5"
            >
              <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Spotřeba tokenů
              </div>
              <div className="font-display text-2xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
                {formatNumber(data.tokens.totalTokens)} tok
              </div>
              <div className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                Vstup {formatNumber(data.tokens.inputTokens)} · Výstup {formatNumber(data.tokens.outputTokens)} · ${data.tokens.estimatedCostUsd.toFixed(4)}
              </div>
            </div>

            <div
              data-testid="kpi-errors"
              className="p-4 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-1.5"
            >
              <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Chybovost a guardrails
              </div>
              <div
                className="font-display text-2xl font-bold font-mono tabular-nums"
                style={{
                  color:
                    data.errors.errorRatePct > 10
                      ? 'var(--danger)'
                      : data.errors.errorRatePct > 0
                        ? 'var(--warn)'
                        : 'var(--ok)',
                }}
              >
                {data.errors.errorRatePct.toFixed(1)} %
              </div>
              <div className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                Chyby {data.errors.errorRuns} · Blokace {data.errors.blockedRuns} · Úspěch {data.errors.successRatePct.toFixed(1)} %
              </div>
            </div>

            <div
              data-testid="kpi-maturity"
              className="p-4 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-1.5"
            >
              <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Next-Gen plnohodnotnost agenta
              </div>
              <div className="font-display text-2xl font-bold font-mono tabular-nums text-[var(--accent-text)]">
                {data.agentMaturity.overallScorePct} %
              </div>
              <div className="text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                Úlohy {data.agentMaturity.completedTasks}/{data.agentMaturity.totalTasks} · Čeká {data.agentMaturity.awaitingApprovalTasks} · Dead-letter {data.agentMaturity.deadLetterTasks}
              </div>
            </div>
          </section>

          {/* Primary Focal Interactive Chart: Latency & Error Rate Timeline */}
          <section
            aria-label="Graf latence a chybovosti v čase"
            className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold">
                  Latence a spolehlivost v čase
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Najeďte nebo klikněte na bod v grafu pro zobrazení modelu, latence, tokenů a bezpečnostního stavu.
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] self-start sm:self-auto">
                <button
                  type="button"
                  data-testid="timeline-view-runs"
                  aria-pressed={timelineView === 'runs'}
                  onClick={() => setTimelineView('runs')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-[6px] whitespace-nowrap cursor-pointer ${
                    timelineView === 'runs'
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                      : 'text-[var(--text-secondary)] border border-transparent'
                  }`}
                >
                  Po bězích ({data.runSeries.length})
                </button>
                <button
                  type="button"
                  data-testid="timeline-view-buckets"
                  aria-pressed={timelineView === 'buckets'}
                  onClick={() => setTimelineView('buckets')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-[6px] whitespace-nowrap cursor-pointer ${
                    timelineView === 'buckets'
                      ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                      : 'text-[var(--text-secondary)] border border-transparent'
                  }`}
                >
                  Časové intervaly ({data.bucketSeries.length})
                </button>
              </div>
            </div>

            {data.runSeries.length === 0 ? (
              <div className="p-6 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-center space-y-3">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Pro zvolený filtr nejsou v databázi zatím žádné zaznamenané běhy.
                </p>
                <p className="text-xs text-[var(--text-secondary)] max-w-lg mx-auto">
                  Odešlete zprávu v modulu Chat a router, spusťte dotaz ve znalostní bázi nebo naplánujte DAG úlohu v Pipeline Titan Core a grafy se okamžitě naplní živou telemetrií.
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigateModule('chat')}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-[9px] bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
                  >
                    Otevřít Chat a router
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateModule('pipeline')}
                    className="px-3.5 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    Naplánovat úlohu v Pipeline
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="w-full overflow-hidden">
                  <svg
                    viewBox={`0 0 ${chart1Geometry.width} ${chart1Geometry.height}`}
                    className="w-full h-auto block select-none"
                    role="img"
                    aria-label="Interaktivní graf latence a chybovosti běhů"
                    data-testid="latency-timeline-svg"
                  >
                    <defs>
                      <linearGradient id="nexusLatencyGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>

                    {/* Grid lines and Y ticks */}
                    {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                      const y =
                        chart1Geometry.padT +
                        chart1Geometry.plotH -
                        ratio * chart1Geometry.plotH;
                      const val = Math.round(ratio * chart1Geometry.maxVal);
                      return (
                        <g key={ratio}>
                          <line
                            x1={chart1Geometry.padL}
                            y1={y}
                            x2={chart1Geometry.width - chart1Geometry.padR}
                            y2={y}
                            stroke="var(--border-subtle)"
                            strokeDasharray={ratio === 0 ? undefined : '4 4'}
                            strokeWidth="1"
                          />
                          <text
                            x={chart1Geometry.padL - 8}
                            y={y + 4}
                            textAnchor="end"
                            fill="var(--text-muted)"
                            fontSize="11"
                            className="font-mono tabular-nums"
                          >
                            {formatNumber(val)}
                          </text>
                        </g>
                      );
                    })}

                    <text
                      x={chart1Geometry.padL - 8}
                      y={13}
                      textAnchor="end"
                      fill="var(--text-muted)"
                      fontSize="10"
                      className="font-mono"
                    >
                      ms
                    </text>

                    {/* Area & Curve */}
                    {chart1Geometry.areaPath && (
                      <path d={chart1Geometry.areaPath} fill="url(#nexusLatencyGrad)" />
                    )}

                    {chart1Geometry.p95Polyline && (
                      <polyline
                        fill="none"
                        stroke="var(--warn)"
                        strokeWidth="1.75"
                        strokeDasharray="5 4"
                        points={chart1Geometry.p95Polyline}
                      />
                    )}

                    {chart1Geometry.polyline && (
                      <polyline
                        fill="none"
                        stroke="var(--accent-text)"
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        points={chart1Geometry.polyline}
                      />
                    )}

                    {/* Interactive Run Nodes */}
                    {timelineView === 'runs' &&
                      chart1Geometry.runCoords.map((pt) => {
                        const isSelected = activeRunPoint?.id === pt.id;
                        const fillColor = getStatusColor(pt.status);
                        return (
                          <g key={pt.id}>
                            {isSelected && (
                              <line
                                x1={pt.x}
                                y1={chart1Geometry.padT}
                                x2={pt.x}
                                y2={chart1Geometry.padT + chart1Geometry.plotH}
                                stroke="var(--border-strong)"
                                strokeDasharray="3 3"
                                strokeWidth="1"
                              />
                            )}
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={isSelected ? 6 : 4}
                              fill={fillColor}
                              stroke="var(--bg-surface)"
                              strokeWidth="1.75"
                            />
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={14}
                              fill="transparent"
                              tabIndex={0}
                              role="button"
                              aria-label={`Běh ${pt.index}: ${pt.model}, latence ${pt.latencyMs} ms, stav ${formatStatusCs(pt.status)}`}
                              className="cursor-pointer"
                              onMouseEnter={() => setSelectedRunId(pt.id)}
                              onFocus={() => setSelectedRunId(pt.id)}
                              onClick={() => setSelectedRunId(pt.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedRunId(pt.id);
                                }
                              }}
                            />
                            {(pt.index === 1 ||
                              pt.index === chart1Geometry.runCoords.length ||
                              pt.index % Math.max(1, Math.ceil(chart1Geometry.runCoords.length / 5)) === 0) && (
                              <text
                                x={pt.x}
                                y={chart1Geometry.height - 10}
                                textAnchor="middle"
                                fill="var(--text-muted)"
                                fontSize="10"
                                className="font-mono tabular-nums"
                              >
                                #{pt.index}
                              </text>
                            )}
                          </g>
                        );
                      })}

                    {/* Interactive Bucket Nodes */}
                    {timelineView === 'buckets' &&
                      chart1Geometry.bucketCoords.map((b, idx) => {
                        const isSelected = activeBucketPoint?.bucketKey === b.bucketKey;
                        const hasErrors = b.errorCount > 0;
                        return (
                          <g key={b.bucketKey}>
                            {isSelected && (
                              <line
                                x1={b.x}
                                y1={chart1Geometry.padT}
                                x2={b.x}
                                y2={chart1Geometry.padT + chart1Geometry.plotH}
                                stroke="var(--border-strong)"
                                strokeDasharray="3 3"
                                strokeWidth="1"
                              />
                            )}
                            <circle
                              cx={b.x}
                              cy={b.yAvg}
                              r={isSelected ? 6 : 4}
                              fill={hasErrors ? 'var(--danger)' : 'var(--accent-text)'}
                              stroke="var(--bg-surface)"
                              strokeWidth="1.75"
                            />
                            <circle
                              cx={b.x}
                              cy={b.yP95}
                              r={isSelected ? 4.5 : 3}
                              fill="var(--warn)"
                            />
                            <circle
                              cx={b.x}
                              cy={b.yAvg}
                              r={15}
                              fill="transparent"
                              tabIndex={0}
                              role="button"
                              aria-label={`Interval ${b.label}: průměr ${b.avgLatencyMs} ms, p95 ${b.p95LatencyMs} ms, chyb ${b.errorCount}`}
                              className="cursor-pointer"
                              onMouseEnter={() => setSelectedBucketKey(b.bucketKey)}
                              onFocus={() => setSelectedBucketKey(b.bucketKey)}
                              onClick={() => setSelectedBucketKey(b.bucketKey)}
                            />
                            {(idx === 0 ||
                              idx === chart1Geometry.bucketCoords.length - 1 ||
                              idx % Math.max(1, Math.ceil(chart1Geometry.bucketCoords.length / 6)) === 0) && (
                              <text
                                x={b.x}
                                y={chart1Geometry.height - 10}
                                textAnchor="middle"
                                fill="var(--text-muted)"
                                fontSize="10"
                                className="font-mono tabular-nums"
                              >
                                {b.label}
                              </text>
                            )}
                          </g>
                        );
                      })}
                  </svg>
                </div>

                {/* Live Inspector Bar under Timeline SVG */}
                <div
                  data-testid="timeline-inspector"
                  className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  {timelineView === 'runs' && activeRunPoint ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Vybraný běh #{activeRunPoint.index}
                        </span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--text-secondary)]">{activeRunPoint.label}</span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--accent-text)]">{activeRunPoint.model}</span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                        <span className="text-[var(--text-secondary)]">Profil {activeRunPoint.preset}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                        <span>Latence: <strong>{formatNumber(activeRunPoint.latencyMs)} ms</strong></span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                        <span>Tokeny: <strong>{activeRunPoint.inputTokens} / {activeRunPoint.outputTokens}</strong></span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                        <span style={{ color: getStatusColor(activeRunPoint.status) }}>
                          {formatStatusCs(activeRunPoint.status)}
                        </span>
                      </div>
                    </>
                  ) : timelineView === 'buckets' && activeBucketPoint ? (
                    <>
                      <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Interval {activeBucketPoint.label}
                        </span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                        <span>Počet běhů: {activeBucketPoint.runCount}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                        <span>Průměr: <strong>{activeBucketPoint.avgLatencyMs} ms</strong></span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                        <span>p95: <strong>{activeBucketPoint.p95LatencyMs} ms</strong></span>
                        <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                        <span>Chybovost: <strong>{activeBucketPoint.errorRatePct} %</strong></span>
                      </div>
                    </>
                  ) : null}
                </div>
              </>
            )}
          </section>

          {/* 2-Column Interactive Split: Token Usage Bars & Next-Gen Agent Maturity Radar */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left: Token Usage & Model Profile Comparison */}
            <section
              aria-label="Spotřeba tokenů podle modelového profilu"
              className="xl:col-span-7 p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
            >
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold">
                      Token Usage a výkon podle profilu
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Kliknutím na sloupec zobrazíte detail profilu FAST, DOCS, CODE nebo REASONING.
                    </p>
                  </div>

                  <div className="inline-flex items-center gap-1 p-1 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] self-start">
                    {[
                      { id: 'tokens', label: 'Tokeny' },
                      { id: 'latency', label: 'Latence' },
                      { id: 'errors', label: 'Chybovost' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`bar-metric-${opt.id}`}
                        aria-pressed={barMetric === opt.id}
                        onClick={() => setBarMetric(opt.id as 'tokens' | 'latency' | 'errors')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-[6px] whitespace-nowrap cursor-pointer ${
                          barMetric === opt.id
                            ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                            : 'text-[var(--text-secondary)] border border-transparent'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Interactive SVG Bar Chart */}
                <div className="w-full">
                  <svg
                    viewBox="0 0 560 225"
                    className="w-full h-auto block select-none"
                    role="img"
                    aria-label="Sloupcový graf výkonu podle profilu modelu"
                    data-testid="mode-bars-svg"
                  >
                    {(() => {
                      const padL = 62;
                      const padR = 16;
                      const padT = 28;
                      const padB = 34;
                      const plotW = 560 - padL - padR;
                      const plotH = 225 - padT - padB;
                      const items = data.tokens.byMode;

                      const rawMax =
                        barMetric === 'tokens'
                          ? Math.max(100, ...items.map((i) => i.totalTokens))
                          : barMetric === 'latency'
                            ? Math.max(200, ...items.map((i) => i.avgLatencyMs))
                            : Math.max(10, ...items.map((i) => i.errorRatePct));
                      const maxVal = Math.ceil(rawMax * 1.18);

                      const colW = plotW / Math.max(1, items.length);

                      return (
                        <>
                          {[0, 0.5, 1].map((ratio) => {
                            const y = padT + plotH - ratio * plotH;
                            const labelVal = Math.round(ratio * maxVal);
                            return (
                              <g key={ratio}>
                                <line
                                  x1={padL}
                                  y1={y}
                                  x2={560 - padR}
                                  y2={y}
                                  stroke="var(--border-subtle)"
                                  strokeDasharray={ratio === 0 ? undefined : '4 4'}
                                />
                                <text
                                  x={padL - 8}
                                  y={y + 4}
                                  textAnchor="end"
                                  fill="var(--text-muted)"
                                  fontSize="10"
                                  className="font-mono tabular-nums"
                                >
                                  {barMetric === 'errors' ? `${labelVal}%` : formatNumber(labelVal)}
                                </text>
                              </g>
                            );
                          })}

                          {items.map((item, idx) => {
                            const barW = Math.min(64, colW * 0.54);
                            const x = padL + idx * colW + (colW - barW) / 2;
                            const isSelected = activeModeBreakdown?.mode === item.mode;

                            if (barMetric === 'tokens') {
                              const totalH = (item.totalTokens / maxVal) * plotH;
                              const inH = (item.inputTokens / maxVal) * plotH;
                              const outH = Math.max(0, totalH - inH);
                              const yOut = padT + plotH - totalH;
                              const yIn = padT + plotH - inH;
                              return (
                                <g
                                  key={item.mode}
                                  role="button"
                                  tabIndex={0}
                                  aria-label={`${item.mode}: vstup ${item.inputTokens} tokenů, výstup ${item.outputTokens} tokenů`}
                                  className="cursor-pointer"
                                  onClick={() => setSelectedBarMode(item.mode)}
                                  onMouseEnter={() => setSelectedBarMode(item.mode)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      setSelectedBarMode(item.mode);
                                    }
                                  }}
                                >
                                  <rect
                                    x={x - 6}
                                    y={padT}
                                    width={barW + 12}
                                    height={plotH}
                                    rx="6"
                                    fill={isSelected ? 'var(--bg-elevated)' : 'transparent'}
                                  />
                                  {/* Output tokens top segment */}
                                  <rect
                                    x={x}
                                    y={yOut}
                                    width={barW}
                                    height={Math.max(item.outputTokens > 0 ? 3 : 0, outH)}
                                    rx="4"
                                    fill="var(--accent)"
                                  />
                                  {/* Input tokens bottom segment */}
                                  <rect
                                    x={x}
                                    y={yIn}
                                    width={barW}
                                    height={Math.max(item.inputTokens > 0 ? 3 : 0, inH)}
                                    rx="4"
                                    fill="var(--text-secondary)"
                                    opacity="0.72"
                                  />
                                  <text
                                    x={x + barW / 2}
                                    y={Math.max(16, yOut - 7)}
                                    textAnchor="middle"
                                    fill="var(--text-primary)"
                                    fontSize="10"
                                    className="font-mono tabular-nums"
                                  >
                                    {formatNumber(item.totalTokens)}
                                  </text>
                                  <text
                                    x={x + barW / 2}
                                    y={225 - 10}
                                    textAnchor="middle"
                                    fill={isSelected ? 'var(--accent-text)' : 'var(--text-secondary)'}
                                    fontSize="11"
                                    fontWeight={isSelected ? '700' : '500'}
                                    className="font-mono"
                                  >
                                    {item.mode}
                                  </text>
                                </g>
                              );
                            }

                            const rawVal =
                              barMetric === 'latency' ? item.avgLatencyMs : item.errorRatePct;
                            const barH = (rawVal / maxVal) * plotH;
                            const yBar = padT + plotH - barH;
                            const barFill =
                              barMetric === 'errors'
                                ? rawVal > 0
                                  ? 'var(--danger)'
                                  : 'var(--ok)'
                                : 'var(--accent-text)';

                            return (
                              <g
                                key={item.mode}
                                role="button"
                                tabIndex={0}
                                aria-label={`${item.mode}: ${barMetric === 'latency' ? `${item.avgLatencyMs} ms` : `${item.errorRatePct} %`}`}
                                className="cursor-pointer"
                                onClick={() => setSelectedBarMode(item.mode)}
                                onMouseEnter={() => setSelectedBarMode(item.mode)}
                              >
                                <rect
                                  x={x - 6}
                                  y={padT}
                                  width={barW + 12}
                                  height={plotH}
                                  rx="6"
                                  fill={isSelected ? 'var(--bg-elevated)' : 'transparent'}
                                />
                                <rect
                                  x={x}
                                  y={yBar}
                                  width={barW}
                                  height={Math.max(rawVal > 0 ? 4 : 2, barH)}
                                  rx="4"
                                  fill={barFill}
                                />
                                <text
                                  x={x + barW / 2}
                                  y={Math.max(16, yBar - 7)}
                                  textAnchor="middle"
                                  fill="var(--text-primary)"
                                  fontSize="10"
                                  className="font-mono tabular-nums"
                                >
                                  {barMetric === 'latency' ? `${formatNumber(item.avgLatencyMs)} ms` : `${item.errorRatePct} %`}
                                </text>
                                <text
                                  x={x + barW / 2}
                                  y={225 - 10}
                                  textAnchor="middle"
                                  fill={isSelected ? 'var(--accent-text)' : 'var(--text-secondary)'}
                                  fontSize="11"
                                  fontWeight={isSelected ? '700' : '500'}
                                  className="font-mono"
                                >
                                  {item.mode}
                                </text>
                              </g>
                            );
                          })}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              </div>

              {/* Legend & Selected Mode Breakdown */}
              <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                  <span>
                    {barMetric === 'tokens'
                      ? 'Spodní část: Vstupní tokeny · Horní část: Výstupní tokeny'
                      : barMetric === 'latency'
                        ? 'Průměrná latence v ms podle profilu routeru'
                        : 'Podíl neúspěšných běhů (%) podle profilu'}
                  </span>
                  {activeModeBreakdown && (
                    <button
                      type="button"
                      onClick={() => setModeFilter(activeModeBreakdown.mode)}
                      className="text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Filtrovat profil {activeModeBreakdown.mode}
                    </button>
                  )}
                </div>

                {activeModeBreakdown && (
                  <div
                    data-testid="mode-bar-detail"
                    className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums"
                  >
                    <div>
                      <div className="text-[var(--text-muted)] whitespace-nowrap">Profil</div>
                      <div className="font-bold text-[var(--accent-text)] mt-0.5 whitespace-nowrap">
                        {activeModeBreakdown.mode} ({activeModeBreakdown.runCount}x)
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)] whitespace-nowrap">Vstup / Výstup</div>
                      <div className="font-semibold mt-0.5 whitespace-nowrap">
                        {formatNumber(activeModeBreakdown.inputTokens)} / {formatNumber(activeModeBreakdown.outputTokens)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)] whitespace-nowrap">Průměr latence</div>
                      <div className="font-semibold mt-0.5 whitespace-nowrap">
                        {formatNumber(activeModeBreakdown.avgLatencyMs)} ms
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)] whitespace-nowrap">Chyby · Cena</div>
                      <div className="font-semibold mt-0.5 whitespace-nowrap">
                        {activeModeBreakdown.errorRatePct} % · ${activeModeBreakdown.estimatedCostUsd.toFixed(4)}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Right: Next-Gen AI Agent Maturity Interactive Radar Chart */}
            <section
              aria-label="Next-Gen plnohodnotnost AI agenta"
              className="xl:col-span-5 p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-bold">
                      Next-Gen plnohodnotnost agenta
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Architektonická připravenost (přerušovaně) a ověřená provozní data z databáze.
                    </p>
                  </div>
                  <div className="font-display text-xl font-bold font-mono tabular-nums text-[var(--accent-text)] shrink-0">
                    {data.agentMaturity.overallScorePct} %
                  </div>
                </div>

                {/* Custom SVG 5-Axis Radar Chart */}
                <div className="mt-2 flex justify-center">
                  <svg
                    viewBox="0 0 420 286"
                    className="w-full max-w-[380px] h-auto block select-none"
                    role="img"
                    aria-label="Radarový graf pěti dimenzí plnohodnotnosti AI agenta"
                    data-testid="agent-maturity-radar-svg"
                  >
                    {radarGeometry.rings.map((ring) => (
                      <polygon
                        key={ring.level}
                        points={ring.points}
                        fill="none"
                        stroke="var(--border-subtle)"
                        strokeWidth="1"
                      />
                    ))}

                    {radarGeometry.axes.map(({ dim, outer }) => (
                      <line
                        key={dim.id}
                        x1={radarGeometry.cx}
                        y1={radarGeometry.cy}
                        x2={outer.x}
                        y2={outer.y}
                        stroke="var(--border-subtle)"
                        strokeWidth="1"
                      />
                    ))}

                    {/* Architectural baseline polygon */}
                    {radarGeometry.basePolygon && (
                      <polygon
                        points={radarGeometry.basePolygon}
                        fill="none"
                        stroke="var(--text-muted)"
                        strokeWidth="1.25"
                        strokeDasharray="4 3"
                      />
                    )}

                    {/* Measured Maturity Polygon */}
                    {radarGeometry.actualPolygon && (
                      <polygon
                        points={radarGeometry.actualPolygon}
                        fill="var(--accent)"
                        fillOpacity="0.22"
                        stroke="var(--accent-text)"
                        strokeWidth="2.2"
                      />
                    )}

                    {/* Interactive Axis Labels & Vertices */}
                    {radarGeometry.axes.map(({ dim, actualPt, outer }) => {
                      const isSelected = activeDimension?.id === dim.id;
                      return (
                        <g
                          key={dim.id}
                          role="button"
                          tabIndex={0}
                          aria-label={`${dim.label}: ${dim.scorePct} procent`}
                          className="cursor-pointer"
                          onClick={() => setSelectedDimensionId(dim.id)}
                          onMouseEnter={() => setSelectedDimensionId(dim.id)}
                          onFocus={() => setSelectedDimensionId(dim.id)}
                        >
                          <text
                            x={outer.labelX}
                            y={outer.labelY}
                            dy={outer.labelDy}
                            textAnchor={outer.textAnchor}
                            fill={isSelected ? 'var(--accent-text)' : 'var(--text-secondary)'}
                            fontSize="10.5"
                            fontWeight={isSelected ? '700' : '500'}
                            className="font-mono"
                          >
                            {dim.shortLabel}
                          </text>
                          <circle
                            cx={actualPt.x}
                            cy={actualPt.y}
                            r={isSelected ? 6 : 4}
                            fill={isSelected ? 'var(--accent)' : 'var(--accent-text)'}
                            stroke="var(--bg-surface)"
                            strokeWidth="1.5"
                          />
                          <circle cx={actualPt.x} cy={actualPt.y} r={14} fill="transparent" />
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>

              {/* Dimension Selector List & Evidence */}
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <div className="space-y-1">
                  {data.agentMaturity.dimensions.map((dim) => {
                    const isSelected = activeDimension?.id === dim.id;
                    return (
                      <button
                        key={dim.id}
                        type="button"
                        data-testid={`maturity-dim-${dim.id}`}
                        onClick={() => setSelectedDimensionId(dim.id)}
                        className={`w-full px-2.5 py-1.5 rounded-[8px] flex items-center justify-between gap-2 text-left text-xs border cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'
                            : 'border-transparent hover:bg-[var(--bg-elevated)]'
                        }`}
                      >
                        <span className="truncate text-[var(--text-primary)] font-medium">
                          {dim.label}
                        </span>
                        <span className="font-mono tabular-nums text-[var(--accent-text)] shrink-0">
                          {dim.scorePct} %
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activeDimension && (
                  <div
                    data-testid="maturity-dim-detail"
                    className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono tabular-nums">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {activeDimension.shortLabel}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        Základ {activeDimension.architectureBasePct} % + Provoz {activeDimension.runtimeEvidencePct} %
                      </span>
                    </div>
                    <p className="text-[var(--text-secondary)]">
                      {activeDimension.evidenceSummary}
                    </p>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Bottom Split: Recent Runs Table & System Runtime Health */}
          <div className="grid grid-cols-1 2xl:grid-cols-12 gap-5">
            {/* Recent Runs Ledger */}
            <section
              aria-label="Historie posledních běhů"
              className="2xl:col-span-8 p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold">
                  Poslední měřené běhy ({data.runSeries.length})
                </h2>
                <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                  Min {formatNumber(data.latency.minMs)} ms · Max {formatNumber(data.latency.maxMs)} ms
                </span>
              </div>

              {data.runSeries.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)] py-4">
                  Zatím nejsou zaznamenány žádné běhy pro zadané filtry.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] font-mono text-[11px] uppercase text-[var(--text-muted)]">
                        <th className="py-2 pr-2.5 font-medium">Čas</th>
                        <th className="py-2 pr-2.5 font-medium">Model</th>
                        <th className="py-2 pr-2.5 font-medium">Profil</th>
                        <th className="py-2 pr-2.5 text-right font-medium">Latence</th>
                        <th className="py-2 pr-2.5 text-right font-medium">Tokeny</th>
                        <th className="py-2 text-right font-medium">Stav</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                      {[...data.runSeries].reverse().slice(0, 10).map((run) => {
                        const isSelected = activeRunPoint?.id === run.id;
                        return (
                          <tr
                            key={run.id}
                            onClick={() => setSelectedRunId(run.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-[var(--bg-elevated)]' : 'hover:bg-[var(--bg-elevated)]'
                            }`}
                          >
                            <td className="py-2.5 pr-2.5 text-[var(--text-secondary)] whitespace-nowrap">
                              {run.label}
                            </td>
                            <td className="py-2.5 pr-2.5 text-[var(--text-primary)] max-w-[140px] truncate">
                              {run.model}
                            </td>
                            <td className="py-2.5 pr-2.5 text-[var(--text-secondary)] whitespace-nowrap">
                              {run.preset}
                            </td>
                            <td className="py-2.5 pr-2.5 text-right text-[var(--text-primary)] whitespace-nowrap">
                              {formatNumber(run.latencyMs)} ms
                            </td>
                            <td className="py-2.5 pr-2.5 text-right text-[var(--text-secondary)] whitespace-nowrap">
                              {run.inputTokens}/{run.outputTokens}
                            </td>
                            <td
                              className="py-2.5 text-right whitespace-nowrap font-semibold"
                              style={{ color: getStatusColor(run.status) }}
                            >
                              {formatStatusCs(run.status)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* System & Queue Runtime Diagnostics */}
            <section
              aria-label="Zdraví serveru a fronty agenta"
              className="2xl:col-span-4 p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3"
            >
              <h2 className="font-display text-base font-bold">
                Systémové jádro a fronta
              </h2>

              <dl className="divide-y divide-[var(--border-subtle)] text-xs font-mono tabular-nums">
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Databáze SQLite</dt>
                  <dd className="text-[var(--ok)] font-semibold">
                    {data.system.dbStatus === 'ready' ? 'Připravena' : 'Nedostupná'} · {Math.max(1, Math.round(data.system.dbSizeBytes / 1024))} KB
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Paměť RSS / Heap</dt>
                  <dd className="text-[var(--text-primary)]">
                    {data.system.rssMb} MB / {data.system.heapUsedMb} MB
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Doba běhu serveru</dt>
                  <dd className="text-[var(--text-primary)]">
                    {formatDurationSec(data.system.uptimeSec)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">AI proxy (Gemini)</dt>
                  <dd
                    style={{
                      color: data.system.aiConfigured ? 'var(--ok)' : 'var(--warn)',
                    }}
                  >
                    {data.system.aiConfigured ? 'Aktivní na serveru' : 'Klíč nenastaven'}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Fronta AI agenta</dt>
                  <dd className="text-[var(--text-primary)]">
                    Běží {data.system.queueMetrics.running} · Čeká {data.system.queueMetrics.awaitingApproval} · DLQ {data.system.queueMetrics.deadLetter}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Znalostní báze</dt>
                  <dd className="text-[var(--text-primary)]">
                    {data.system.workspaceDocsCount} dok. · {data.system.workspaceChunksCount} bloků
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Denní kvóta účtu</dt>
                  <dd className="text-[var(--text-primary)]">
                    {data.system.userUsedToday} / {data.system.userDailyQuota}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </>
      ) : null}
        </>
      )}
    </div>
  );
};
