import test from 'node:test';
import assert from 'node:assert/strict';
import { billedTokens, compareStrategies, breakEvenReadTokens, kernelTax, DEFAULT_SESSION } from '../src/cost.mjs';

test('billedTokens bills the context once per turn and grows it per appended payload', () => {
  const one = billedTokens({ contextTokens: 1000, payloads: [500], tailTurns: 2 });
  // turn 1: 1000, turn 2: 1500, then 2 more turns at 1500
  assert.equal(one, 1000 + 1500 + 1500 + 1500);
});

test('a single small payload always beats a larger one at the same call count', () => {
  const r = compareStrategies({ baseline: [4000], shielded: [200], contextTokens: 10000, turnsRemaining: 4 });
  assert.ok(r.saved > 0);
  assert.equal(r.extraCalls, 0);
});

test('a second round trip can cost more than it saves on a small file', () => {
  const r = compareStrategies({ baseline: [800], shielded: [300, 80], contextTokens: 20000, turnsRemaining: 3 });
  assert.ok(r.saved < 0, `expected the two-call pattern to lose, got ${r.saved}`);
  assert.equal(r.extraCalls, 1);
});

test('break-even rises with the context size and falls with the turn horizon', () => {
  const small = breakEvenReadTokens({ contextTokens: 5000, turnsRemaining: 8, outlineTokens: 300, sliceTokens: 60 });
  const large = breakEvenReadTokens({ contextTokens: 40000, turnsRemaining: 8, outlineTokens: 300, sliceTokens: 60 });
  assert.ok(large > small);
  const fewTurns = breakEvenReadTokens({ contextTokens: 20000, turnsRemaining: 1, outlineTokens: 300, sliceTokens: 60 });
  const manyTurns = breakEvenReadTokens({ contextTokens: 20000, turnsRemaining: 20, outlineTokens: 300, sliceTokens: 60 });
  assert.ok(fewTurns > manyTurns);
});

test('kernelTax multiplies the always-on block by every turn of the session', () => {
  assert.equal(kernelTax({ kernelTokens: 50, sessionTurns: 60 }), 3000);
  assert.equal(kernelTax({ kernelTokens: 0, sessionTurns: 60 }), 0);
});

test('default session parameters stay explicit and sane', () => {
  assert.ok(DEFAULT_SESSION.contextTokens > 0);
  assert.ok(DEFAULT_SESSION.turnsRemaining >= 1);
});
