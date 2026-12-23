import type { AgentAutonomyLevel, AgentModelTier, AgentTaskStatus } from './agentCore.ts';
import { estimateCostUsd } from './guardrails.ts';
import type { ModelMode } from './types.ts';

export type TelemetryTimeRange = '24h' | '7d' | '30d' | 'all';
export type TelemetryModeFilter = 'ALL' | ModelMode;
export type TelemetryRunStatus = 'completed' | 'aborted' | 'blocked' | 'error';

export interface RunTelemetryRecord {
  id: string;
  threadId: string | null;
  model: string;
  preset: ModelMode;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  status: TelemetryRunStatus;
  safetyFlags: string[];
  createdAt: string;
}

export interface AgentTaskTelemetryRecord {
  id: string;
  goal: string;
  mode: AgentModelTier;
  autonomyLevel: AgentAutonomyLevel;
  status: AgentTaskStatus;
  usedTokens: number;
  maxBudgetTokens: number;
  stepCount: number;
  completedStepCount: number;
  hasVerifierReport: boolean;
  verifierPassed: boolean;
  hasSandboxResult: boolean;
  sandboxExitCode: number | null;
  sandboxTimedOut: boolean;
  sandboxOomKilled: boolean;
  sandboxPolicyBlocked: boolean;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SystemRuntimeTelemetry {
  uptimeSec: number;
  rssMb: number;
  heapUsedMb: number;
  heapTotalMb: number;
  dbStatus: 'ready' | 'unavailable';
  dbSizeBytes: number;
  aiConfigured: boolean;
  userDailyQuota: number;
  userUsedToday: number;
  activeThreadsCount: number;
  workspaceDocsCount: number;
  workspaceChunksCount: number;
  queueMetrics: {
    queued: number;
    running: number;
    awaitingApproval: number;
    deadLetter: number;
  };
}

export interface LatencySummary {
  count: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
}

export interface ModeBreakdownItem {
  mode: ModelMode;
  runCount: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
  errorCount: number;
  blockedCount: number;
  errorRatePct: number;
}

export interface TokenUsageSummary {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  avgTokensPerRun: number;
  byMode: ModeBreakdownItem[];
}

export interface ErrorRateSummary {
  totalRuns: number;
  completedRuns: number;
  errorRuns: number;
  blockedRuns: number;
  abortedRuns: number;
  errorRatePct: number;
  blockRatePct: number;
  successRatePct: number;
}

export interface RunSeriesPoint {
  id: string;
  index: number;
  createdAt: string;
  label: string;
  model: string;
  preset: ModelMode;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  status: TelemetryRunStatus;
  safetyFlags: string[];
}

export interface BucketSeriesPoint {
  bucketKey: string;
  label: string;
  runCount: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  inputTokens: number;
  outputTokens: number;
  errorCount: number;
  blockedCount: number;
  errorRatePct: number;
}

export type MaturityDimensionId =
  | 'dag_orchestration'
  | 'qa_verifier'
  | 'sandbox_isolation'
  | 'grounded_rag'
  | 'model_resilience';

export interface NextGenMaturityDimension {
  id: MaturityDimensionId;
  label: string;
  shortLabel: string;
  scorePct: number;
  architectureBasePct: number;
  runtimeEvidencePct: number;
  metricValue: string;
  evidenceSummary: string;
}

export interface NextGenAgentSummary {
  overallScorePct: number;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  deadLetterTasks: number;
  awaitingApprovalTasks: number;
  cancelledTasks: number;
  avgTaskTokens: number;
  totalRetries: number;
  agentSuccessRatePct: number;
  dimensions: NextGenMaturityDimension[];
}

export interface TelemetryDashboardPayload {
  generatedAt: string;
  range: TelemetryTimeRange;
  modeFilter: TelemetryModeFilter;
  latency: LatencySummary;
  tokens: TokenUsageSummary;
  errors: ErrorRateSummary;
  runSeries: RunSeriesPoint[];
  bucketSeries: BucketSeriesPoint[];
  agentMaturity: NextGenAgentSummary;
  system: SystemRuntimeTelemetry;
}

const MODEL_MODES: ModelMode[] = ['FAST', 'DOCS', 'CODE', 'REASONING'];

export function computePercentile(values: number[], percentile: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const clamped = Math.max(0, Math.min(100, percentile));
  const index = Math.ceil((clamped / 100) * sorted.length) - 1;
  return Math.round(sorted[Math.max(0, Math.min(sorted.length - 1, index))]);
}

function getRangeCutoffMs(range: TelemetryTimeRange, nowMs: number): number | null {
  if (range === '24h') return nowMs - 24 * 60 * 60 * 1000;
  if (range === '7d') return nowMs - 7 * 24 * 60 * 60 * 1000;
  if (range === '30d') return nowMs - 30 * 24 * 60 * 60 * 1000;
  return null;
}

function formatShortTimeLabel(iso: string, range: TelemetryTimeRange): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  if (range === '24h') {
    return `${hh}:${mm}`;
  }
  return `${dd}.${mo}. ${hh}:${mm}`;
}

