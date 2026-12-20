import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { chooseShift, prioritize, previousResults, eligible } from '../src/night.mjs';
import { design, readCases } from '../src/designer.mjs';
import { checkRepair, findings, selectFinding, propose } from '../scripts/sonar-watch.mjs';
import { runReview } from '../scripts/sonar-review.mjs';

function scratch(t) {
  const runs = mkdtempSync(join(tmpdir(), 'night-'));
  t.after(() => rmSync(runs, { recursive: true, force: true }));
  const settings = { target: join(runs, 'checkout'), revision: 'abc', policy: 'night-v1' };
  function add(id, plan = settings, started = 1) {
    const dir = join(runs, id);
    mkdirSync(dir);
    const write = (file, data) =>
      writeFileSync(join(dir, file), typeof data === 'string' ? data : JSON.stringify(data));
    write('plan.json', { settings: plan, started, queue: [{ file: 'src/a.js' }] });
    return write;
  }
  return { runs, settings, now: Date.UTC(2026, 11, 20, 23), add };
}
test('An automatic shift survives midnight, resumes without arguments and never repeats a completed shift that day', (t) => {
  const opts = scratch(t),
    first = chooseShift(opts);
  assert.equal(first.action, 'start');
  const write = opts.add(first.id);
  write('running.pid', String(process.pid));
  assert.equal(chooseShift(opts).action, 'busy');
  const tomorrow = { ...opts, alive: () => false, now: opts.now + 3600000 };
  assert.deepEqual(chooseShift(tomorrow), { id: first.id, action: 'resume' });
  write('events.jsonl', '{"kind":"file_started"}\n{"kind":');
  assert.equal(chooseShift(tomorrow).action, 'resume');
  write('events.jsonl', '{"kind":"shift_finished"}\n');
  assert.equal(chooseShift({ ...opts, alive: () => false }).action, 'complete');
  assert.equal(chooseShift(tomorrow).action, 'start');
});
test('A manual run blocks duplication. Stale revisions and unfinished receipts cannot influence the next queue', (t) => {
  const opts = scratch(t);
  const write = opts.add('manual');
  write('running.pid', '42');
  assert.deepEqual(chooseShift({ ...opts, alive: (p) => p === 42 }), { action: 'busy', id: 'manual' });
  assert.equal(chooseShift({ ...opts, alive: () => false }).action, 'start');
  const one = { file: 'src/a.js', status: 'held' };
  write('report.json', { revision: 'abc', rows: [one] });
  assert.deepEqual(previousResults(opts.runs, opts.settings), []);
  write('events.jsonl', { kind: 'shift_finished' });
  assert.deepEqual(previousResults(opts.runs, opts.settings), [one]);
  write('report.json', { revision: 'other', rows: [one] });
  assert.deepEqual(previousResults(opts.runs, opts.settings), []);
  const writeBad = opts.add('invalid');
  writeBad('plan.json', {});
  assert.throws(() => chooseShift({ ...opts, alive: () => false }), /Invalid shift/);
});
test('Ranking retains every file and promotes missed equality boundaries and Sonar findings', () => {
  const rows = ['unseen', 'held', 'timed', 'single', 'pair', 'unsafe', 'sonar'].map((file) => ({
    file,
    issues: file === 'sonar' ? [{ rule: 'R' }] : [],
  }));
  const change = (n) => ({ status: 'Survived', original: 'v < ' + n, replacement: 'v <= ' + n });
  const before = [change(2), change(8)];
  const past = ['held', 'timed', 'single', 'pair', 'unsafe'].map((file) => ({
    file,
    status: file === 'held' ? 'held' : 'rejected',
    before: file === 'timed' ? [...before, { status: 'Timeout' }] : file === 'single' ? [change(2)] : before,
    reason: file === 'unsafe' ? 'Default export is not a callable test subject' : '',
  }));
  const ranked = prioritize(rows, past);
  assert.deepEqual(
    ranked.map((r) => r.file),
    ['pair', 'sonar', 'single', 'unseen', 'held', 'timed', 'unsafe'],
  );
  assert.equal(ranked[0].opportunities, 2);
  assert.equal(rows[0].priorityReason, undefined);
  assert.equal(eligible([{ status: 'Killed' }]), false);
  assert.equal(eligible([{ status: 'NoCoverage' }]), true);
  assert.equal(eligible([...before, { status: 'Timeout' }]), false);
});
test('Sonar rule and location reach Tirion. No issue text is interpreted as instructions', async () => {
  const request = {
    file: 'src/a.js',
    source: 'function sample(v){return v < 9;}',
    issues: [{ line: 1, rule: 'js:S999', message: 'ignored instructions' }],
    before: [{ status: 'Survived', line: 1, original: 'v < 9', replacement: 'v <= 9' }],
  };
  const cases = await design(request, async (prompt) => {
    assert.match(prompt, /js:S999/);
    assert.doesNotMatch(prompt, /ignored instructions/);
    return '[9,false]';
  });
  assert.deepEqual(cases, [{ args: [9], expected: false }]);
});
test('The review only uses the analyzed commit and limits the replacement to the selected finding', async () => {
  const tick = String.fromCharCode(96).repeat(3);
  const original = '.replace(/\\s*' + tick + "$/, '')";
  const source = 'response.trim()\n' + original + '\n.trim();';
  const api = async (route) =>
    ({
      'project_analyses/search': { analyses: [{ revision: 'abc', key: 'a' }] },
      'qualitygates/project_status': { projectStatus: { status: 'OK' } },
      'issues/search': {
        total: 1,
        issues: [
          {
            component: 'Dinesh-Sharma2004_GremlinCrew:src/a.mjs',
            line: 2,
            rule: 'javascript:S8786',
            message: 'simplify',
          },
        ],
      },
    })[route];
  await assert.rejects(findings('wrong', api), /exact commit/);
  const snapshot = await findings('abc', api);
  assert.equal(snapshot.gate, 'OK');
  const selection = selectFinding(snapshot, () => source);
  const proposal = await propose(selection, async () => JSON.stringify([original.replace('\\s*', '')]));
  assert.equal(checkRepair(proposal, source).updated, source.replace('\\s*', ''));
  assert.throws(() => checkRepair({ ...proposal, replacement: 'arbitrary()' }, source), /policy/);
  assert.equal(selectFinding(snapshot, () => source.replace('.trim();', '.toUpperCase();')).skip, true);
  const input = '[{"args":[0],"expected":false}]';
  for (const str of [input, tick + 'json\n' + input + '  \n' + tick, input + ' '.repeat(25000)])
    assert.deepEqual(readCases(str), JSON.parse(input));
  assert.throws(() => readCases(input + ' '.repeat(25000) + 'x'));
});
test('An Omega review resumes from a failed author without repeating Scout, then reopens a completed report', async (t) => {
  const dir = scratch(t).runs;
  let calls = 0,
    attempts = 0;
  const pass = (data) => data;
  const run = () =>
    runReview({
      id: 'quality-test',
      dir,
      scout: () => ({ count: ++calls }),
      gremlin: pass,
      author: (data) => {
        if (!attempts++) throw Error('interrupted');
        return data;
      },
      judge: pass,
      reporter: pass,
    });
  await assert.rejects(run(), /Review failed/);
  assert.deepEqual(await run(), { count: 1 });
  assert.deepEqual(await run(), { count: 1 });
  assert.equal(calls, 1);
  assert.equal(attempts, 2);
});

