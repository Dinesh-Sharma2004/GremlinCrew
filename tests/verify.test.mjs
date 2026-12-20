import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verify } from '../src/verify.mjs';
import { main } from '../scripts/verify-log.mjs';
import { save } from '../src/journal.mjs';
const event = (minute, kind, file = 'src/f.js', step = 'scout') => ({
  at: new Date(minute * 60000).toISOString(),
  kind,
  file,
  step,
});
const complete = [
  { ...event(0, 'shift_started'), queued: 1 },
  ...Array.from({ length: 23 }, (_, i) => event((i + 1) * 15, 'done', 'src/f.js', 'step-' + i)),
  event(360, 'complete'),
  { ...event(360, 'file_done'), status: 'held' },
  { ...event(360, 'shift_finished'), files: 1, errors: 0, remaining: 0 },
];
const resumed = [
  { ...event(0, 'shift_started'), queued: 1 },
  event(0, 'done'),
  event(1, 'shift_resumed'),
  event(2, 'resume'),
  event(22, 'reuse'),
  event(23, 'complete'),
  { ...event(23, 'file_done'), status: 'held' },
  { ...event(23, 'shift_finished'), files: 1, errors: 0, remaining: 0 },
];
test('Verification enforces duration and gap thresholds inclusively', () => {
  const v = verify(complete);
  assert.equal(v.ok, true);
  assert.equal(v.hours, 6);
  assert.equal(v.longestGapMin, 15);
  assert.equal(v.repeats, 0);
  assert.equal(verify(complete, { minHours: 7 }).ok, false);
  assert.equal(verify(complete, { maxGapMin: 14 }).ok, false);
  assert.equal(verify([]).ok, false);
  assert.equal(verify([...complete, { at: 'bad' }]).ok, false);
  assert.equal(verify(complete.slice(0, -1), { minHours: 0 }).ok, false);
});
test('Recovery requires ordered evidence of resumed work and distinguishes reused steps from repeat completions', () => {
  const options = { recovery: true };
  const result = verify(resumed, options);
  assert.equal(result.ok, true);
  assert.equal(result.resumes, 2);
  assert.equal(result.reused, 1);
  assert.equal(verify(resumed).ok, false);
  assert.equal(verify([...resumed, event(24, 'done')], options).repeats, 1);
  assert.equal(
    verify([...resumed.slice(0, 5), event(22, 'done', 'src/f.js', 'author'), ...resumed.slice(5)], options)
      .ok,
    true,
  );
  for (const events of [
    resumed.filter((e) => e.kind !== 'reuse'),
    [event(1, 'reuse'), event(2, 'resume'), event(3, 'shift_finished')],
    [event(1, 'resume'), event(2, 'reuse', 'src/b.js'), event(3, 'shift_finished')],
  ])
    assert.equal(verify(events, options).ok, false);
});
test('Verifier CLI reads local merged events and prints a single verdict with a matching exit code', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gremlin-verify-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'runs', 'plug-1');
  mkdirSync(dir, { recursive: true });
  save(join(dir, 'report.json'), { events: resumed });
  const check = (args, code, pattern) => {
    const lines = [];
    assert.equal(
      main(args, root, (line) => lines.push(line)),
      code,
    );
    assert.equal(lines.length, 1);
    assert.match(lines[0], pattern);
  };
  check(['plug-1', '--recovery'], 0, /RECOVERY OK.*0 repeated steps, 1 reused/);
  for (const args of [
    [],
    ['../private'],
    ['missing'],
    ['plug-1'],
    ['plug-1', '--foo'],
    ['plug-1', '--min-hours', '-2'],
  ])
    check(args, 1, /^FAILED:/);
  save(join(dir, 'report.json'), { events: complete });
  check(['plug-1', '--min-hours', '6'], 0, /UNATTENDED OK: 6.0h/);
});

test('A timeline of errors or a long stall between real steps cannot prove unattended work', () => {
  const padded = complete.map((e, i) => (e.kind === 'done' && i !== 1 ? { ...e, kind: 'file_error' } : e));
  assert.equal(verify(padded).ok, false);
  const failed = padded.map((e) => (e.kind === 'shift_finished' ? { ...e, errors: 1 } : e));
  assert.equal(verify(failed, { maxGapMin: 500 }).ok, false);
  for (const list of [
    complete.filter((e) => e.kind !== 'file_done'),
    complete.filter((e) => e.kind !== 'complete'),
    [...complete.slice(0, -1), { ...complete.at(-1), files: 2 }],
    [...complete.slice(0, -1), { ...complete.at(-1), remaining: 4 }],
    [complete[0], ...complete],
    [complete[0], ...complete.slice(1).map((e) => (e.kind === 'done' ? { ...e, kind: 'file_error' } : e))],
    [complete[0], event(0, 'shift_resumed'), ...complete.slice(1)],
    [...complete, event(361, 'file_error')],
  ])
    assert.equal(verify(list).ok, false);
  assert.equal(verify([event(0, 'sonar_read'), ...complete]).ok, true);
  assert.equal(
    verify(
      complete.map((e) =>
        e.kind === 'shift_started'
          ? { ...e, queued: 5 }
          : e.kind === 'shift_finished'
            ? { ...e, remaining: 4 }
            : e,
      ),
    ).ok,
    true,
  );
});
test('Recovery must reuse the same previously saved step after restart and finish that file', () => {
  const ok = (list) => verify(list, { recovery: true }).ok;
  for (const list of [
    resumed.filter((e) => e.kind !== 'done'),
    resumed.map((e) => (e.kind === 'reuse' ? { ...e, step: 'different' } : e)),
    resumed.map((e) => (e.kind === 'reuse' ? { ...e, file: 'other' } : e)),
    [resumed[0], resumed[2], resumed[3], event(4, 'done'), ...resumed.slice(4)],
    resumed.filter((e) => e.kind !== 'complete'),
  ])
    assert.equal(ok(list), false);
});