function getBucketKeyAndLabel(iso: string, range: TelemetryTimeRange): { key: string; label: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return { key: iso.slice(0, 10), label: iso.slice(0, 10) };
  }
  const yyyy = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  if (range === '24h') {
    return { key: `${yyyy}-${mo}-${dd}T${hh}`, label: `${hh}:00` };
  }
  return { key: `${yyyy}-${mo}-${dd}`, label: `${dd}.${mo}.` };
}

export function computeAgentTelemetrySnapshot(params: {
  runs: RunTelemetryRecord[];
  tasks: AgentTaskTelemetryRecord[];
  system: SystemRuntimeTelemetry;
  range?: TelemetryTimeRange;
  modeFilter?: TelemetryModeFilter;
  nowMs?: number;
}): TelemetryDashboardPayload {
  const nowMs = params.nowMs ?? Date.now();
  const range: TelemetryTimeRange = params.range ?? 'all';
  const modeFilter: TelemetryModeFilter = params.modeFilter ?? 'ALL';
  const cutoffMs = getRangeCutoffMs(range, nowMs);

  const filteredRuns = params.runs
    .filter((r) => {
      if (modeFilter !== 'ALL' && r.preset !== modeFilter) return false;
      if (cutoffMs !== null) {
        const ts = Date.parse(r.createdAt);
        if (!Number.isNaN(ts) && ts < cutoffMs) return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  const filteredTasks = params.tasks.filter((t) => {
    if (modeFilter !== 'ALL' && t.mode !== modeFilter) return false;
    if (cutoffMs !== null) {
      const ts = Date.parse(t.createdAt);
      if (!Number.isNaN(ts) && ts < cutoffMs) return false;
    }
    return true;
  });

  // Latency summary
  const latencies = filteredRuns.map((r) => Math.max(0, Math.round(r.latencyMs)));
  const totalLatency = latencies.reduce((acc, v) => acc + v, 0);
  const latency: LatencySummary = {
    count: latencies.length,
    avgMs: latencies.length > 0 ? Math.round(totalLatency / latencies.length) : 0,
    p50Ms: computePercentile(latencies, 50),
    p95Ms: computePercentile(latencies, 95),
    minMs: latencies.length > 0 ? Math.min(...latencies) : 0,
    maxMs: latencies.length > 0 ? Math.max(...latencies) : 0,
  };

  // Error summary
  let completedRuns = 0;
  let errorRuns = 0;
  let blockedRuns = 0;
  let abortedRuns = 0;
  for (const r of filteredRuns) {
    if (r.status === 'completed') completedRuns += 1;
    else if (r.status === 'error') errorRuns += 1;
    else if (r.status === 'blocked') blockedRuns += 1;
    else if (r.status === 'aborted') abortedRuns += 1;
  }
  const totalRuns = filteredRuns.length;
  const errorRatePct =
    totalRuns > 0 ? Number(((errorRuns / totalRuns) * 100).toFixed(1)) : 0;
  const blockRatePct =
    totalRuns > 0 ? Number(((blockedRuns / totalRuns) * 100).toFixed(1)) : 0;
  const successRatePct =
    totalRuns > 0 ? Number(((completedRuns / totalRuns) * 100).toFixed(1)) : 100;

  const errors: ErrorRateSummary = {
    totalRuns,
    completedRuns,
    errorRuns,
    blockedRuns,
    abortedRuns,
    errorRatePct,
    blockRatePct,
    successRatePct,
  };

  // Tokens & Mode Breakdown
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCostUsd = 0;

  const byMode: ModeBreakdownItem[] = MODEL_MODES.map((mode) => {
    const modeRuns = filteredRuns.filter((r) => r.preset === mode);
    let inTok = 0;
    let outTok = 0;
    let cost = 0;
    let latSum = 0;
    let errCnt = 0;
    let blkCnt = 0;
    for (const r of modeRuns) {
      inTok += Math.max(0, r.inputTokens);
      outTok += Math.max(0, r.outputTokens);
      cost += estimateCostUsd(r.inputTokens, r.outputTokens, r.preset);
      latSum += Math.max(0, r.latencyMs);
      if (r.status === 'error') errCnt += 1;
      if (r.status === 'blocked') blkCnt += 1;
    }
    totalInputTokens += inTok;
    totalOutputTokens += outTok;
    totalCostUsd += cost;
    const count = modeRuns.length;
    return {
      mode,
      runCount: count,
      inputTokens: inTok,
      outputTokens: outTok,
      totalTokens: inTok + outTok,
      estimatedCostUsd: Math.round(cost * 1_000_000) / 1_000_000,
      avgLatencyMs: count > 0 ? Math.round(latSum / count) : 0,
      errorCount: errCnt,
      blockedCount: blkCnt,
      errorRatePct: count > 0 ? Number(((errCnt / count) * 100).toFixed(1)) : 0,
    };
  });

  const totalTokens = totalInputTokens + totalOutputTokens;
  const tokens: TokenUsageSummary = {
    inputTokens: totalInputTokens,
    outputTokens: totalOutputTokens,
    totalTokens,
    estimatedCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
    avgTokensPerRun: totalRuns > 0 ? Math.round(totalTokens / totalRuns) : 0,
    byMode,
  };

  // Per-run series (latest 40 runs in filtered window for readable SVG plotting)
  const recentWindowRuns = filteredRuns.slice(-40);
  const runSeries: RunSeriesPoint[] = recentWindowRuns.map((r, idx) => ({
    id: r.id,
    index: idx + 1,
    createdAt: r.createdAt,
    label: formatShortTimeLabel(r.createdAt, range),
    model: r.model,
    preset: r.preset,
    latencyMs: Math.max(0, Math.round(r.latencyMs)),
    inputTokens: Math.max(0, r.inputTokens),
    outputTokens: Math.max(0, r.outputTokens),
    totalTokens: Math.max(0, r.inputTokens) + Math.max(0, r.outputTokens),
    estimatedCostUsd: estimateCostUsd(r.inputTokens, r.outputTokens, r.preset),
    status: r.status,
    safetyFlags: r.safetyFlags,
  }));

  // Time buckets series
  const bucketMap = new Map<
    string,
    {
      label: string;
      latencies: number[];
      inputTokens: number;
      outputTokens: number;
      errorCount: number;
      blockedCount: number;
      runCount: number;
    }
  >();

  for (const r of filteredRuns) {
    const { key, label } = getBucketKeyAndLabel(r.createdAt, range);
    const existing = bucketMap.get(key) ?? {
      label,
      latencies: [],
      inputTokens: 0,
      outputTokens: 0,
      errorCount: 0,
      blockedCount: 0,
      runCount: 0,
    };
    existing.runCount += 1;
    existing.latencies.push(Math.max(0, Math.round(r.latencyMs)));
    existing.inputTokens += Math.max(0, r.inputTokens);
    existing.outputTokens += Math.max(0, r.outputTokens);
    if (r.status === 'error') existing.errorCount += 1;
    if (r.status === 'blocked') existing.blockedCount += 1;
    bucketMap.set(key, existing);
  }

  const bucketSeries: BucketSeriesPoint[] = Array.from(bucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-16)
    .map(([bucketKey, b]) => {
      const avgLat =
        b.latencies.length > 0
          ? Math.round(b.latencies.reduce((s, v) => s + v, 0) / b.latencies.length)
          : 0;
      return {
        bucketKey,
        label: b.label,
        runCount: b.runCount,
        avgLatencyMs: avgLat,
        p95LatencyMs: computePercentile(b.latencies, 95),
        inputTokens: b.inputTokens,
        outputTokens: b.outputTokens,
        errorCount: b.errorCount,
        blockedCount: b.blockedCount,
        errorRatePct:
          b.runCount > 0 ? Number(((b.errorCount / b.runCount) * 100).toFixed(1)) : 0,
      };
    });

  // Next-Gen Agent Maturity Computation (grounded in real architectural controls + DB runtime state)
  const completedTasks = filteredTasks.filter((t) => t.status === 'completed').length;
  const failedTasks = filteredTasks.filter((t) => t.status === 'failed').length;
  const deadLetterTasks = filteredTasks.filter((t) => t.status === 'dead_letter').length;
  const awaitingApprovalTasks = filteredTasks.filter(
    (t) => t.status === 'awaiting_approval'
  ).length;
  const cancelledTasks = filteredTasks.filter((t) => t.status === 'cancelled').length;
  const totalTasks = filteredTasks.length;
  const totalRetries = filteredTasks.reduce((s, t) => s + Math.max(0, t.retryCount), 0);
  const avgTaskTokens =
    totalTasks > 0
      ? Math.round(filteredTasks.reduce((s, t) => s + Math.max(0, t.usedTokens), 0) / totalTasks)
      : 0;

  const terminalTasks = completedTasks + failedTasks + deadLetterTasks;
  const agentSuccessRatePct =
    terminalTasks > 0 ? Number(((completedTasks / terminalTasks) * 100).toFixed(1)) : 100;

  // 1. DAG Orchestration
  const dagTasksWithSteps = filteredTasks.filter((t) => t.stepCount >= 2).length;
  const dagRuntimePct =
    totalTasks === 0
      ? 0
      : Math.min(
          60,
          Math.round(
            60 *
              ((dagTasksWithSteps + completedTasks) /
                Math.max(1, totalTasks * 2 + deadLetterTasks * 2))
          )
        );
  const dagScore = Math.min(100, 40 + dagRuntimePct);

  // 2. Adversarial QA Verifier
  const verifiedTasks = filteredTasks.filter((t) => t.hasVerifierReport);
  const passedVerifications = verifiedTasks.filter((t) => t.verifierPassed).length;
  const qaRuntimePct =
    verifiedTasks.length === 0
      ? 0
      : Math.min(60, Math.round(60 * (passedVerifications / verifiedTasks.length)));
  const qaScore = Math.min(100, 40 + qaRuntimePct);

  // 3. Node --permission Sandbox Isolation
  const sandboxTasks = filteredTasks.filter((t) => t.hasSandboxResult);
  const healthySandboxTasks = sandboxTasks.filter(
    (t) => !t.sandboxTimedOut && !t.sandboxOomKilled && (t.sandboxExitCode === 0 || t.sandboxPolicyBlocked)
  ).length;
  const sandboxRuntimePct =
    sandboxTasks.length === 0
      ? 0
      : Math.min(50, Math.round(50 * (healthySandboxTasks / sandboxTasks.length)));
  const sandboxScore = Math.min(100, 50 + sandboxRuntimePct);

  // 4. Grounded RAG (NotebookLM)
  const ragRunsCount = filteredRuns.filter((r) => r.model.includes('+rag')).length;
  const docsPts = Math.min(30, params.system.workspaceDocsCount * 15);
  const ragPts = Math.min(30, ragRunsCount * 15);
  const ragScore = Math.min(100, 40 + docsPts + ragPts);

  // 5. Model Router & Resilience
  const exercisedModes = byMode.filter((m) => m.runCount > 0).length;
  const resilienceRuntimePct =
    totalRuns === 0
      ? 0
      : Math.min(
          60,
          Math.round(45 * (successRatePct / 100) + Math.min(15, exercisedModes * 5))
        );
  const resilienceScore = Math.min(100, 40 + resilienceRuntimePct);

  const dimensions: NextGenMaturityDimension[] = [
    {
      id: 'dag_orchestration',
      label: 'DAG plánování a orchestrace',
      shortLabel: 'DAG Orchestrace',
      scorePct: dagScore,
      architectureBasePct: 40,
      runtimeEvidencePct: dagRuntimePct,
      metricValue: `${completedTasks}/${totalTasks} úloh`,
      evidenceSummary:
        totalTasks === 0
          ? 'Architektura fronty a schvalování je aktivní; zatím bez spuštěných úloh.'
          : `${dagTasksWithSteps} vícekrokových DAG plánů, ${deadLetterTasks} dead-letter, ${totalRetries} opakování.`,
    },
    {
      id: 'qa_verifier',
      label: 'Oponentní QA verifikace a guardrails',
      shortLabel: 'QA Verifikace',
      scorePct: qaScore,
      architectureBasePct: 40,
      runtimeEvidencePct: qaRuntimePct,
      metricValue: `${passedVerifications}/${verifiedTasks.length} ověřeno`,
      evidenceSummary:
        verifiedTasks.length === 0
          ? 'Guardrails aktivní; oponentní QA report čeká na první dokončenou úlohu.'
          : `${passedVerifications} z ${verifiedTasks.length} verifikačních zpráv prošlo kontrolou bez nálezu.`,
    },
    {
      id: 'sandbox_isolation',
      label: 'Izolovaný Node --permission sandbox',
      shortLabel: 'Sandbox deny_all',
      scorePct: sandboxScore,
      architectureBasePct: 50,
      runtimeEvidencePct: sandboxRuntimePct,
      metricValue:
        sandboxTasks.length > 0
          ? `${healthySandboxTasks}/${sandboxTasks.length} běhů`
          : 'deny_all aktivní',
      evidenceSummary:
        sandboxTasks.length === 0
          ? 'Politika deny_all, zákaz eval a statická kontrola úniků jsou aktivní.'
          : `${healthySandboxTasks} z ${sandboxTasks.length} sandbox ověření proběhlo v mezích politiky.`,
    },
    {
      id: 'grounded_rag',
      label: 'NotebookLM RAG a citace úryvků',
      shortLabel: 'Grounded RAG',
      scorePct: ragScore,
      architectureBasePct: 40,
      runtimeEvidencePct: docsPts + ragPts,
      metricValue: `${params.system.workspaceDocsCount} dok. · ${params.system.workspaceChunksCount} bloků`,
      evidenceSummary: `${params.system.workspaceDocsCount} dokumentů (${params.system.workspaceChunksCount} indexovaných bloků) a ${ragRunsCount} citovaných RAG dotazů.`,
    },
    {
      id: 'model_resilience',
      label: 'Model Router a odolnost běhu',
      shortLabel: 'Router a odolnost',
      scorePct: resilienceScore,
      architectureBasePct: 40,
      runtimeEvidencePct: resilienceRuntimePct,
      metricValue: `${successRatePct.toFixed(1)} % úspěšnost`,
      evidenceSummary:
        totalRuns === 0
          ? 'Router FAST/DOCS/CODE/REASONING s automatickým fallbackem je připraven.'
          : `Využito ${exercisedModes}/4 profilů modelů, chybovost ${errorRatePct.toFixed(1)} %, p95 latence ${latency.p95Ms} ms.`,
    },
  ];

  const overallScorePct = Math.round(
    dimensions.reduce((sum, d) => sum + d.scorePct, 0) / dimensions.length
  );

  return {
    generatedAt: new Date(nowMs).toISOString(),
    range,
    modeFilter,
    latency,
    tokens,
    errors,
    runSeries,
    bucketSeries,
    agentMaturity: {
      overallScorePct,
      totalTasks,
      completedTasks,
      failedTasks,
      deadLetterTasks,
      awaitingApprovalTasks,
      cancelledTasks,
      avgTaskTokens,
      totalRetries,
      agentSuccessRatePct,
      dimensions,
    },
    system: params.system,
  };
}
