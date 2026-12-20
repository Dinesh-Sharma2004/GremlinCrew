import { check } from '../src/check-case.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { design } from '../src/designer.mjs';
import { invalidProposal } from '../src/retry.mjs';
import { describe } from '../src/gremlin.mjs';
import { memo } from '../src/crew.mjs';
import { createProbe, explore, substitute, observeOriginal } from '../src/probes.mjs';
import { compile } from '../src/author.mjs';

const file = 'src/compare.js';
const source = 'export default function sign(n) {\r\n  return n <= 0;\r\n}';
const change = {
  original: 'n <= 0',
  replacement: 'n < 0',
  status: 'Survived',
  line: 2,
  key: JSON.stringify([2, 10, 2, 16, 'EqualityOperator', 'n < 0']),
};
const entry = { args: [0], expected: true };
const subject = { file, source, before: [change], focused: true };
function fixture(t, content = source) {
  const dir = mkdtempSync(join(tmpdir(), 'night-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  const work = join(dir, 'work');
  mkdirSync(join(work, 'src'), { recursive: true });
  writeFileSync(join(work, file), content);
  writeFileSync(join(work, 'package.json'), '{"type":"module"}');
  return { dir, work, file, source: content };
}

test('Stryker zero mutants require a matching target, instrumentation and successful dry run', () => {
  const saved = { config: { mutate: [file] }, files: {} };
  const log = [
    'INFO ProjectReader\x1b[39m Found 1 of 334 file(s) to be mutated.',
    'INFO Instrumenter\x1b[39m Instrumented 1 source file(s) with 0 mutant(s)',
    'INFO DryRunExecutor\x1b[39m Initial test run succeeded. Ran 1 tests',
  ].join('\n');
  assert.deepEqual(describe(saved, file, log), []);
  for (const text of [
    '',
    log.replace('0 mutant', '10 mutant'),
    log.replace('succeeded', 'failed'),
    log.replace('Found 1', 'Found 0'),
  ]) {
    assert.throws(() => describe(saved, file, text), /No Stryker result/);
  }
  assert.throws(() => describe(saved, 'src/wrong.js', log));
  assert.throws(() => describe({ ...saved, files: { other: {} } }, file, log));
  assert.throws(() => describe({ files: {} }, file, log));
});

test('Tirion gets one focused retry on a token limit, with no fallback on infrastructure failures', async () => {
  const budget = Error('Tirion exceeded its response budget');
  const messages = [],
    events = [];
  const cases = await design({ ...subject, log: (name) => events.push(name) }, async (prompt) => {
    messages.push(prompt);
    if (messages.length === 1) throw budget;
    return '[0,true]';
  });
  assert.deepEqual(cases, [entry]);
  assert.deepEqual(events, ['budget_retry']);
  assert.equal(messages.length, 2);
  assert.ok(messages[1].length < messages[0].length);
  assert.match(messages[1], /n < 0/);
  let calls = 0;
  await assert.rejects(
    design(subject, async () => {
      calls++;
      throw budget;
    }),
    invalidProposal,
  );
  assert.equal(calls, 2);
  await assert.rejects(
    design(subject, async () => {
      calls++;
      throw Error('Provider offline');
    }),
    /Provider offline/,
  );
  assert.equal(calls, 3);
  assert.equal(invalidProposal(Error('Provider offline')), false);
  assert.equal(invalidProposal(Error('Tirion response exceeds case limit')), true);
});

test('Isolated probes catch exact counterexamples, reject bad expectations and preserve checkout', (t) => {
  const f = fixture(t);
  const probe = createProbe(f);
  assert.equal(probe(change, entry), 'distinguished');
  assert.equal(probe(change, { args: [5], expected: false }), 'same result on both versions');
  assert.equal(probe(change, { args: [0], expected: false }), 'expected result differs on original');
  assert.equal(readFileSync(join(f.work, file), 'utf8'), source);
  assert.equal(readFileSync(join(f.dir, 'probe', file), 'utf8'), source.replace('<=', '<'));
  assert.throws(() => substitute('short', change), /location/);
  assert.throws(() => substitute(source, { ...change, original: 'other' }), /does not match/);
  assert.equal(createProbe(fixture(t, 'export default {}')), null);
});

test('Feedback is scoped to individual survivors and completed work is replayed from disk', async (t) => {
  const { dir } = fixture(t);
  const requests = [];
  const options = {
    ...subject,
    deadline: Infinity,
    log: () => {},
    once: memo(dir, 'x', () => {}),
    before: [change, { ...change, status: 'Killed' }, { ...change, status: 'NoCoverage' }],
    author: async (request) => {
      requests.push(request);
      return [request.feedback.length ? entry : { args: [2], expected: false }];
    },
    probe: (_, c) => (c.args[0] === 0 ? 'distinguished' : 'same result on both versions'),
  };
  const result = await explore(options);
  assert.equal(requests.length, 4);
  assert.ok(requests.every((r) => r.before.length === 1));
  assert.equal(requests[1].feedback[0], 'same result on both versions');
  assert.equal(result.probes.length, 2);
  assert.deepEqual(result.cases, [entry]);
  assert.deepEqual(await explore(options), result);
  assert.equal(requests.length, 4);
  assert.equal((await explore({ ...options, deadline: 0 })).probes.length, 0);
  assert.match((await explore({ ...options, probe: null })).error, /callable/);
});

test('Repeated budget exhaustion stays a rejection and provider failures still throw', async () => {
  const options = {
    ...subject,
    deadline: Infinity,
    once: async (_, task) => task(),
    log: () => {},
    probe: () => assert.fail(),
    author: async () => {
      throw Error('Tirion exceeded its response budget');
    },
  };
  const failed = await explore(options);
  assert.equal(failed.probes[0].trials.length, 1);
  assert.ok(failed.error);
  assert.deepEqual(failed.cases, []);
  await assert.rejects(
    explore({
      ...options,
      author: async () => {
        throw Error('unavailable');
      },
    }),
    /unavailable/,
  );
});

test('Array mutation checks use a fixed assertion on the first argument', async (t) => {
  const content = '/** @returns {void} mutates input array */\nexport default function f(a) { a.reverse(); }';
  const pos = content.split('\n')[1].indexOf('a.reverse()') + 1;
  const mutation = {
    ...change,
    original: 'a.reverse()',
    key: JSON.stringify([2, pos, 2, pos + 11, 'CallExpression', 'a']),
  };
  const probe = createProbe(fixture(t, content));
  const { cases } = await explore({
    file,
    source: content,
    before: [mutation],
    deadline: Infinity,
    once: (_, fn) => fn(),
    log: () => {},
    author: async () => [{ args: [[1, 2]], expected: [2, 1] }],
    probe,
  });
  assert.equal(cases[0].observeFirst, true);
  assert.match(compile(file, cases), /assert.deepStrictEqual\(args\[0\], \[2,1\]\)/);
});

function replacement(content, from, to) {
  const col = content.indexOf(from) + 1;
  assert.ok(col > 0);
  return {
    ...change,
    original: from,
    replacement: to,
    line: 1,
    key: JSON.stringify([1, col, 1, col + from.length, 'BlockStatement', to]),
  };
}

test('Throw probes use the original exception even when the model supplies a false name and message', (t) => {
  const statement = "throw new RangeError('below minimum')";
  const content = 'export default function min(n){if(n<0) ' + statement + '; return n}';
  const f = fixture(t, content),
    probe = createProbe(f);
  const entry = { args: [-1], throws: { name: 'Fake', message: 'model-text' } };
  const removed = replacement(content, 'n<0', 'n<-1');
  assert.equal(probe(removed, entry), 'distinguished');
  assert.deepEqual(entry.throws, { name: 'RangeError', message: 'below minimum' });
  assert.equal(probe(replacement(content, 'n<0', 'n<=0'), entry), 'same result on both versions');
  for (const next of ["throw new TypeError('below minimum')", "throw new RangeError('other')"]) {
    assert.equal(probe(replacement(content, statement, next), entry), 'distinguished');
  }
  const code = compile(file, [entry]);
  assert.ok(code.includes('assert.throws(() => subject(...[-1])'));
  assert.ok(code.includes('"name":"RangeError","message":"below minimum"'));
  assert.ok(!code.includes('model-text'));
  const falsePositive = { args: [1], throws: entry.throws };
  assert.match(probe(removed, falsePositive), /did not throw/);
  assert.match(probe(removed, { args: [-1], expected: true }), /original threw/);
  const direct = observeOriginal(f, [{ args: [-10], throws: { name: 'Error', message: 'wrong' } }]);
  assert.deepEqual(direct[0].throws, entry.throws);
  assert.throws(() => observeOriginal(f, [falsePositive]), /did not throw/);
});

test('Exception probes reject non-errors, accessors, ambiguous cases and malformed data', () => {
  const exception = { name: 'Error', message: 'real' };
  const input = { args: [], throws: exception };
  const subject = () => {
    throw Error('real');
  };
  assert.deepEqual(check(subject, input, true), { status: 0, throws: exception });
  assert.equal(check(subject, input, false).status, 0);
  assert.equal(check(() => 1, input, false).status, 11);
  assert.equal(check(subject, { args: [], expected: null }, false).status, 12);
  for (const err of [
    'malformed',
    Object.create(null),
    {
      get name() {
        assert.fail('getter called');
      },
      message: 'bad',
    },
  ]) {
    assert.equal(
      check(
        () => {
          throw err;
        },
        input,
        true,
      ).status,
      13,
    );
  }
  for (const entry of [
    { ...input, expected: 2 },
    { ...input, throws: { name: 'x', message: 33 } },
    { args: [NaN], expected: 0 },
    { args: [], expected: 2n },
    {
      args: [],
      expected: {
        get secret() {
          return 7;
        },
      },
    },
  ])
    assert.throws(() => compile(file, [entry]));
  const cyclic = [];
  cyclic.push(cyclic);
  assert.throws(() => compile(file, [{ args: cyclic, expected: 0 }]));
});

test('Characterization uses actual values, observable array mutations and exceptions, ignoring supplied answers', (t) => {
  const f = fixture(t);
  const probe = createProbe({ ...f, characterize: true });
  const caseFromModel = { args: [0], expected: 'untrusted' };
  assert.equal(probe(change, caseFromModel), 'distinguished');
  assert.deepEqual(caseFromModel, { args: [0], expected: true });
  const [original] = observeOriginal(f, [{ args: [5] }], { characterize: true });
  assert.deepEqual(original, { args: [5], expected: false });
  const fn = fixture(t, "export default function data(n){if(n<0)throw new RangeError('below');return {n};}");
  const observed = observeOriginal(fn, [{ args: [-1] }, { args: [1] }], { characterize: true });
  assert.deepEqual(observed, [
    { args: [-1], throws: { name: 'RangeError', message: 'below' } },
    { args: [1], expected: { n: 1 } },
  ]);
  const array = fixture(
    t,
    '/** @returns {void} mutates input array */\nexport default function update(a){a.reverse()}',
  );
  const [mutated] = observeOriginal(array, [{ args: [[1, 2]] }], { characterize: true });
  assert.deepEqual(mutated, { args: [[1, 2]], observeFirst: true, expected: [2, 1] });
  assert.equal(check(() => Promise.resolve(1), { args: [] }, true).status, 13);
  assert.deepEqual(
    check(() => [null, 0], { args: [] }, true),
    { status: 0, expected: [null, 0] },
  );
});
test('Deep characterization sends the inputs-only request through the survivor loop', async (t) => {
  const result = await explore({
    ...subject,
    characterize: true,
    deadline: 100,
    now: () => 1,
    once: (_, task) => task(),
    log: () => {},
    probe: createProbe({ ...fixture(t), characterize: true }),
    author: async (request) => {
      assert.equal(request.characterize, true);
      return [{ args: [0] }];
    },
  });
  assert.deepEqual(result.cases, [entry]);
});
test('Unsupported original observations are never converted to passing assertions', (t) => {
  for (const value of ['NaN', 'undefined', 'new Date()', 'Promise.resolve(true)']) {
    const f = fixture(t, 'export default function f(){return ' + value + '}');
    assert.throws(() => observeOriginal(f, [{ args: [] }], { characterize: true }), /inconclusive/);
  }
});

test('Approximate scalar probes and standalone assertions tolerate gamma rounding only within bounds', async (t) => {
  const expected = -3.544907701811032;
  const input = { args: [-0.5], expected };
  const a = -3.544907701810479;
  const f = fixture(t, 'export default () => ' + a + ';');
  const first = f.source.indexOf(String(a)) + 1;
  const mutation = (value) => ({
    original: String(a),
    key: JSON.stringify([1, first, 1, first + String(a).length, 'math', String(value)]),
  });
  const probe = createProbe(f);
  assert.equal(probe(mutation(-a), input), 'distinguished');
  assert.equal(probe(mutation(a + 1e-14), input), 'same result on both versions');
  const { invoke } = await import('../src/process.mjs');
  mkdirSync(join(f.work, 'test'));
  writeFileSync(join(f.work, 'test', 'generated.test.js'), compile(file, [input]));
  for (const [result, pass] of [
    [a, true],
    [-a, false],
    ['NaN', false],
    [JSON.stringify(String(a)), false],
  ]) {
    writeFileSync(join(f.work, file), 'export default () => ' + result + ';');
    const run = invoke(f.work, process.execPath, ['--test', 'test/generated.test.js'], {
      allowFailure: true,
    });
    assert.equal(run.status, pass ? 0 : 1, run.text);
    assert.match(run.text, /regression 1/);
  }
  for (const [actual, wanted] of [
    [1 + 1e-14, 1],
    [1e-20, 0],
    [0, 1e-20],
    [2e-21, 1e-21],
    [NaN, expected],
    [Infinity, expected],
    [String(a), expected],
    [[a], [expected]],
  ]) {
    assert.equal(check(() => actual, { args: [], expected: wanted }, false).status, 11);
  }
});
