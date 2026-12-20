import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lockTarget } from '../src/lock.mjs';
import { checkRunningTarget } from '../src/night.mjs';
import { design } from '../src/designer.mjs';
import {
  acceptsArguments,
  onlyMessageChanges,
  requiresCallback,
  returnsCallback,
  proposalParams,
} from '../src/contract.mjs';
import { inconclusiveReason } from '../src/gremlin.mjs';
import { createProbe, explore } from '../src/probes.mjs';
import { judge } from '../src/judge.mjs';

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'gremlin-safety-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  return root;
}

test('Typed arrays reject disguised infinity, null and nonnumbers while preserving numeric boundary cases', () => {
  const source = [
    '/**',
    ' * @param {Array<number>} x',
    ' * @param {number} p',
    ' */',
    'function q(x, p) {}',
    'export default q;',
  ].join('\n');
  for (const args of [
    [[], 0],
    [[0, 1], 1],
    [[2], -0.1],
  ])
    assert.equal(acceptsArguments(source, args), true);
  for (const args of [[[1, null, 3], 0.5], [['Infinity', 0], 0.5], [[Infinity], 0.5], [[1], '0'], [[]]])
    assert.equal(acceptsArguments(source, args), false);
  assert.equal(acceptsArguments('export default function q(x) {}', ['unknown']), true);
  assert.equal(
    acceptsArguments('/** @param {number[]} x */ export default function q(x) {}', [[null]]),
    false,
  );
  assert.equal(
    acceptsArguments('/** @param {Array<number[]>} x */ export default function q(x) {}', [[[1], [2]]]),
    true,
  );
  assert.equal(acceptsArguments('/** @param {string} [x] */ export default function q(x) {}', []), true);
  assert.equal(acceptsArguments('/** @param {boolean} x */ export default function q(x) {}', [1]), false);
  assert.equal(
    acceptsArguments('/** @param {string|number} x */ export default function q(x) {}', ['ok']),
    true,
  );
  assert.equal(acceptsArguments('/** @param {object} x */ export default function q(x) {}', [{}]), true);
  assert.equal(acceptsArguments(null, []), false);
});

test('Judge rejects message-only gains, accepts real comparisons and blocks lost kills and incomplete results', () => {
  const before = [
    { key: 'text', status: 'Survived', mutator: 'StringLiteral' },
    { key: 'guard', status: 'Survived', mutator: 'EqualityOperator' },
    { key: 'old', status: 'Killed' },
  ];
  const killed = before.map((m) => ({ ...m, status: 'Killed' }));
  assert.equal(onlyMessageChanges(before, ['text']), true);
  assert.equal(onlyMessageChanges(before, []), false);
  assert.match(judge(before, [killed[0], ...before.slice(1)], 3, true).reason, /string literals/);
  assert.equal(judge(before, killed, 3, true).reason, null);
  assert.match(
    judge(before, [...killed.slice(0, 2), { ...before[2], status: 'Survived' }], 3, true).reason,
    /Lost/,
  );
  const timeout = { ...before[0], status: 'Timeout', line: 40 };
  assert.match(judge(before, [timeout, ...killed.slice(1)], 3, true).reason, /Inconclusive/);
  assert.match(
    inconclusiveReason([timeout, { line: 45, status: 'CompileError' }, ...before]),
    /1 Timeout .*40.*1 CompileError .*45/,
  );
  assert.equal(inconclusiveReason(before), null);
});

test('A second process cannot acquire the same checkout. A crashed owner leaves a recoverable lock', (t) => {
  const root = scratch(t),
    other = join(root, 'other');
  mkdirSync(other);
  const take = () => lockTarget(root, root);
  const attempt = () =>
    spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import {lockTarget} from './src/lock.mjs';lockTarget(process.argv[1],process.argv[1]);",
        root,
      ],
      { encoding: 'utf8', windowsHide: true },
    );
  const release = take();
  assert.throws(take, /already locked/);
  const competing = attempt();
  assert.equal(competing.status, 1);
  assert.match(competing.stderr, /already locked/);
  lockTarget(root, other)();
  release();
  assert.equal(attempt().status, 0);
  take()();
  assert.deepEqual(readdirSync(root), ['other']);
  assert.equal(attempt().status, 0);
  const file = join(
    root,
    readdirSync(root).find((name) => name.endsWith('.lock')),
  );
  writeFileSync(file, '{}');
  assert.throws(take, /Malformed/);
  writeFileSync(file, '{');
  assert.throws(take, /malformed/);
});

