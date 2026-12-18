import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
const id = 'recovery-' + Date.now();
const dir = 'runs/' + id;
const args = ['src/cli.mjs', '--demo', '--id', id];
const first = spawn(process.execPath, args, {
  stdio: 'inherit',
  env: { ...process.env, GREMLIN_DRILL: '1' },
});
const closed = once(first, 'close');
const limit = Date.now() + 180000;
let job;
while (!job) {
  if (first.exitCode !== null || first.signalCode) throw Error('Expected a live worker');
  if (Date.now() > limit) {
    first.kill('SIGKILL');
    await closed;
    throw Error('Drill did not reach the retest');
  }
  if (existsSync(dir))
    job = readdirSync(dir)
      .map((k) => dir + '/' + k)
      .find((folder) => existsSync(folder + '/interrupted'));
  await delay(70);
}
const checkpoint = JSON.parse(readFileSync(job + '/checkpoint.json', 'utf8'));
assert.deepEqual(checkpoint.nextNodeIds, ['judge']);
console.log('Interrupting isolated worker', first.pid, 'during Judge, before the retest');
assert(first.kill('SIGKILL'));
await closed;
const next = spawn(process.execPath, args, { stdio: 'inherit' });
const [status] = await once(next, 'close');
assert.equal(status, 0);
const events = readFileSync(job + '/events.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const count = (kind, step) => events.filter((e) => e.kind === kind && e.step === step).length;
for (const step of [
  'baseline',
  'scout',
  'author',
  'gremlin',
  'proposal-0',
  'try-0-suite-1',
  'try-0-suite-2',
  'try-0-suite-3',
  'try-0-mutation',
  'reporter',
])
  assert.equal(count('start', step), 1, step);
assert.equal(count('start', 'judge'), 2);
assert.equal(count('resume', undefined), 1);
const receipt = JSON.parse(readFileSync(job + '/receipt.json', 'utf8'));
assert.equal(receipt.status, 'held');
assert.equal(receipt.verdict.gains.length, 1);
console.log(
  'Recovery passed. One baseline, one proposal, three test passes, one mutation retest, one receipt.',
  id,
);
