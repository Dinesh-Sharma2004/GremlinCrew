import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNightly } from '../scripts/nightly.mjs';
import { load, save } from '../src/journal.mjs';
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'gremlin-nightly-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const now = new Date(2026, 2, 20, 23, 5);
  const runs = join(root, 'runs'),
    marker = join(runs, '.active-shift');
  const config = join(root, 'gremlin.config.json');
  save(config, { start: { hour: 23 } });
  const calls = [];
  const spawn = (...args) => {
    calls.push(args);
    return { status: 7 };
  };
  return { root, now, spawn, calls, marker, config, runs };
}

test('Nightly launches the configured local CLI, keeps a live worker and recovers a stale PID', (t) => {
  const f = setup(t);
  assert.equal(runNightly(f), 7);
  const state = load(f.marker),
    dir = join(f.runs, state.id);
  assert.deepEqual(f.calls[0], [
    process.execPath,
    ['--env-file-if-exists=.env', 'src/cli.mjs', '--config', 'gremlin.config.json', '--id', state.id],
    { cwd: f.root, stdio: 'inherit' },
  ]);
  mkdirSync(dir);
  const pid = join(dir, 'running.pid');
  writeFileSync(pid, String(process.pid));
  assert.equal(runNightly(f), 0);
  assert.equal(f.calls.length, 1);
  assert.equal(runNightly({ ...f, alive: () => false }), 7);
  assert.equal(load(f.marker).restarts, 1);
  assert.equal(f.calls[1][1].at(-1), state.id);
  writeFileSync(pid, 'invalid');
  assert.equal(runNightly(f), 7);
  save(f.marker, { ...state, restarts: 5 });
  assert.equal(runNightly(f), 1);
  writeFileSync(join(dir, 'events.jsonl'), '{"kind":"shift_finished"}\n{"kind":"late"}\n{"partial"');
  assert.equal(runNightly(f), 0);
  assert.equal(f.calls.length, 3);
});
test('Malformed markers and config never start another worker', (t) => {
  const f = setup(t);
  mkdirSync(f.runs);
  const state = { date: '2026-03-20', id: 'night-1', restarts: 0 };
  for (const override of [{ id: '../danger' }, { date: null }, { restarts: -1 }]) {
    save(f.marker, { ...state, ...override });
    assert.equal(runNightly(f), 1);
  }
  save(f.config, { start: { hour: 24 } });
  assert.equal(runNightly(f), 1);
  assert.equal(f.calls.length, 0);
});
test('A failed launch preserves the marker and propagates failure', (t) => {
  const f = setup(t);
  assert.equal(runNightly({ ...f, spawn: () => ({ error: new Error('spawn') }) }), 1);
  assert.equal(runNightly({ ...f, spawn: () => ({ status: null }) }), 1);
  assert.equal(load(f.marker).restarts, 1);
});

test('The next scheduled night skips an expired, interrupted plan', (t) => {
  const f = setup(t);
  assert.equal(runNightly(f), 7);
  const first = load(f.marker),
    dir = join(f.runs, first.id);
  mkdirSync(dir);
  save(join(dir, 'plan.json'), { started: f.now.getTime(), settings: { hours: 8 } });
  assert.equal(runNightly({ ...f, now: new Date(f.now.getTime() + 9 * 3600000) }), 0);
  assert.equal(runNightly({ ...f, now: new Date(f.now.getTime() + 24 * 3600000) }), 7);
  assert.notEqual(load(f.marker).id, first.id);
});

test('A provider block does not trigger scheduled restart attempts', (t) => {
  const f = setup(t);
  assert.equal(runNightly(f), 7);
  const state = load(f.marker),
    dir = join(f.runs, state.id);
  mkdirSync(dir);
  writeFileSync(join(dir, 'events.jsonl'), JSON.stringify({ kind: 'shift_blocked' }) + '\n');
  assert.equal(runNightly(f), 0);
  assert.equal(f.calls.length, 1);
  assert.equal(runNightly({ ...f, now: new Date(f.now.getTime() + 86400000) }), 7);
  assert.notEqual(load(f.marker).id, state.id);
});
