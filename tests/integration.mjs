import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { git, initFixture } from '../src/process.mjs';
import { followUp } from '../src/followup.mjs';
import { processFile, createCrew } from '../src/crew.mjs';
test('Real Stryker rejects a surviving comparison then catches it after an added test', async () => {
  const marker = 'ci-' + Date.now();
  const argv = process.argv;
  try {
    process.argv = [process.execPath, resolve('src/cli.mjs'), '--demo', '--id', marker];
    const { main, readArgs } = await import('../src/cli.mjs');
    const dir = resolve('runs', marker);
    const receipt = JSON.parse(readFileSync(resolve(dir, 'report.json'))).rows[0];
    assert.equal(receipt.status, 'held');
    assert.equal(receipt.clean, true);
    assert.equal(receipt.passes, 3);
    assert.equal(receipt.verdict.gains.length, 1);
    assert.equal(receipt.verdict.newScore, 100);
    const log = readFileSync(resolve(dir, 'events.jsonl'), 'utf8');
    await main(readArgs(), {
      now: Date.now,
      notify: async () => {},
      processItem: () => assert.fail('Completed shift restarted a worker'),
    });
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

test('Deep crew sends a failed PR gate back to Tirion before verified promotion', async () => {
  const id = 'deep-gate-' + Date.now(),
    dir = resolve('runs', id),
    target = join(dir, 'fixture');
  mkdirSync(dir, { recursive: true });
  cpSync(resolve('example'), target, { recursive: true });
  initFixture(target);
  const issues = [{ line: 3, rule: 'test', message: 'exercise both sides' }];
  const feedbacks = [];
  let calls = 0;
  const result = await processFile({
    id,
    target,
    dir,
    deep: true,
    revision: git(target, 'rev-parse', 'HEAD'),
    key: '112233445566',
    item: { file: 'src/dispatch.js' },
    author: async ({ feedback }) => {
      feedbacks.push(feedback);
      return [
        { args: [17], expected: 'tomorrow' },
        ...(feedback.length ? [{ args: [16], expected: 'today' }] : []),
      ];
    },
    publish: async (row) => {
      assert.equal(row.path, 'test/gremlin-dispatch-112233.test.js');
      assert.equal(row.passes, 3);
      assert.equal(row.clean, true);
      assert.ok(row.verdict.gains.length);
      return calls++
        ? { gate: 'OK', ready: true, pr: 'https://github.com/team/demo/pull/1' }
        : { gate: 'ERROR', ready: false, issues };
    },
  });
  assert.deepEqual(feedbacks, [[], issues]);
  assert.equal(calls, 2);
  assert.equal(result.status, 'ready');
  assert.equal(result.gate, 'OK');
});

test('Omega characterizes a real dispatch boundary and Stryker verifies the observed assertion', async () => {
  const id = 'characterized-' + Date.now(),
    dir = resolve('runs', id),
    target = join(dir, 'fixture');
  mkdirSync(dir, { recursive: true });
  cpSync(resolve('example'), target, { recursive: true });
  initFixture(target);
  const row = await processFile({
    id,
    dir,
    target,
    revision: git(target, 'rev-parse', 'HEAD'),
    characterize: true,
    key: 'ca5e12345678',
    item: { file: 'src/dispatch.js' },
    author: async ({ characterize }) => {
      assert.equal(characterize, true);
      return [{ args: [17] }];
    },
  });
  assert.equal(row.characterize, true);
  assert.ok(row.code.includes('"tomorrow"'));
  assert.equal(row.status, 'held');
  assert.equal(row.passes, 3);
  assert.equal(row.verdict.gains.length, 1);
  assert.equal(git(target, 'status', '--porcelain'), '');
});

test('A failure in the unchanged target stops Omega before proposals, mutation scoring and publication', async () => {
  const id = 'baseline-failure-' + Date.now(),
    dir = resolve('runs', id),
    target = join(dir, 'fixture');
  mkdirSync(dir, { recursive: true });
  cpSync(resolve('example'), target, { recursive: true });
  writeFileSync(join(target, 'test', 'existing.test.js'), "throw Error('existing bug');\n");
  initFixture(target);
  const revision = git(target, 'rev-parse', 'HEAD');
  await assert.rejects(
    processFile({
      id,
      dir,
      target,
      revision,
      key: '000000000099',
      item: { file: 'src/dispatch.js' },
      author: () => assert.fail('model called'),
      publish: () => assert.fail('PR opened'),
    }),
    /unchanged suite is failing/,
  );
  assert.match(readFileSync(join(dir, 'original.log'), 'utf8'), /existing bug/);
  const log = readFileSync(join(dir, 'events.jsonl'), 'utf8');
  assert.doesNotMatch(log, /"step":"(baseline|author|judge|reporter)"/);
  assert.equal(git(target, 'status', '--porcelain'), '');
});

test('A late failed draft analysis automatically sends its findings back for a verified revision exactly once', async () => {
  const id = 'late-' + Date.now(),
    dir = resolve('runs', id),
    target = join(dir, 'fixture');
  mkdirSync(dir, { recursive: true });
  cpSync(resolve('example'), target, { recursive: true });
  initFixture(target);
  const pr = 'https://github.com/team/demo/pull/3';
  const issues = [{ line: 1, rule: 'test', message: 'Cover both sides' }];
  let calls = 0;
  const options = {
    dir,
    id,
    key: '112233440099',
    target,
    revision: git(target, 'rev-parse', 'HEAD'),
    item: { file: 'src/dispatch.js' },
    author: async ({ feedback }) => {
      if (calls) assert.deepEqual(feedback, issues);
      calls++;
      return [
        { args: [17], expected: 'tomorrow' },
        ...(calls > 1 ? [{ args: [12], expected: 'today' }] : []),
      ];
    },
    publish: async (row) =>
      row.attempt ? { pr, gate: 'OK', ready: true } : { pr, gate: 'pending', ready: false },
  };
  const held = await processFile(options);
  assert.equal(held.status, 'held');
  const { recordLateFailure } = createCrew(options);
  assert.throws(() => recordLateFailure({ ...held, tree: 'moved' }, issues), /saved draft/);
  const revised = await recordLateFailure(held, issues);
  assert.equal(revised.status, 'ready');
  assert.equal(revised.passes, 3);
  assert.equal(revised.attempt, 1);
  assert.equal(revised.verdict.newScore, 100);
  assert.equal(calls, 2);
});

test('Omega discovers an unresolved receipt and verifies its replacement with real Stryker without remeasuring the baseline', async () => {
  const id = 'repair-' + Date.now(),
    dir = resolve('runs', id),
    target = join(dir, 'fixture');
  mkdirSync(dir, { recursive: true });
  cpSync(resolve('example'), target, { recursive: true });
  initFixture(target);
  const key = 'f00100000034',
    revision = git(target, 'rev-parse', 'HEAD');
  const first = await processFile({
    id,
    key,
    revision,
    dir: join(dir, key),
    target,
    deep: true,
    item: { file: 'src/dispatch.js' },
    author: async () => [],
  });
  assert.equal(first.status, 'rejected');
  let calls = 0;
  const options = {
    dir,
    deadline: Infinity,
    settings: { revision, target, deep: true },
    report: { rows: [first] },
  };
  const services = {
    ask: async ({ feedback }) => {
      assert.match(feedback.join(' '), /previous proposal/);
      calls++;
      return [{ args: [17], expected: 'tomorrow' }];
    },
  };
  const summary = await followUp(options, services);
  assert.equal(summary.counts.verified, 1);
  const output = join(dir, 'follow-up', key, 'round-0');
  const receipt = JSON.parse(readFileSync(join(output, 'receipt.json')));
  assert.equal(receipt.verdict.gains.length, 1);
  assert.equal(receipt.passes, 3);
  const log = readFileSync(join(output, 'events.jsonl'), 'utf8');
  assert.match(log, /reuse_baseline/);
  assert.doesNotMatch(log, /"step":"baseline"/);
  assert.deepEqual(await followUp(options, services), summary);
  assert.equal(calls, 1);
  assert.equal(git(target, 'status', '--porcelain'), '');
});
