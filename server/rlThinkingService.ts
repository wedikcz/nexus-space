import crypto from 'node:crypto';
import { db } from './db.ts';
import {
  applyRlRewardUpdate,
  buildRlPolicySnapshot,
  createInitialRlQTable,
  isValidStrategyId,
  recommendRlStrategy,
  sanitizeRlQTable,
  type RlPolicySnapshot,
  type RlRecommendation,
  type RlStrategyId,
} from '../src/domain/rlThinking.ts';
import type { ModelMode } from '../src/domain/types.ts';

interface RlStateRow {
  user_id: string;
  q_table_json: string;
  total_episodes: number;
  total_reward: number;
  exploration_rate: number;
  updated_at: string;
}

export interface RlFeedbackEventRecord {
  id: string;
  source: string;
  stateKey: string;
  actionId: RlStrategyId;
  reward: number;
  note: string;
  createdAt: string;
}

function getOrCreatePolicyRow(userId: string): RlStateRow {
  const existing = db
    .prepare('SELECT * FROM rl_policy_state WHERE user_id = ?')
    .get(userId) as unknown as RlStateRow | undefined;
  if (existing) return existing;

  const now = new Date().toISOString();
  const initialJson = JSON.stringify(createInitialRlQTable());
  db.prepare(
    `INSERT OR IGNORE INTO rl_policy_state (user_id, q_table_json, total_episodes, total_reward, exploration_rate, updated_at)
     VALUES (?, ?, 0, 0, 0.12, ?)`
  ).run(userId, initialJson, now);

  return {
    user_id: userId,
    q_table_json: initialJson,
    total_episodes: 0,
    total_reward: 0,
    exploration_rate: 0.12,
    updated_at: now,
  };
}

export function getUserRlPolicySnapshot(userId: string): {
  snapshot: RlPolicySnapshot;
  recentEvents: RlFeedbackEventRecord[];
} {
  const row = getOrCreatePolicyRow(userId);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(row.q_table_json);
  } catch {
    parsed = null;
  }
  const snapshot = buildRlPolicySnapshot({
    qTable: sanitizeRlQTable(parsed),
    totalEpisodes: row.total_episodes,
    totalReward: row.total_reward,
    explorationRate: row.exploration_rate,
    updatedAt: row.updated_at,
  });

  const eventRows = db
    .prepare(
      'SELECT id, source, state_key, action_id, reward, note, created_at FROM rl_feedback_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 20'
    )
    .all(userId) as Array<{
    id: string;
    source: string;
    state_key: string;
    action_id: string;
    reward: number;
    note: string;
    created_at: string;
  }>;

  const recentEvents: RlFeedbackEventRecord[] = eventRows.map((e) => ({
    id: e.id,
    source: e.source,
    stateKey: e.state_key,
    actionId: isValidStrategyId(e.action_id) ? e.action_id : 'reflective_critique',
    reward: e.reward,
    note: e.note,
    createdAt: e.created_at,
  }));

  return { snapshot, recentEvents };
}

export function getUserRlRecommendation(params: {
  userId: string;
  prompt: string;
  mode: ModelMode;
}): RlRecommendation {
  const { snapshot } = getUserRlPolicySnapshot(params.userId);
  return recommendRlStrategy({
    qTable: snapshot.qTable,
    prompt: params.prompt,
    mode: params.mode,
  });
}

export function recordUserRlFeedback(params: {
  userId: string;
  source: string;
  stateKey: string;
  actionId: string;
  reward: number;
  note?: string;
}): { snapshot: RlPolicySnapshot; event: RlFeedbackEventRecord } {
  const safeAction: RlStrategyId = isValidStrategyId(params.actionId)
    ? params.actionId
    : 'reflective_critique';
  const safeStateKey = params.stateKey.trim().slice(0, 64) || 'REASONING:moderate';
  const safeSource = params.source.trim().slice(0, 32) || 'manual';
  const safeNote = (params.note || '').trim().slice(0, 240);

  const row = getOrCreatePolicyRow(params.userId);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(row.q_table_json);
  } catch {
    parsed = null;
  }

  const updated = applyRlRewardUpdate({
    qTable: sanitizeRlQTable(parsed),
    stateKey: safeStateKey,
    actionId: safeAction,
    reward: params.reward,
  });

  const nextEpisodes = row.total_episodes + 1;
  const nextTotalReward = row.total_reward + updated.clampedReward;
  const nextExploration = Math.max(0.03, Number((row.exploration_rate * 0.985).toFixed(4)));
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE rl_policy_state
     SET q_table_json = ?, total_episodes = ?, total_reward = ?, exploration_rate = ?, updated_at = ?
     WHERE user_id = ?`
  ).run(
    JSON.stringify(updated.nextTable),
    nextEpisodes,
    nextTotalReward,
    nextExploration,
    now,
    params.userId
  );

  const eventId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO rl_feedback_events (id, user_id, source, state_key, action_id, reward, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(eventId, params.userId, safeSource, safeStateKey, safeAction, updated.clampedReward, safeNote, now);

  return {
    snapshot: buildRlPolicySnapshot({
      qTable: updated.nextTable,
      totalEpisodes: nextEpisodes,
      totalReward: nextTotalReward,
      explorationRate: nextExploration,
      updatedAt: now,
    }),
    event: {
      id: eventId,
      source: safeSource,
      stateKey: safeStateKey,
      actionId: safeAction,
      reward: updated.clampedReward,
      note: safeNote,
      createdAt: now,
    },
  };
}

export function resetUserRlPolicy(userId: string): RlPolicySnapshot {
  const now = new Date().toISOString();
  const table = createInitialRlQTable();
  db.prepare(
    `INSERT INTO rl_policy_state (user_id, q_table_json, total_episodes, total_reward, exploration_rate, updated_at)
     VALUES (?, ?, 0, 0, 0.12, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       q_table_json = excluded.q_table_json,
       total_episodes = 0,
       total_reward = 0,
       exploration_rate = 0.12,
       updated_at = excluded.updated_at`
  ).run(userId, JSON.stringify(table), now);
  db.prepare('DELETE FROM rl_feedback_events WHERE user_id = ?').run(userId);
  return buildRlPolicySnapshot({
    qTable: table,
    totalEpisodes: 0,
    totalReward: 0,
    explorationRate: 0.12,
    updatedAt: now,
  });
}
