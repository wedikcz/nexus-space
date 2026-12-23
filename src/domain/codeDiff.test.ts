import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeLineDiff,
  formatUnifiedDiff,
  suggestSafeCodeRemediation,
} from './codeDiff.ts';

test('computeLineDiff accurately tracks added, removed, and context lines', () => {
  const orig = ['const a = 1;', 'const b = 2;', 'console.log(a + b);'].join('\n');
  const next = ['const a = 1;', 'const b = 10;', 'const c = 5;', 'console.log(a + b);'].join('\n');

  const diff = computeLineDiff(orig, next);
  assert.equal(diff.contextCount, 2);
  assert.equal(diff.removedCount, 1);
  assert.equal(diff.addedCount, 2);
});

test('formatUnifiedDiff produces standard --- / +++ unified patch headers', () => {
  const patch = formatUnifiedDiff('snippet.ts', 'const x = 1;', 'const x = 2;');
  assert.ok(patch.includes('--- a/snippet.ts'));
  assert.ok(patch.includes('+++ b/snippet.ts'));
  assert.ok(patch.includes('-const x = 1;'));
  assert.ok(patch.includes('+const x = 2;'));
});

test('suggestSafeCodeRemediation replaces eval and innerHTML safely', () => {
  const unsafe = `const x = eval(raw);\nel.innerHTML = userText;`;
  const proposal = suggestSafeCodeRemediation(unsafe);
  assert.ok(!proposal.patchedCode.includes('eval('));
  assert.ok(!proposal.patchedCode.includes('.innerHTML ='));
  assert.ok(proposal.patchedCode.includes('.textContent ='));
  assert.ok(proposal.appliedFixes.length >= 2);
});
