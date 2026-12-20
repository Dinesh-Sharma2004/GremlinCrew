import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { initFixture, git } from '../src/process.mjs';
import { acceptsArguments, integerRule } from '../src/contract.mjs';
import { save } from '../src/journal.mjs';
import { due, nextState, reviewVersion } from '../src/pending-state.mjs';
import { queueView } from '../src/queue-view.mjs';
import { followUp, planFollowUp, guidedAuthor } from '../src/followup.mjs';
import { triage, fragileCase } from '../src/triage.mjs';
import { classifyReplay, replayTimeouts } from '../src/replay.mjs';
import { tick, watch, isDue } from '../scripts/watch.mjs';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'crew-autonomy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  return dir;
}

const source = '/** @param {number} x */ export default function f(x) {}';
const guard = { key: 'guard', status: 'Survived', mutator: 'EqualityOperator', line: 1 };
const text = { key: 'text', status: 'Survived', mutator: 'StringLiteral', line: 1 };
const proposal = { args: [0], expected: 5 };
const held = {
  file: 'src/dispatch.js',
  key: 'abc123123abc',
  status: 'held',
  before: [guard, text],
  verdict: { gains: ['guard'] },
};

test('A saved receipt triggers the right action without a prompt', () => {
  const action = (row, cases = [], src = source) => triage({ ...held, ...row }, src, cases).action;
  assert.equal(action({ status: 'ready' }), 'complete');
  assert.equal(action({ status: 'clean' }), 'complete');
  assert.equal(action({ status: 'clean', before: [] }), 'blocked');
  assert.equal(action({ status: 'rejected', reason: 'Source is not a callable target' }), 'blocked');
  assert.equal(action({ status: 'error', reason: 'The unchanged suite is failing' }), 'blocked');
  assert.equal(action({ status: 'error', reason: 'HTTP 503' }), 'resume');
  assert.equal(action({ pr: 'https://github.com/test/repo/pull/1' }), 'gate');
  assert.equal(action({ before: [{ ...guard, status: 'Timeout' }] }), 'replay');
  assert.equal(action({ before: [text] }), 'blocked');
  assert.equal(action({ verdict: { gains: ['text'] } }), 'revise');
  assert.equal(action({ status: 'rejected' }), 'revise');
  assert.equal(action({}, [proposal]), 'review');
  assert.equal(action({}, [{ args: ['1'], expected: 1 }]), 'revise');
  assert.equal(action({}, [{ args: [0], expected: -3e-8 }]), 'revise');
  assert.equal(action({}, [], source.replace('number', 'Function')), 'blocked');
  assert.equal(fragileCase({ args: [0], expected: 0 }), false);
});

test('Guided revisions salvage valid cases then give Tirion concrete feedback and filter tiny zero-input artifacts', async () => {
  const plan = planFollowUp(held, source, [proposal, { args: ['x'], expected: 2 }]);
  assert.deepEqual(plan.focus([guard, text]), [guard]);
  assert.deepEqual(plan.focus([{ ...guard, key: 'new' }]), [{ ...guard, key: 'new' }]);
  const calls = [];
  const ask = async (req) => {
    calls.push(req.feedback);
    return [proposal, { args: [0], expected: 1e-9 }];
  };
  const input = { before: [guard], feedback: [], log: () => {} };
  const author = guidedAuthor(plan, null, ask);
  assert.deepEqual(await author(input), [proposal]);
  assert.equal(calls.length, 0);
  assert.deepEqual(await author({ ...input, feedback: ['same result'] }), [proposal]);
  assert.match(calls[0].join(' '), /documented types.*same result/);
  await guidedAuthor(plan, { attempts: 1, reason: 'failed comparison' }, ask)(input);
  assert.match(calls[1].join(' '), /failed comparison/);
});

test('Retries are finite and waiting for an outage does not spend an author revision', () => {
  assert.equal(due(null, 0), true);
  let state = nextState(null, { kind: 'retry', reason: 'no gain' }, 0);
  assert.equal(due(state, 0), true);
  assert.equal(nextState(state, { kind: 'retry' }, 0).status, 'blocked');
  for (let i = 1; i <= 5; i++) {
    state = nextState(state, { kind: i === 2 ? 'gate' : 'provider' }, 0);
    assert.equal(state.status, 'waiting');
    assert.equal(state.attempts, 1);
    assert.equal(state.nextAt, Math.min(60000 * 2 ** (i - 1), 900000));
    assert.equal(due(state, state.nextAt - 1), false);
    assert.equal(due(state, state.nextAt), true);
  }
  assert.equal(nextState(state, { kind: 'provider' }, 0).status, 'blocked');
  assert.throws(() => nextState(null, { kind: 'merge' }, 0), /Invalid/);
});

