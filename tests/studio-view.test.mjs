import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pulse } from '../studio/pulse.mjs';
import { Script } from 'node:vm';
import { publicRows, inspectReport, prepareViewer } from '../studio/viewer.mjs';

test('Studio keeps probe attempts separate and ignores paths outside the benchmark', () => {
  const file = 'src/sample.js';
  const log = [
    ['file_started', {}],
    ['mutants', { count: 8, survivors: 1 }],
    ['probe_result', { index: 0, line: 6, outcome: 'same' }],
    ['probe_result', { index: 0, line: 6, outcome: 'distinguished' }],
    ['checkpoint', { phase: 'finished', completed: ['input', 'final'] }],
    ['file_done', { status: 'held' }],
    ['file_started', { file: '../local.env' }],
    ['file_done', { file: '../local.env', status: 'held' }],
    ['file_started', { file: 'src/in_progress.js' }],
  ]
    .map(([kind, event]) => '2026-12-19T01:01:01.000Z ' + kind + ' ' + JSON.stringify({ file, ...event }))
    .join('\n');
  const result = publicRows(log);
  assert.equal(result.length, 1);
  assert.equal(result[0].file, file);
  assert.deepEqual(result[0].steps, ['input', 'final']);
  assert.deepEqual(result[0].probes, [{ index: 0, line: 6, trials: ['same', 'distinguished'] }]);
  assert.equal(result[0].mutationCount, 8);
  assert.equal(result[0].passes, null);
});
test('Only a matching public revision gets a source snapshot and private receipt fields are excluded', () => {
  const file = 'src/a.js';
  const report = {
    id: 'test',
    revision: 'unrelated',
    queued: 1,
    rows: [{ file, reason: null, status: 'clean', checkout: 'private' }],
    events: [{ file, kind: 'checkpoint', phase: 'finished', completed: ['input', 'final'] }],
  };
  const sample = inspectReport(report, { [file]: 'example' });
  assert.equal(sample.rows[0].source, '');
  assert.equal('checkout' in sample.rows[0], false);
  assert.deepEqual(sample.rows[0].steps, ['input', 'final']);
  report.revision = 'cc130a5adac67d13fe775d98739b6692aaee379a';
  assert.equal(inspectReport(report, { [file]: 'example' }).rows[0].source, 'example');
});
test('Studio page packages three parseable nonce scripts without private CLI reports', () => {
  const markup = prepareViewer(process.cwd());
  const parts = [...markup.matchAll(/<script nonce="__OMEGA_STUDIO_CSP_NONCE__">([\s\S]*?)<\/script>/g)];
  assert.equal(parts.length, 3);
  for (const [, code] of parts) assert.doesNotThrow(() => new Script(code));
  assert.match(markup, /Published excerpt/);
  assert.doesNotMatch(markup, /workflow_run_|gremlin-night-0[23]|#t=/);
  const rows = publicRows(readFileSync('runs/overnight-evidence.log', 'utf8'));
  assert.equal(rows.length, 84);
  assert.equal(rows.flatMap((r) => r.probes).flatMap((p) => p.trials).length, 648);
});

test('Night shift exposes only a verified public filename, counts and stage while the workflow runs', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gremlin-monitor-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'runs', 'night-test'),
    key = '0123456789ab';
  mkdirSync(join(dir, key), { recursive: true });
  const file = 'src/a.js',
    allowed = new Set([file, 'src/b.js']);
  const plan = {
    started: 1,
    settings: { revision: 'cc130a5adac67d13fe775d98739b6692aaee379a', deep: true, target: 'private-root' },
    queue: [{ file }, { file: 'src/b.js' }],
  };
  const savePlan = () => writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
  savePlan();
  writeFileSync(
    join(dir, 'events.jsonl'),
    JSON.stringify({ kind: 'file_started', key, file, note: 'secret' }) + '\n{',
  );
  writeFileSync(
    join(dir, key, 'events.jsonl'),
    JSON.stringify({ kind: 'start', step: 'author', source: 'secret' }) + '\n',
  );
  const snap = pulse(root, allowed, () => true);
  assert.equal(snap.state, 'Running');
  assert.equal(snap.file, file);
  assert.equal(snap.role, 'Author');
  assert.doesNotMatch(JSON.stringify(snap), /private|secret|0123456789ab/);
  assert.equal(pulse(root, allowed, () => false).state, 'Stopped');
  assert.equal(pulse(root, new Set([file])), null);
  plan.settings.revision = 'different';
  savePlan();
  assert.equal(pulse(root, allowed), null);
});
