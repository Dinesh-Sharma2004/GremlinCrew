import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cases, observe } from '../scenarios/cases.mjs';
import { reconcile } from '../scenarios/job-stream.mjs';
import { design, decodeProposal } from '../src/designer.mjs';
import { verifiedGate } from '../src/remote.mjs';
for (const item of cases) {
  test(item.group + ' — ' + item.name, async () => {
    const actual = await observe(item, { design, verifiedGate });
    assert.deepEqual(actual, item.expected);
  });
}
test('Conflicting deliveries and retries are stable across all 120 delivery orders', () => {
  const message = (attempt, seq, state) => Object.freeze({ job: 'unit', attempt, seq, state });
  const events = [
    message(2, 1, 'passed'),
    message(2, 1, 'failed'),
    message(1, 5, 'passed'),
    message(1, 6, 'running'),
    message(2, 1, 'passed'),
  ];
  let count = 0;
  function visit(prefix, remaining) {
    if (!remaining.length) {
      assert.deepEqual(reconcile(prefix), [message(2, 1, 'conflict')]);
      count++;
    } else
      remaining.forEach((e, index) =>
        visit(
          [...prefix, e],
          remaining.filter((_, i) => i !== index),
        ),
      );
  }
  visit([], events);
  assert.equal(count, 120);
});
test('Both proposal formats reject invalid nested values and retain supported forms', () => {
  for (const text of [
    '[{"args":[-0],"expected":true}]',
    '[0,[{"prototype":2}]]',
    '[0,[1e999]]',
    '[[1e999,false]]',
  ])
    assert.throws(() => decodeProposal(text, 1));
  assert.deepEqual(decodeProposal('[[0,false]]', 1), [{ args: [0], expected: false }]);
  assert.deepEqual(decodeProposal('[[0.2,0.8],1]', 1), [{ args: [[0.2, 0.8]], expected: 1 }]);
});
test('Malformed gate evidence cannot clear a draft', () => {
  for (const checks of [null, undefined, {}, [], [null], [false]])
    assert.equal(verifiedGate(checks, 'current', 'OK'), 'pending');
});
