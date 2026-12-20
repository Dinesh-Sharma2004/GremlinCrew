import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initFixture, git } from '../src/process.mjs';
import { repairFile, validFile } from '../src/reliability-edit.mjs';
import { formatChange, passedCount, verifyRepair } from '../src/reliability-check.mjs';
import { runReliability } from '../src/reliability-workflow.mjs';
import { reliabilitySnapshot } from '../src/remote.mjs';
import { repairCurrent } from '../scripts/repair.mjs';
import { supervise } from '../scripts/watch.mjs';

const decimal = '1.00000000000000000001234';
const literal = 'export default ' + decimal + ';\n';
const issue = (rule, startLine, startOffset, endOffset, endLine = startLine) => ({
  rule,
  textRange: { startLine, endLine, startOffset, endOffset },
});
const numeric = issue('javascript:S6534', 1, 15, 15 + decimal.length);
const file = 'src/constant.js';

test('A coefficient is shortened only when its exact numeric token and IEEE value are preserved', () => {
  assert.equal(repairFile(file, literal, [numeric]), 'export default 1;\n');
  for (const fileName of [
    '../src/x.js',
    'src//x.js',
    'test/../../x.ts',
    'src\\x.js',
    'code/x.js',
    'test/x.json',
  ])
    assert.equal(validFile(fileName), false);
  assert.throws(() => repairFile('other', literal, [numeric]), /Invalid/);
  for (const finding of [
    null,
    {},
    issue(numeric.rule, 0, 0, 4),
    issue(numeric.rule, 1, 0, 999),
    issue(numeric.rule, 1, 15, 17),
    { ...numeric, rule: 'unknown' },
  ]) {
    assert.throws(() => repairFile(file, literal, [finding]));
  }
  assert.throws(() => repairFile(file, literal, [numeric, numeric]), /Overlapping/);
  assert.throws(
    () =>
      repairFile(file, "export default '" + decimal + "';", [
        issue(numeric.rule, 1, 16, 16 + decimal.length),
      ]),
    /numeric/,
  );
  assert.throws(() => repairFile(file, 'const a=1;', [issue(numeric.rule, 1, 8, 9)]), /Unsafe/);
  assert.throws(() => repairFile(file, 'const a=1e999;', [issue(numeric.rule, 1, 8, 13)]), /Unsafe/);
});

test('Only nullish range defaults and documented undefined-only counts are repaired', () => {
  const range = 'if (end === undefined || end === null) {\n    end = values.length - 1;\n}\n';
  const guard = issue('javascript:S3403', 1, 8, 11);
  assert.equal(repairFile(file, range, [guard]), 'end ??= values.length - 1;\n');
  for (const stale of [
    range.replace('end === null', 'other === null'),
    range.replace('values.length', 'sideEffect()'),
    range.replace('===', '!=='),
  ])
    assert.throws(() => repairFile(file, stale, [guard]));
  const count =
    '/** @param {number} reps iteration count */\nif (reps === undefined) {\n    reps = 100;\n}\n';
  const opt = issue(guard.rule, 2, 9, 12);
  const result = repairFile(file, count, [opt]);
  assert.match(result, /\[reps=100\]/);
  assert.match(result, /typeof reps === "undefined"/);
  assert.throws(() => repairFile(file, count.replace('@param', '@other'), [opt]), /documentation/);
  assert.throws(() => repairFile(file, count.replace('100', 'bad()'), [opt]), /Stale/);
});

