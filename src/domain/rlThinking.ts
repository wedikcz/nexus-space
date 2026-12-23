import type { ModelMode } from './types.ts';

export type RlStrategyId =
  | 'fast_local'
  | 'rag_grounded'
  | 'reflective_critique'
  | 'deep_reasoning'
  | 'sandbox_verified';

export type RlComplexityBucket = 'simple' | 'moderate' | 'complex';

export interface RlStrategyMeta {
  id: RlStrategyId;
  label: string;
  description: string;
  recommendedMode: ModelMode;
  useReflection: boolean;
  useWorkspaceDocs: boolean;
  suggestSandbox: boolean;
}

export const RL_STRATEGIES: RlStrategyMeta[] = [
  {
    id: 'fast_local',
    label: 'Rychlý lokální průchod',
    description: 'Minimální latence bez dodatečných reflexních smyček pro stručné dotazy.',
    recommendedMode: 'FAST',
    useReflection: false,
    useWorkspaceDocs: false,
    suggestSandbox: false,
  },
  {
    id: 'rag_grounded',
    label: 'Znalostní grounding (RAG)',
    description: 'Připojí citovatelné bloky z dokumentů pracovního prostoru před syntézou.',
    recommendedMode: 'DOCS',
    useReflection: true,
    useWorkspaceDocs: true,
    suggestSandbox: false,
  },
  {
    id: 'reflective_critique',
    label: 'Sebereflexe (Návrh -> Kritika -> Finální)',
    description: 'Aktivní red-team revize vlastního návrhu pro vyšší přesnost a bezpečnost.',
    recommendedMode: 'REASONING',
    useReflection: true,
    useWorkspaceDocs: false,
    suggestSandbox: false,
  },
  {
    id: 'deep_reasoning',
    label: 'Hluboká architektonická analýza',
    description: 'Rozklad problému na rizika, závislosti, trade-offs a konkrétní kroky.',
    recommendedMode: 'REASONING',
    useReflection: true,
    useWorkspaceDocs: true,
    suggestSandbox: false,
  },
  {
    id: 'sandbox_verified',
    label: 'Ověřený kód v izolovaném sandboxu',
    description: 'Syntéza kódu s důrazem na bezpečnou kontrolu a připravenost pro Node sandbox.',
    recommendedMode: 'CODE',
    useReflection: true,
    useWorkspaceDocs: false,
    suggestSandbox: true,
  },
];

export type RlQTable = Record<string, Record<RlStrategyId, number>>;

export interface RlPolicySnapshot {
  qTable: RlQTable;
  totalEpisodes: number;
  totalReward: number;
  explorationRate: number;
  avgReward: number;
  bestStrategyByState: Array<{
    stateKey: string;
    actionId: RlStrategyId;
    qValue: number;
    confidence: number;
  }>;
  updatedAt: string;
}

export interface RlRecommendation {
  stateKey: string;
  complexity: RlComplexityBucket;
  action: RlStrategyMeta;
  qValue: number;
  confidence: number;
  probabilities: Array<{ actionId: RlStrategyId; prob: number; qValue: number }>;
  rationale: string;
}

const DEFAULT_PRIOR_Q: Record<RlComplexityBucket, Record<RlStrategyId, number>> = {
  simple: {
    fast_local: 0.72,
    rag_grounded: 0.35,
    reflective_critique: 0.42,
    deep_reasoning: 0.25,
    sandbox_verified: 0.2,
  },
  moderate: {
    fast_local: 0.38,
    rag_grounded: 0.65,
    reflective_critique: 0.74,
    deep_reasoning: 0.62,
    sandbox_verified: 0.55,
  },
  complex: {
    fast_local: 0.15,
    rag_grounded: 0.58,
    reflective_critique: 0.76,
    deep_reasoning: 0.85,
    sandbox_verified: 0.68,
  },
};

export function isValidStrategyId(value: string): value is RlStrategyId {
  return RL_STRATEGIES.some((s) => s.id === value);
}

export function getStrategyMeta(id: RlStrategyId): RlStrategyMeta {
  return RL_STRATEGIES.find((s) => s.id === id) || RL_STRATEGIES[2];
}