test('No result is inferred from a partial, cancelled, empty or conflicting test transcript', () => {
  const tap = 'TAP version 13\n1..1\n# tests 2\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
  assert.equal(classifyReplay(tap, 0), 'tests passed');
  assert.equal(
    classifyReplay(tap.replace('pass 2', 'pass 1').replace('fail 0', 'fail 1'), 1),
    'tests failed',
  );
  for (const [s, exit] of [
    [tap, 1],
    [tap.replace('tests 2', 'tests 0'), 0],
    [tap + '# tests 2\n', 0],
    [tap.replace('cancelled 0', 'cancelled 1'), 1],
    ['', 0],
  ]) {
    assert.equal(classifyReplay(s, exit), 'inconclusive');
  }
});

test('Replay restores the tracked file after a crash, isolates only timeout mutations and reuses each completion', async (t) => {
  const work = scratch(t);
  mkdirSync(join(work, 'src'));
  mkdirSync(join(work, 'test'));
  const file = 'src/example.js',
    path = join(work, file);
  const original = 'export default 2;\n';
  writeFileSync(path, original);
  writeFileSync(join(work, 'package.json'), '{"type":"module"}');
  writeFileSync(
    join(work, 'test/example.test.js'),
    "import n from '../src/example.js';import test from 'node:test';import assert from 'node:assert/strict';test('two',()=>assert.equal(n,2));",
  );
  initFixture(work);
  writeFileSync(path, 'damaged');
  const mutation = {
    status: 'Timeout',
    line: 1,
    original: '2',
    key: JSON.stringify([1, 16, 1, 17, 'NumberLiteral', '1']),
  };
  let calls = 0;
  const cache = new Map();
  const options = {
    work,
    file,
    before: [guard, mutation],
    once: (k, doIt) => {
      if (!cache.has(k)) {
        cache.set(k, doIt());
        calls++;
      }
      return cache.get(k);
    },
    log: () => {},
    deadline: Infinity,
  };
  const result = await replayTimeouts(options);
  assert.equal(result.retryBaseline, true);
  assert.equal(result.outcomes[0].outcome, 'tests failed');
  assert.equal(readFileSync(path, 'utf8'), original);
  assert.deepEqual(await replayTimeouts(options), result);
  assert.equal(calls, 1);
  assert.equal((await replayTimeouts({ ...options, once: () => 'timeout' })).retryBaseline, false);
  await assert.rejects(replayTimeouts({ ...options, file: '../oops' }), /Unsafe/);
  await assert.rejects(replayTimeouts({ ...options, deadline: 1 }), /budget/);
  assert.equal(git(work, 'status', '--porcelain'), '');
});

function input(t) {
  const dir = scratch(t),
    target = join(dir, 'fixture');
  cpSync(resolve('example'), target, { recursive: true });
  initFixture(target);
  const revision = git(target, 'rev-parse', 'HEAD');
  const row = { ...held, status: 'rejected', revision };
  mkdirSync(join(dir, row.key));
  save(join(dir, row.key, 'baseline.json'), row.before);
  return { dir, settings: { target, revision, deep: true }, report: { rows: [row] }, deadline: 1e7 };
}

test('Automatic follow-up recovers transient failure, revises a bad candidate and never repeats a completed item', async (t) => {
  const shift = input(t);
  let time = 1;
  const attempts = [];
  const services = {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    processItem: async (opt) => {
      attempts.push(opt.dir);
      assert.equal(opt.publish, undefined);
      assert.equal(opt.revision, shift.settings.revision);
      if (attempts.length === 1) throw Error('HTTP 503');
      if (attempts.length === 2) return { status: 'rejected', reason: 'Use a different boundary' };
      return { ...held, clean: true, passes: 3 };
    },
  };
  const result = await followUp(shift, services);
  assert.equal(result.counts.verified, 1);
  assert.equal(attempts.length, 3);
  assert.equal(attempts[0], attempts[1]);
  assert.notEqual(attempts[1], attempts[2]);
  assert.deepEqual(await followUp(shift, services), result);
  assert.equal(attempts.length, 3);
  assert.equal(time, 60001);
  assert.ok(existsSync(join(shift.dir, 'follow-up/index.html')));
  assert.equal(shift.report.rows[0].status, 'rejected');
});

