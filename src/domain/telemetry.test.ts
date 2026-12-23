import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAgentTelemetrySnapshot,
  computePercentile,
  type AgentTaskTelemetryRecord,
  type RunTelemetryRecord,
  type SystemRuntimeTelemetry,
} from './telemetry.ts';

const baseSystem: SystemRuntimeTelemetry = {
  uptimeSec: 1200,
  rssMb: 128,
  heapUsedMb: 64,
  heapTotalMb: 96,
  dbStatus: 'ready',
  dbSizeBytes: 512000,
  aiConfigured: true,
  userDailyQuota: 60,
  userUsedToday: 8,
  activeThreadsCount: 3,
  workspaceDocsCount: 2,
  workspaceChunksCount: 14,
  queueMetrics: {
    queued: 0,
    running: 0,
    awaitingApproval: 1,
    deadLetter: 0,
  },
};

test('computePercentile computes exact p50 and p95 on sorted and unsorted latency lists', () => {
  assert.equal(computePercentile([], 95), 0);
  assert.equal(computePercentile([120], 95), 120);
  const sample = [900, 100, 200, 300, 400, 500, 600, 700, 800, 1000];
  assert.equal(computePercentile(sample, 50), 500);
  assert.equal(computePercentile(sample, 95), 1000);
});

test('computeAgentTelemetrySnapshot aggregates latency, tokens, error rates, and maturity cleanly', () => {
  const nowMs = Date.parse('2026-12-04T12:00:00.000Z');
  const runs: RunTelemetryRecord[] = [
    {
      id: 'r1',
      threadId: 't1',
      model: 'gemini-3.1-flash-lite',
      preset: 'FAST',
      latencyMs: 320,
      inputTokens: 120,
      outputTokens: 280,
      status: 'completed',
      safetyFlags: [],
      createdAt: '2026-12-04T10:15:00.000Z',
    },
    {
      id: 'r2',
      threadId: 't1',
      model: 'gemini-4-hydrogen',
      preset: 'REASONING',
      latencyMs: 2400,
      inputTokens: 600,
      outputTokens: 900,
      status: 'error',
      safetyFlags: [],
      createdAt: '2026-12-04T11:00:00.000Z',
    },
    {
      id: 'r3',
      threadId: 't2',
      model: 'guardrail-policy',
      preset: 'CODE',
      latencyMs: 12,
      inputTokens: 40,
      outputTokens: 60,
      status: 'blocked',
      safetyFlags: ['malware_creation'],
      createdAt: '2026-12-04T11:30:00.000Z',
    },
    {
      id: 'r4',
      threadId: null,
      model: 'gemini-4-hydrogen+rag',
      preset: 'DOCS',
      latencyMs: 950,
      inputTokens: 400,
      outputTokens: 350,
      status: 'completed',
      safetyFlags: [],
      createdAt: '2026-11-20T08:00:00.000Z',
    },
  ];

  const tasks: AgentTaskTelemetryRecord[] = [
    {
      id: 'agt_1',
      goal: 'Audit NIS2',
      mode: 'REASONING',
      autonomyLevel: 'human_approved',
      status: 'completed',
      usedTokens: 1500,
      maxBudgetTokens: 24000,
      stepCount: 3,
      completedStepCount: 3,
      hasVerifierReport: true,
      verifierPassed: true,
      hasSandboxResult: true,
      sandboxExitCode: 0,
      sandboxTimedOut: false,
      sandboxOomKilled: false,
      sandboxPolicyBlocked: false,
      retryCount: 0,
      createdAt: '2026-12-04T10:30:00.000Z',
      updatedAt: '2026-12-04T10:31:00.000Z',
    },
  ];

  const allSnap = computeAgentTelemetrySnapshot({
    runs,
    tasks,
    system: baseSystem,
    range: 'all',
    modeFilter: 'ALL',
    nowMs,
  });

  assert.equal(allSnap.latency.count, 4);
  assert.equal(allSnap.latency.maxMs, 2400);
  assert.equal(allSnap.latency.minMs, 12);
  assert.equal(allSnap.tokens.inputTokens, 1160);
  assert.equal(allSnap.tokens.outputTokens, 1590);
  assert.equal(allSnap.tokens.totalTokens, 2750);
  assert.equal(allSnap.errors.completedRuns, 2);
  assert.equal(allSnap.errors.errorRuns, 1);
  assert.equal(allSnap.errors.blockedRuns, 1);
  assert.equal(allSnap.errors.errorRatePct, 25);
  assert.equal(allSnap.errors.blockRatePct, 25);
  assert.equal(allSnap.agentMaturity.completedTasks, 1);
  assert.equal(allSnap.agentMaturity.dimensions.length, 5);
  assert.ok(allSnap.agentMaturity.overallScorePct >= 80);

  // Check 24h time window excludes r4 from 2026-11-20
  const daySnap = computeAgentTelemetrySnapshot({
    runs,
    tasks,
    system: baseSystem,
    range: '24h',
    modeFilter: 'ALL',
    nowMs,
  });
  assert.equal(daySnap.latency.count, 3);
  assert.equal(daySnap.tokens.totalTokens, 2000);

  // Check mode filter keeps only FAST runs
  const fastSnap = computeAgentTelemetrySnapshot({
    runs,
    tasks,
    system: baseSystem,
    range: 'all',
    modeFilter: 'FAST',
    nowMs,
  });
  assert.equal(fastSnap.latency.count, 1);
  assert.equal(fastSnap.errors.errorRatePct, 0);
});

test('computeAgentTelemetrySnapshot handles empty telemetry safely without NaN', () => {
  const emptySnap = computeAgentTelemetrySnapshot({
    runs: [],
    tasks: [],
    system: {
      ...baseSystem,
      workspaceDocsCount: 0,
      workspaceChunksCount: 0,
    },
    range: 'all',
    modeFilter: 'ALL',
    nowMs: Date.now(),
  });

  assert.equal(emptySnap.latency.avgMs, 0);
  assert.equal(emptySnap.latency.p95Ms, 0);
  assert.equal(emptySnap.tokens.totalTokens, 0);
  assert.equal(emptySnap.errors.errorRatePct, 0);
  assert.equal(emptySnap.errors.successRatePct, 100);
  assert.equal(emptySnap.agentMaturity.totalTasks, 0);
  assert.ok(Number.isFinite(emptySnap.agentMaturity.overallScorePct));
});
