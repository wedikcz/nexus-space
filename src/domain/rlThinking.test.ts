import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRlRewardUpdate,
  buildRlPolicySnapshot,
  classifyPromptComplexity,
  createInitialRlQTable,
  recommendRlStrategy,
} from './rlThinking.ts';

test('classifyPromptComplexity categorizes simple, moderate, and complex prompts', () => {
  assert.equal(classifyPromptComplexity('Ahoj jak se mas'), 'simple');
  assert.equal(
    classifyPromptComplexity('Navrhni bezpecny audit a porovnej architekturu'),
    'moderate'
  );
  assert.equal(
    classifyPromptComplexity(
      'Vytvor kompletni architekturu pro multi-tenant API s TypeScript testy, bezpecnostnim auditem, migraci databaze, dockerem a automatickou RL strategii pro vsechny agenty v systemu vcetne offline fallbacku a monitoringu latence.'
    ),
    'complex'
  );
});

test('recommendRlStrategy adapts after positive and negative reward updates', () => {
  let table = createInitialRlQTable();
  const initial = recommendRlStrategy({
    qTable: table,
    prompt: 'Ahoj',
    mode: 'FAST',
  });
  assert.equal(initial.action.id, 'fast_local');
  assert.ok(initial.confidence > 20);

  // Repeatedly penalize fast_local and reward reflective_critique
  for (let i = 0; i < 8; i++) {
    table = applyRlRewardUpdate({
      qTable: table,
      stateKey: 'FAST:simple',
      actionId: 'fast_local',
      reward: -1,
    }).nextTable;
    table = applyRlRewardUpdate({
      qTable: table,
      stateKey: 'FAST:simple',
      actionId: 'reflective_critique',
      reward: 1,
    }).nextTable;
  }

  const adapted = recommendRlStrategy({
    qTable: table,
    prompt: 'Ahoj',
    mode: 'FAST',
  });
  assert.equal(adapted.action.id, 'reflective_critique');
  const snapshot = buildRlPolicySnapshot({
    qTable: table,
    totalEpisodes: 16,
    totalReward: 0,
    explorationRate: 0.09,
    updatedAt: new Date().toISOString(),
  });
  assert.equal(snapshot.bestStrategyByState.length, 12);
});
