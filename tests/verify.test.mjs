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
  event(0, 'shift_started'),
  ...Array.from({ length: 23 }, (_, i) => event((i + 1) * 15, 'done', 'src/' + i + '.js')),
  event(360, 'shift_finished'),
];
const resumed = [
  event(0, 'done'),
  event(1, 'shift_resumed'),
  event(2, 'resume'),
  event(22, 'reuse'),
  event(23, 'shift_finished'),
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
  assert.equal(verify([...resumed, event(24, 'done', 'src/f.js', 'author')], options).ok, true);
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
