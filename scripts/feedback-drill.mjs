import assert from 'node:assert/strict';
import { cpSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { git, initFixture } from '../src/process.mjs';
import { processFile } from '../src/crew.mjs';
import { journal } from '../src/journal.mjs';
const id = 'feedback-' + Date.now();
const dir = resolve('runs', id);
const target = join(dir, 'fixture');
mkdirSync(dir, { recursive: true });
cpSync(resolve('example'), target, { recursive: true });
initFixture(target);
const revision = git(target, 'rev-parse', 'HEAD');
const item = { file: 'src/dispatch.js', churn: 1, risk: 32, issues: [], coverage: null };
let calls = 0;
const options = {
  dir,
  target,
  revision,
  id,
  key: '100000000001',
  item,
  example: true,
  async author({ feedback }) {
    if (calls) assert.equal(feedback[0].message, 'Review attempt ' + calls);
    calls++;
    return [
      { args: [17], expected: 'tomorrow' },
      { args: [calls], expected: 'today' },
    ];
  },
  async publish(row) {
    assert.equal(row.attempt, calls - 1);
    assert.ok(row.verdict.gains.length === 1);
    assert.equal(row.clean, true);
    if (calls > 1) assert.match(row.previousBlob, /^[a-f0-9]{40}$/);
    return { pr: null, gate: 'ERROR', ready: false, issues: [{ message: 'Review attempt ' + calls }] };
  },
};
export const result = await processFile(options);
assert.equal(calls, 3);
assert.equal(result.status, 'rejected');
assert.equal(result.attempts.length, 3);
assert.deepEqual(await processFile(options), result);
assert.equal(calls, 3);
assert.equal(
  journal(dir)
    .read()
    .filter((e) => e.kind === 'sonar_reject').length,
  3,
);
console.log('Simulated gate rejected all three real test patches. No further calls after restart.');
