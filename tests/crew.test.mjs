import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { rank } from '../src/scout.mjs';
import { compile } from '../src/author.mjs';
import { design, readCases } from '../src/designer.mjs';
import { describe } from '../src/gremlin.mjs';
import { guard, judge } from '../src/judge.mjs';
import { memo } from '../src/crew.mjs';
import { journal } from '../src/journal.mjs';
import { initFixture, git } from '../src/process.mjs';
import { render } from '../src/report.mjs';
function temp(t) {
  const path = mkdtempSync(join(tmpdir(), 'gremlin-test-'));
  t.after(() => rmSync(path, { recursive: true, force: true, maxRetries: 4 }));
  return path;
}
test('Scout uses churn, open issues and actual zero coverage', () => {
  const [first, next] = rank(['b', 'a'], 'a\nb\na\n', { a: 0 }, [{ file: 'a' }]);
  assert.equal(first.file, 'a');
  assert.equal(first.risk, 68);
  assert.equal(next.coverage, null);
  assert.equal(next.risk, 32);
});
test('Stryker coordinates and stable identity include replacement past display limit', () => {
  const source = 'one\nxx <= 4\nthree';
  const mutant = {
    mutatorName: 'EqualityOperator',
    location: { start: { line: 2, column: 1 }, end: { line: 2, column: 8 } },
    status: 'Survived',
  };
  const report = {
    files: {
      'src\\x.js': {
        source,
        mutants: ['a', 'b'].map((s) => ({ ...mutant, replacement: 'a'.repeat(160) + s })),
      },
    },
  };
  const [m, n] = describe(report, 'src/x.js');
  assert.equal(m.original, 'xx <= 4');
  assert.notEqual(m.key, n.key);
  assert.throws(() => describe(report, 'src/y.js'));
});
test('Tirion receives survivors and feedback and its actual cases become assertions', async () => {
  let msg;
  const cases = await design(
    {
      source: 'function f(x){return x<0}',
      before: [{ status: 'Survived', replacement: 'x<=0' }],
      feedback: ['missing edge'],
    },
    (p) => {
      msg = p;
      return '[{"args":[0],"expected":false}]';
    },
  );
  assert.match(msg, /x<=0/);
  assert.match(msg, /missing edge/);
  assert.match(compile('src/sign.js', cases), /subject\(\.\.\.\[0\]\), false/);
});
test('Refuse executable model output, path traversal and invalid data', () => {
  for (const value of [
    'process.exit()',
    '{"unit":true}',
    '[{"args":[]}]',
    '[{"args":[],"expected":1e999}]',
    '[{"args":[],"expected":{"__proto__":{}}}]',
  ])
    assert.throws(() => readCases(value));
  assert.throws(() => compile('src/../other.js', [{ args: [], expected: true }]));
  assert.throws(() => compile('src/file.js', []));
});
const set = (...s) => s.map((status, key) => ({ key, status }));
const a = 'Survived',
  k = 'Killed',
  b = 'NoCoverage';
test('Judge requires strict mutation improvement, three passes and clean changes', () => {
  const before = set(a, k, b),
    after = set(k, k, b);
  assert.deepEqual(judge(before, after, 3, true).gains, [0]);
  for (const [output, passes, clean] of [
    [before, 3, true],
    [after, 2, true],
    [after, 3, false],
    [set(k, a, k), 3, true],
    [set(k, k), 3, true],
    [set(k, k, 'Timeout'), 3, true],
    [set(k, k, 'RuntimeError'), 3, true],
    [[after[0], after[0], after[1]], 3, true],
  ]) {
    const result = judge(before, output, passes, clean);
    assert.ok(result.reason);
    assert.deepEqual(result.gains, []);
  }
});
test('Diff guard refuses even one unrelated tracked or untracked edit', (t) => {
  const dir = temp(t);
  for (const p of ['src', 'test']) mkdirSync(join(dir, p));
  writeFileSync(join(dir, 'package.json'), '{}');
  writeFileSync(join(dir, 'src', 'f.js'), 'export default 1');
  initFixture(dir);
  const rev = git(dir, 'rev-parse', 'HEAD');
  const path = 'test/gremlin-abcdef123456.test.js';
  writeFileSync(join(dir, path), 'test');
  git(dir, 'add', path);
  assert.equal(guard(dir, rev, path, 'test'), true);
  writeFileSync(join(dir, 'notes'), 'oops');
  assert.equal(guard(dir, rev, path, 'test'), false);
  git(dir, 'add', 'notes');
  assert.equal(guard(dir, rev, path, 'test'), false);
  writeFileSync(join(dir, 'src', 'f.js'), 'different');
  assert.equal(guard(dir, rev, path, 'test'), false);
});
test('Durable steps cache false results, retry errors, and recover torn log tails', async (t) => {
  const dir = temp(t),
    events = journal(dir);
  const once = memo(dir, 'f@sha', events.log);
  await assert.rejects(
    once('e', () => {
      throw Error('interrupted');
    }),
  );
  assert.equal(await once('e', () => false), false);
  assert.equal(await once('e', () => true), false);
  writeFileSync(join(dir, 'events.jsonl'), '{"at":', { flag: 'a' });
  assert.equal(journal(dir).read().at(-1).kind, 'reuse');
});
test('Inline report safely embeds untrusted strings and script delimiters', (t) => {
  const dir = temp(t);
  const report = {
    id: 'x',
    revision: 'abcdef',
    project: '</script><script>bad()',
    rows: [],
    events: [],
    mode: 'example',
  };
  const html = readFileSync(render(dir, report), 'utf8');
  assert.ok(!html.includes('<script>bad()'));
  assert.ok(html.includes('Gremlin Crew'));
});
test('A flat positional response must match the function arity', async () => {
  const input = {
    file: 'src/range.js',
    source: 'export default function between(lo,hi){return lo<=hi}',
    before: [{ status: 'Survived', replacement: 'lo<hi', original: 'lo<=hi' }],
  };
  const cases = await design(input, async () => '[9,9,true]');
  assert.deepEqual(cases, [{ args: [9, 9], expected: true }]);
  await assert.rejects(design(input, async () => '[9,true]'));
  await assert.rejects(design(input, async () => 'import "unsafe"'));
});
test('Single-argument comparisons focus on the numeric cutoff and keep the model answer', async () => {
  let seen;
  const result = await design(
    {
      file: 'src/price.js',
      source: 'function price(n) { return n >= 5 ? 20 : 35; }',
      before: [{ status: 'Survived', original: 'n >= 5', replacement: 'n > 5' }],
    },
    async (prompt) => {
      seen = prompt;
      return '[5,20]';
    },
  );
  assert.match(seen, /n equal to 5/);
  assert.deepEqual(result, [{ args: [5], expected: 20 }]);
});
test('Numeric tolerance hint leaves the exact test values to the provider', async () => {
  const input = {
    file: 'src/compare.js',
    source: 'function compare(a,b,t){ return relativeError(a,b) <= t; }',
    before: [
      { status: 'Survived', original: 'relativeError(a,b) <= t', replacement: 'relativeError(a,b) < t' },
    ],
  };
  const result = await design(input, async (prompt) => {
    assert.match(prompt, /inclusive/);
    return '[[7,7,0,true]]';
  });
  assert.deepEqual(result, [{ args: [7, 7, 0], expected: true }]);
});