test('Assertions move into named test cases without changing any inputs', () => {
  const src =
    'import { describe, it } from "node:test";\ndescribe("agg", function () {\n    assert.throws(function () {\n        ss.agg([]);\n    });\n});\n';
  const move = issue('javascript:S8784', 3, 4, 7, 5);
  const edit = (s) => repairFile('test/a.test.js', s, [move]);
  assert.match(edit(src), /it\("rejects an empty sample"/);
  assert.match(edit(src.replace('[]', '[1]')), /rejects a single observation/);
  assert.throws(() => edit(src.replace('describe("agg"', 'it("agg"')), /Unsupported/);
  assert.throws(() => edit(src.replace('[]', 'execute()')), /Unsupported/);
});
test('Unused results get real runtime and compile-time expectations with no helper collision', () => {
  const a = 'ss.avg([2, 3]).toFixed(2)',
    b = 'ss.epsilon;';
  const src = a + '; // keep\n' + b + '\n';
  const checks = [issue('typescript:S2201', 1, 0, a.length), issue('typescript:S905', 2, 0, b.length)];
  const edit = (s) => repairFile('test/test.ts', s, checks);
  const next = edit(src);
  assert.ok(next.includes('checkFixed(' + a + '); // keep'));
  assert.ok(next.includes('checkNumber(ss.epsilon);'));
  assert.throws(() => edit(src + 'const checkFixed=1;'), /collision/);
  assert.throws(() => edit(src.replace('epsilon', 'value()')), /Unsupported/);
});

test('Findings require a stable matching revision, project and unique issue ids', async () => {
  const query = (rows, changed = false) => {
    let reads = 0;
    return reliabilitySnapshot('p', 'main', async (route) =>
      route === 'issues/search'
        ? { issues: rows }
        : { analyses: [{ key: changed && reads++ ? 'other' : 'k', revision: 'main' }] },
    );
  };
  const finding = { ...numeric, key: 'abc', component: 'p:' + file };
  assert.equal((await query([finding])).issues[0].file, file);
  await assert.rejects(query([finding], true), /changed/);
  await assert.rejects(query([finding, finding]), /Duplicate/);
  await assert.rejects(query([{ ...finding, component: 'different:' + file }]), /Mismatched/);
});

function fixture(t) {
  const runs = mkdtempSync(join(tmpdir(), 'reliability-'));
  t.after(() => rmSync(runs, { recursive: true, force: true, maxRetries: 3 }));
  const target = join(runs, 'fixture');
  mkdirSync(join(target, 'src'), { recursive: true });
  mkdirSync(join(target, 'test'));
  const write = (path, content) => writeFileSync(join(target, path), content);
  write('package.json', '{"type":"module"}');
  write(file, literal);
  write('index.js', 'export { default } from "./src/constant.js";\n');
  write(
    'test/value.test.js',
    'import assert from "node:assert/strict";\nimport { test } from "node:test";\nimport value from "../index.js";\n\ntest("one", () => assert.equal(value, 1));\n',
  );
  initFixture(target);
  git(target, 'add', 'index.js');
  git(target, '-c', 'user.name=Test', '-c', 'user.email=test@localhost', 'commit', '-m', 'Include entry');
  const revision = git(target, 'rev-parse', 'HEAD');
  const snapshot = {
    revision,
    project: 'p',
    analysis: 'scan',
    issues: [
      { ...numeric, file },
      { file, rule: 'unknown' },
    ],
  };
  return {
    target,
    revision,
    runs,
    project: 'p',
    snapshot,
    ask: async () => '["approve"]',
    verify: async () => 1,
    format: (_work, _file, s) => s,
  };
}

test('The real Omega repair workflow holds unknown rules, repairs source and reuses a completed patch', async (t) => {
  const args = fixture(t);
  let calls = 0;
  args.ask = async () => (++calls === 1 ? 'invalid' : '["approve"]');
  const result = await runReliability(args);
  assert.equal(result.proposed, 1);
  assert.equal(result.held.length, 1);
  assert.deepEqual(result.passes, [1, 1, 1]);
  const patch = join(args.runs, result.id, 'repair.patch');
  assert.ok(readFileSync(patch, 'utf8').includes('+export default 1;'));
  assert.equal(git(args.target, 'status', '--porcelain'), '');
  assert.deepEqual(await runReliability(args), result);
  assert.equal(calls, 2);
  writeFileSync(patch, 'changed');
  await assert.rejects(runReliability(args), /patch changed/);
  await assert.rejects(runReliability({ ...args, revision: 'wrong' }), /mismatch/);
});

test('An interruption resumes after the last saved step, and a hold never creates a source change', async (t) => {
  const args = fixture(t);
  const steps = [];
  args.verify = async (_work, _dir, stage) => {
    steps.push(stage);
    if (steps.length === 3) throw Error('interrupted');
    return 1;
  };
  await assert.rejects(runReliability(args));
  const result = await runReliability(args);
  assert.equal(result.proposed, 1);
  assert.deepEqual(steps, ['baseline', 'after-1', 'after-2', 'after-2', 'after-3']);
  args.snapshot.analysis = 'different';
  const held = await runReliability({ ...args, ask: async () => '["hold"]' });
  assert.equal(held.proposed, 0);
  assert.deepEqual(held.passes, []);
});
test('The judge rejects reduced counts and unrelated changes', async (t) => {
  const args = fixture(t);
  await assert.rejects(runReliability({ ...args, verify: async (_w, _d, s) => (s === 'baseline' ? 3 : 2) }));
  args.snapshot.analysis = 'modified';
  await assert.rejects(
    runReliability({
      ...args,
      verify: async (w, _d, s) => {
        if (s !== 'baseline') writeFileSync(join(w, 'extra.txt'), 'unrelated');
        return 1;
      },
    }),
  );
});
test('The real verifier runs the suite with instrumented coverage and refuses a partial test report', (t) => {
  const { target, runs } = fixture(t);
  assert.throws(() => passedCount('# pass 1'), /Incomplete/);
  assert.equal(verifyRepair(target, runs, 'after-3'), 1);
  assert.ok(existsSync(join(runs, 'coverage', 'lcov.info')));
  assert.ok(existsSync(join(runs, 'coverage', 'v8')));
  assert.equal(formatChange(target, file, 'export default 1;'), 'export default 1;\n');
});
test('The supervisor automatically checks a configured target and skips busy or stale work', async () => {
  const ops = [];
  const project = 'p';
  const spawn = (_exe, argv) => {
    ops.push(argv.at(-1));
    return { status: 0 };
  };
  assert.equal(supervise({ project, spawn, run: () => 'idle' }), 'idle');
  assert.deepEqual(ops, ['scripts/repair.mjs']);
  assert.equal(await repairCurrent({ project: '' }), 'unconfigured');
  assert.equal(await repairCurrent({ project, prepare: () => ({ skip: true }) }), 'busy');
  const prepare = () => ({ target: 'trusted', revisionAtStart: 'r' });
  assert.equal(await repairCurrent({ project, prepare, scan: async () => ({ issues: [] }) }), 'clear');
  assert.equal(
    await repairCurrent({
      project,
      prepare,
      scan: async () => ({ issues: [numeric] }),
      run: async () => ({ id: 'ok' }),
    }),
    'ok',
  );
});

test('A repair gate only reports an unchanged draft with every local blob present and no extra files', async () => {
  const { repairGate } = await import('../src/repair-gate.mjs');
  const repo = 'team/project',
    project = 'team_project',
    revision = 'base',
    sha = 'a'.repeat(40);
  const url = 'https://github.com/team/project/pull/5';
  const pr = {
    number: 5,
    state: 'open',
    html_url: url,
    draft: true,
    changed_files: 1,
    base: { ref: 'main', sha: revision, repo: { full_name: repo } },
    head: { ref: 'feature', sha, repo: { full_name: repo } },
  };
  const record = {
    key: '5',
    branch: 'feature',
    base: 'main',
    url,
    commit: { sha },
    status: { qualityGateStatus: 'OK' },
    analysisDate: '2026-12-20',
  };
  const api = async (path) =>
    path.startsWith('qualitygates/')
      ? { projectStatus: { status: 'OK' } }
      : { pullRequests: [{ key: 'invalid' }, record] };
  const result = { project, revision, files: [file] };
  const pending = { gate: 'pending' };
  const read = (blob = 'abc', last = pr, first = pr) => {
    let calls = 0;
    const github = async (path) => {
      if (path.endsWith('files?per_page=100')) return [{ filename: file, status: 'modified', sha: blob }];
      assert.equal(path, 'team/project/pulls/5');
      return calls++ ? last : first;
    };
    return repairGate(result, 'unused', { repo, api, github, hash: () => 'abc' });
  };
  assert.deepEqual(await read(), { gate: 'OK', draft: true, pr: url, head: sha });
  assert.deepEqual(await read('different'), pending);
  assert.deepEqual(await read('abc', { ...pr, state: 'closed' }), pending);
  assert.deepEqual(await read('abc', pr, { ...pr, changed_files: 2 }), pending);
  assert.deepEqual(await repairGate({ ...result, files: ['../unsafe'] }, 'unused'), pending);
  assert.deepEqual(await repairGate(result, 'unused', { repo: 'wrong' }), pending);
  record.status.qualityGateStatus = 'ERROR';
  assert.deepEqual(await read(), pending);
});