export function classifyPromptComplexity(prompt: string): RlComplexityBucket {
  const clean = prompt.trim();
  const words = clean.split(/\s+/).filter(Boolean).length;
  const hasCodeCue = /```|function\s+|class\s+|SELECT\s+|api\/|typescript|python|dockerfile|test/i.test(clean);
  const hasDeepCue = /architekt|bezpeč|audit|migra|strategie|porovn|rizik|kompletn|rl|agent|orchestr/i.test(clean);

  if (words >= 32 || (words >= 14 && (hasCodeCue || hasDeepCue))) {
    return 'complex';
  }
  if (words >= 10 || hasCodeCue || hasDeepCue) {
    return 'moderate';
  }
  return 'simple';
}

export function buildStateKey(mode: ModelMode, complexity: RlComplexityBucket): string {
  return `${mode}:${complexity}`;
}

export function createInitialRlQTable(): RlQTable {
  const modes: ModelMode[] = ['FAST', 'DOCS', 'CODE', 'REASONING'];
  const complexities: RlComplexityBucket[] = ['simple', 'moderate', 'complex'];
  const table: RlQTable = {};

  for (const mode of modes) {
    for (const c of complexities) {
      const key = buildStateKey(mode, c);
      const row: Record<RlStrategyId, number> = { ...DEFAULT_PRIOR_Q[c] };
      if (mode === 'CODE') {
        row.sandbox_verified = Math.min(0.95, row.sandbox_verified + 0.3);
      } else if (mode === 'DOCS') {
        row.rag_grounded = Math.min(0.95, row.rag_grounded + 0.28);
      } else if (mode === 'FAST' && c === 'simple') {
        row.fast_local = Math.min(0.95, row.fast_local + 0.16);
      } else if (mode === 'REASONING') {
        row.deep_reasoning = Math.min(0.95, row.deep_reasoning + 0.1);
        row.reflective_critique = Math.min(0.95, row.reflective_critique + 0.12);
      }
      table[key] = row;
    }
  }
  return table;
}

export function sanitizeRlQTable(input: unknown): RlQTable {
  const base = createInitialRlQTable();
  if (!input || typeof input !== 'object') return base;
  const src = input as Record<string, unknown>;
  for (const stateKey of Object.keys(base)) {
    const candidateRow = src[stateKey];
    if (!candidateRow || typeof candidateRow !== 'object') continue;
    const rowObj = candidateRow as Record<string, unknown>;
    for (const s of RL_STRATEGIES) {
      const val = Number(rowObj[s.id]);
      if (Number.isFinite(val)) {
        base[stateKey][s.id] = Math.max(-2, Math.min(2, Number(val.toFixed(4))));
      }
    }
  }
  return base;
}

export function computeSoftmaxProbabilities(
  qRow: Record<RlStrategyId, number>,
  temperature = 0.28
): Array<{ actionId: RlStrategyId; prob: number; qValue: number }> {
  const safeTemp = Math.max(0.05, temperature);
  const values = RL_STRATEGIES.map((s) => qRow[s.id] ?? 0);
  const maxVal = Math.max(...values);
  const exps = values.map((v) => Math.exp((v - maxVal) / safeTemp));
  const sum = exps.reduce((acc, n) => acc + n, 0) || 1;
  return RL_STRATEGIES.map((s, idx) => ({
    actionId: s.id,
    prob: Number((exps[idx] / sum).toFixed(4)),
    qValue: Number((qRow[s.id] ?? 0).toFixed(4)),
  })).sort((a, b) => b.prob - a.prob);
}

export function recommendRlStrategy(params: {
  qTable: RlQTable;
  prompt: string;
  mode: ModelMode;
}): RlRecommendation {
  const complexity = classifyPromptComplexity(params.prompt);
  const stateKey = buildStateKey(params.mode, complexity);
  const row = params.qTable[stateKey] || createInitialRlQTable()[stateKey];
  const probabilities = computeSoftmaxProbabilities(row);
  const top = probabilities[0];
  const action = getStrategyMeta(top.actionId);

  const complexityLabel =
    complexity === 'complex'
      ? 'vysoká složitost'
      : complexity === 'moderate'
        ? 'střední složitost'
        : 'jednoduchý dotaz';

  return {
    stateKey,
    complexity,
    action,
    qValue: top.qValue,
    confidence: Math.round(top.prob * 100),
    probabilities,
    rationale: `Stav ${stateKey} (${complexityLabel}): zvolena strategie „${action.label}“ s důvěrou ${Math.round(top.prob * 100)} % (Q=${top.qValue.toFixed(2)}).`,
  };
}

/**
 * Applies TD-style contextual bandit update bounded inside [-2, 2].
 */
export function applyRlRewardUpdate(params: {
  qTable: RlQTable;
  stateKey: string;
  actionId: RlStrategyId;
  reward: number;
  learningRate?: number;
}): { nextTable: RlQTable; prevQ: number; nextQ: number; clampedReward: number } {
  const alpha = Math.max(0.05, Math.min(0.5, params.learningRate ?? 0.22));
  const clampedReward = Math.max(-1, Math.min(1, params.reward));
  const nextTable = sanitizeRlQTable(params.qTable);
  const fallbackRow = createInitialRlQTable()[buildStateKey('REASONING', 'moderate')];
  if (!nextTable[params.stateKey]) {
    nextTable[params.stateKey] = { ...fallbackRow };
  }
  const prevQ = nextTable[params.stateKey][params.actionId] ?? 0;
  const nextQ = Math.max(-2, Math.min(2, Number((prevQ + alpha * (clampedReward - prevQ)).toFixed(4))));
  nextTable[params.stateKey][params.actionId] = nextQ;
  return { nextTable, prevQ, nextQ, clampedReward };
}

export function buildRlPolicySnapshot(params: {
  qTable: RlQTable;
  totalEpisodes: number;
  totalReward: number;
  explorationRate: number;
  updatedAt: string;
}): RlPolicySnapshot {
  const safeTable = sanitizeRlQTable(params.qTable);
  const bestStrategyByState = Object.entries(safeTable).map(([stateKey, row]) => {
    const probs = computeSoftmaxProbabilities(row);
    const best = probs[0];
    return {
      stateKey,
      actionId: best.actionId,
      qValue: best.qValue,
      confidence: Math.round(best.prob * 100),
    };
  });
  return {
    qTable: safeTable,
    totalEpisodes: Math.max(0, params.totalEpisodes),
    totalReward: Number(params.totalReward.toFixed(3)),
    explorationRate: Number(params.explorationRate.toFixed(3)),
    avgReward:
      params.totalEpisodes > 0
        ? Number((params.totalReward / params.totalEpisodes).toFixed(3))
        : 0,
    bestStrategyByState,
    updatedAt: params.updatedAt,
  };
}
