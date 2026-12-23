import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEGINNER_GLOSSARY,
  MODULE_GUIDES,
  ONBOARDING_TOUR_STEPS,
  QUICK_START_CHECKLIST,
} from './beginnerGuide.ts';
import type { ModuleId } from './types.ts';

const ALL_MODULES: ModuleId[] = [
  'chat',
  'agents',
  'apihub',
  'script',
  'shots',
  'code',
  'pipeline',
  'research',
  'wireguard',
  'policy',
  'lan',
  'metrics',
];

test('MODULE_GUIDES covers all 12 modules with non-empty beginner and operator content', () => {
  for (const mod of ALL_MODULES) {
    const guide = MODULE_GUIDES[mod];
    assert.ok(guide, `Chybí návod pro modul ${mod}`);
    assert.ok(guide.beginnerSummary.length > 20);
    assert.ok(guide.operatorSummary.length > 20);
    assert.equal(guide.beginnerSteps.length, 3);
  }
});

test('BEGINNER_GLOSSARY covers key abbreviations (OTP, JWT, SSE, RL-Thinking, MITRE ATLAS)', () => {
  const terms = BEGINNER_GLOSSARY.map((g) => g.term);
  for (const expected of ['OTP', 'JWT', 'SSE', 'RL-Thinking', 'MITRE ATLAS']) {
    assert.ok(terms.includes(expected), `Ve slovníčku chybí pojem ${expected}`);
  }
});

test('QUICK_START_CHECKLIST and ONBOARDING_TOUR_STEPS provide complete walkthroughs', () => {
  assert.ok(QUICK_START_CHECKLIST.length >= 5);
  assert.equal(ONBOARDING_TOUR_STEPS.length, 4);
});