test('Paused work resumes from an on-disk receipt, respects budgets and rejects moved or mismatched inputs', async (t) => {
  const shift = input(t),
    row = shift.report.rows[0];
  const now = () => 10;
  const never = () => assert.fail('unexpected worker');
  const opts = { now, processItem: never };
  const paused = await followUp({ ...shift, deadline: 9 }, opts);
  assert.equal(paused.counts.revise, 1);
  assert.equal(await followUp({ ...shift, publish: true }, opts), undefined);
  await assert.rejects(
    followUp({ ...shift, settings: { ...shift.settings, revision: 'moved' } }, opts),
    /revision changed/,
  );
  const folder = join(shift.dir, 'follow-up', row.key, 'round-0');
  mkdirSync(folder, { recursive: true });
  save(join(folder, 'receipt.json'), { status: 'rejected', reason: 'Inconclusive original' });
  const result = await followUp(shift, opts);
  assert.equal(result.counts.blocked, 1);
  const invalid = input(t);
  invalid.report.rows[0].key = '../bad';
  await assert.rejects(followUp(invalid, opts), /path/);
  const stale = input(t);
  stale.report.rows[0].before = [];
  stale.report.rows[0].revision = 'other';
  await assert.rejects(followUp(stale, opts), /revision/);
  const changed = input(t);
  changed.report.rows[0].before = [guard];
  await assert.rejects(followUp(changed, opts), /baseline/);
});

