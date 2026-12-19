import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, cpSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { git, initFixture } from '../src/process.mjs';
import { processFile } from '../src/crew.mjs';
import { pathToFileURL } from 'node:url';
test('Real Stryker rejects a surviving comparison then catches it after an added test', async () => {
  const marker = 'ci-' + Date.now();
  const argv = process.argv;
  try {
    process.argv = [process.execPath, resolve('src/cli.mjs'), '--demo', '--id', marker];
    await import('../src/cli.mjs');
    const dir = resolve('runs', marker);
    const receipt = JSON.parse(readFileSync(resolve(dir, 'report.json'))).rows[0];
    assert.equal(receipt.status, 'held');
    assert.equal(receipt.clean, true);
    assert.equal(receipt.passes, 3);
    assert.equal(receipt.verdict.gains.length, 1);
    assert.equal(receipt.verdict.newScore, 100);
    const log = readFileSync(resolve(dir, 'events.jsonl'), 'utf8');
    await import(pathToFileURL(resolve('src/cli.mjs')).href + '?second');
    assert.equal(readFileSync(resolve(dir, 'events.jsonl'), 'utf8'), log);
  } finally {
    process.argv = argv;
  }
});
test('A failing simulated SonarQube gate elicits exactly two revisions', async () => {
  const { result } = await import('../scripts/feedback-drill.mjs');
  assert.equal(result.status, 'rejected');
  assert.equal(result.gate, 'ERROR');
  assert.deepEqual(
    result.attempts.map(({ attempt }) => attempt),
    [0, 1, 2],
  );
});
test('A probe must distinguish a survivor before the full suite and Stryker can verify it', async () => {
  const id = 'deep-' + Date.now();
  const dir = resolve('runs', id);
  const target = join(dir, 'fixture');
  mkdirSync(dir, { recursive: true });
  cpSync(resolve('example'), target, { recursive: true });
  initFixture(target);
  const revision = git(target, 'rev-parse', 'HEAD');
  const result = await processFile({
    id,
    target,
    dir,
    revision,
    deep: true,
    key: '100000000002',
    item: { file: 'src/dispatch.js' },
    author: async ({ before, feedback }) => {
      assert.equal(before.length, 1);
      return feedback.length ? [{ args: [17], expected: 'tomorrow' }] : [{ args: [16], expected: 'today' }];
    },
  });
  assert.deepEqual(result.probes[0].trials, ['same result on both versions', 'distinguished']);
  assert.equal(result.status, 'held');
  assert.equal(result.passes, 3);
  assert.equal(result.verdict.gains.length, 1);
  assert.equal(git(target, 'status', '--porcelain'), '');
});