test('Pilot or manual launch sees an older running night shift and preserves the owner', (t) => {
  const root = scratch(t),
    dir = join(root, 'night');
  mkdirSync(dir);
  writeFileSync(
    join(dir, 'plan.json'),
    JSON.stringify({ settings: { target: root }, started: 1, queue: [] }),
  );
  writeFileSync(join(dir, 'running.pid'), String(process.pid));
  assert.throws(() => checkRunningTarget(root, root), /already locked/);
  assert.doesNotThrow(() => checkRunningTarget(root, dir));
});

test('Unsupported exports end probes before any model request', async (t) => {
  for (const body of ['class Thing {}', 'async function task(){}', 'function* stream(){}', '{}']) {
    const work = scratch(t);
    mkdirSync(join(work, 'src'));
    const file = 'src/subject.js',
      source = 'export default ' + body;
    writeFileSync(join(work, file), source);
    writeFileSync(join(work, 'package.json'), '{"type":"module"}');
    const probe = createProbe({ dir: work, work, file, source });
    assert.equal(probe, null);
    const result = await explore({ probe, author: () => assert.fail('called model for unsupported export') });
    assert.match(result.error, /not a callable/);
  }
});

test('JSON cannot stand in for a callback. Optional entropy sources are left to their default', async () => {
  const source =
    '/** @param {number[]} x @param {Function} [random=Math.random] */ export default function pick(x, random = Math.random) {}';
  const required =
    '/** @param {number[]} x @param {function} cb */ function fit(x, cb) {} export default fit;';
  assert.equal(requiresCallback(required), true);
  assert.equal(requiresCallback(source), false);
  assert.equal(requiresCallback('export default function x() {}'), false);
  assert.equal(acceptsArguments(required, [[1, 2], null]), false);
  assert.equal(acceptsArguments(required, [[1, 2]]), false);
  assert.equal(acceptsArguments(source, [[1, 2]]), true);
  assert.equal(acceptsArguments(source, [[1, 2], null]), false);
  assert.equal(acceptsArguments(source, [[1, 2], 'Math.random']), false);
  assert.equal(acceptsArguments(source, [[1, 2], null, 3]), false);
  assert.deepEqual(proposalParams(source), ['x']);
  assert.deepEqual(proposalParams(source.replace('[random=Math.random]', 'random')), ['x']);
  const proposed = await design(
    { source, file: 'src/pick.js', before: [], characterize: true },
    async () => '[[1,2]]',
  );
  assert.deepEqual(proposed[0].args, [[1, 2]]);
});

test('Parameter parsing handles anonymous exports and malformed long declarations', () => {
  const prefix = '/** @param {number} x */ export default function';
  const space = ' '.repeat(100_000);
  assert.equal(acceptsArguments(prefix + space + '(x) {}', ['string']), false);
  assert.equal(acceptsArguments(prefix + space + '!', [2]), true);
  assert.equal(acceptsArguments(prefix + 'broken (', []), true);
  assert.equal(acceptsArguments(prefix + ' (', []), true);
  assert.deepEqual(proposalParams('function helper(x) {} ' + prefix + ' real (x) {}'), ['x']);
});

test('Numeric constants and comments can separate annotations from the export without leaking another function contract', () => {
  const doc = '/** @param {number} n @returns {number} */';
  const fn = 'function gamma(n) {} export default gamma;';
  const source = [doc, '// Expansion cutoff', 'const NEMES_MIN = 20;', '', fn].join('\n');
  assert.equal(acceptsArguments(source, [-0.5]), true);
  assert.equal(acceptsArguments(source, ['-0.5']), false);
  assert.equal(returnsCallback(source), false);
  for (const other of [
    'function helper(n) {}',
    'const X = getValue();',
    'const X = {};',
    'let X = 2;',
    'const n = 20;',
  ]) {
    assert.equal(acceptsArguments([doc, other, fn].join('\n'), ['unknown']), true);
  }
  assert.equal(returnsCallback('/** @returns {Function} */ export default function density(x){}'), true);
  assert.equal(returnsCallback('/** @return {function} */ export default function line(x){}'), true);
  assert.equal(returnsCallback('export default function x() {}'), false);
  assert.equal(returnsCallback(null), false);
  assert.equal(returnsCallback('/** missing end export default function line(){}'), false);
});
