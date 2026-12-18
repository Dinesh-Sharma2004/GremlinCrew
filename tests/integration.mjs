import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
  await import('../scripts/feedback-drill.mjs');
});