test('Local queue view escapes report data and refreshes only while work is pending', () => {
  const item = { status: 'waiting', file: 'a<file>', reason: '<script>alert(1)</script>', nextAt: 123 };
  const html = queueView({ revision: 'x', items: [item], counts: { waiting: 1 } });
  assert.match(html, /refresh/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(
    queueView({ items: [{ ...item, status: 'verified' }], counts: { verified: 1 } }),
    /refresh/,
  );
  assert.match(queueView({}), /No follow-up/);
});

test('Watcher starts local work only when needed, respects backoff and stops repeated failed launches', (t) => {
  const root = scratch(t),
    dir = join(root, 'runs', 'test');
  mkdirSync(dir, { recursive: true });
  let when = 0,
    launches = 0;
  const shift = { id: 'test', dir, skip: false };
  const opts = {
    root,
    now: () => when,
    prepare: () => shift,
    spawn: (_node, args) => {
      launches++;
      assert.deepEqual(args.slice(-2), ['--night', '--no-publish']);
      return { status: 1 };
    },
  };
  assert.equal(tick(opts), 'failed');
  assert.equal(tick(opts), 'waiting');
  for (let n = 1; n < 5; n++) {
    when += 600000;
    assert.equal(tick(opts), 'failed');
  }
  when += 600000;
  assert.equal(tick(opts), 'blocked');
  assert.equal(launches, 5);
  shift.id = 'new';
  assert.equal(tick({ ...opts, spawn: () => ({ status: 0 }) }), 'done');
  shift.skip = true;
  assert.equal(tick(opts), 'idle');
  shift.completed = true;
  save(join(dir, 'plan.json'), { started: 0, settings: { deep: true, hours: 2 } });
  assert.equal(isDue(shift, when), true);
  assert.equal(isDue(shift, 7200000), false);
  mkdirSync(join(dir, 'follow-up'));
  save(join(dir, 'follow-up', 'finished.json'), { version: reviewVersion });
  assert.equal(isDue(shift, when), false);
  let count = 0;
  assert.equal(
    watch(
      () => ++count,
      (_check, period) => period,
    ),
    600000,
  );
  assert.equal(count, 1);
});

test('Documented counts reject fractional quantities without limiting continuous measurements', () => {
  const subject =
    '/** @param {number} k count of how many elements to take */ export default function take(k) {}';
  assert.equal(acceptsArguments(subject, [1.5]), false);
  assert.equal(acceptsArguments(subject, [1]), true);
  assert.equal(acceptsArguments(subject, [-1]), false);
  assert.equal(integerRule('number of trials')(2.2), false);
  assert.equal(integerRule('size of each chunk. must be a positive integer')(0), false);
  assert.equal(integerRule('an integer')(-2), true);
  assert.equal(integerRule('a non-integer value'), undefined);
  assert.equal(integerRule('number of seconds'), undefined);
  assert.equal(integerRule(undefined), undefined);
});

test('A stricter validator reopens a stale success and keeps the previous evidence', async (t) => {
  const shift = input(t),
    row = shift.report.rows[0];
  const out = join(shift.dir, 'follow-up'),
    folder = join(out, row.key),
    round = join(folder, 'round-0');
  mkdirSync(round, { recursive: true });
  save(join(out, 'finished.json'), { version: 1 });
  save(join(folder, 'state.json'), { status: 'verified', attempts: 0 });
  save(join(round, 'receipt.json'), held);
  save(join(round, 'proposal-0.json'), { cases: [{ args: [0], expected: 0.00000003 }] });
  let calls = 0;
  const summary = await followUp(shift, {
    now: () => 1,
    processItem: async (opts) => {
      assert.equal(opts.dir, join(folder, 'round-1'));
      calls++;
      return { status: 'rejected', reason: 'No behavioral difference' };
    },
  });
  assert.equal(calls, 1);
  assert.equal(summary.counts.blocked, 1);
  assert.equal(JSON.parse(readFileSync(join(round, 'receipt.json'))).status, 'held');
});

test('A corrected prompt reopens only previously untestable responses once', async (t) => {
  const shift = input(t);
  const row = shift.report.rows[0];
  const out = join(shift.dir, 'follow-up');
  const folder = join(out, row.key);
  const previous = join(folder, 'round-1');
  mkdirSync(previous, { recursive: true });
  save(join(folder, 'state.json'), { status: 'blocked', attempts: 2 });
  const receipt = {
    status: 'rejected',
    passes: 0,
    probes: [
      { trials: ['Tirion returned invalid test data: use case objects instead of objects in a tuple'] },
    ],
  };
  save(join(previous, 'receipt.json'), receipt);
  let calls = 0;
  const services = {
    now: () => 1,
    processItem: async (opts) => {
      assert.equal(opts.dir, join(folder, 'round-2'));
      calls++;
      return receipt;
    },
  };
  assert.equal((await followUp(shift, services)).counts.blocked, 1);
  save(join(out, 'finished.json'), { version: 1 });
  await followUp(shift, services);
  assert.equal(calls, 1);
  const decision = JSON.parse(readFileSync(join(out, 'events.jsonl'), 'utf8').split('\n')[0]);
  assert.match(decision.reason, /Do not use a tuple/);
});

test('The queue shows what triggered action and links only to the correct saved evidence', () => {
  const verified = {
    ...held,
    status: 'verified',
    attempts: 1,
    finding: 'Original <issue>',
    reason: 'Three passes',
  };
  const entries = [
    verified,
    { ...held, status: 'review' },
    { ...verified, key: '../other' },
    { ...verified, attempts: '../bad' },
  ];
  const html = queueView({ items: entries });
  assert.match(html, /Original &lt;issue&gt;.*Three passes/);
  assert.ok(html.includes('href="abc123123abc/round-1/receipt.json"'));
  assert.ok(html.includes('href="../abc123123abc/receipt.json"'));
  assert.equal(html.match(/Inspect evidence/g).length, 2);
});

test('A second author round reuses the conclusive Stryker baseline from a timeout replay', async (t) => {
  const shift = input(t);
  const row = shift.report.rows[0];
  row.before = [{ ...guard, status: 'Timeout' }];
  save(join(shift.dir, row.key, 'baseline.json'), row.before);
  const actions = [];
  const result = await followUp(shift, {
    now: () => 1,
    processItem: async ({ followUp: plan }) => {
      actions.push([plan.action, plan.before[0].status]);
      return { ...row, before: [guard], replay: { retryBaseline: true }, reason: 'No test proposed' };
    },
  });
  assert.equal(result.counts.blocked, 1);
  assert.deepEqual(actions, [
    ['replay', 'Timeout'],
    ['revise', 'Survived'],
  ]);
});