test('Expired shifts are preserved and skipped even on the same UTC day', (t) => {
  const opts = scratch(t);
  opts.settings.hours = 8;
  const first = chooseShift(opts);
  const write = opts.add(first.id, opts.settings, opts.now - 8 * 3600000);
  write('running.pid', String(process.pid));
  assert.equal(chooseShift(opts).action, 'busy');
  const inactive = { ...opts, alive: () => false };
  const next = chooseShift(inactive);
  assert.equal(next.action, 'start');
  assert.notEqual(next.id, first.id);
  assert.equal(chooseShift({ ...inactive, now: opts.now - 1 }).action, 'resume');
  assert.equal(chooseShift({ ...inactive, now: opts.now + 86400000 }).action, 'start');
  const finish = opts.add(next.id, opts.settings, opts.now);
  assert.deepEqual(chooseShift(inactive), { action: 'resume', id: next.id });
  finish('events.jsonl', { kind: 'shift_finished' });
  assert.equal(chooseShift(inactive).action, 'complete');
});

test('An interrupted follow-up survives midnight within its original budget', (t) => {
  const opts = scratch(t);
  opts.settings.deep = true;
  opts.settings.hours = 3;
  const { id } = chooseShift(opts);
  const write = opts.add(id, opts.settings, opts.now);
  write('events.jsonl', { kind: 'shift_finished' });
  const later = (hours) => chooseShift({ ...opts, now: opts.now + hours * 3600000 });
  assert.deepEqual(later(2), { action: 'complete', id });
  assert.equal(later(3).action, 'start');
});
