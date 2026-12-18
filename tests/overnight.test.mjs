import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { design } from '../src/designer.mjs';
import { invalidProposal } from '../src/retry.mjs';
import { describe } from '../src/gremlin.mjs';
import { memo } from '../src/crew.mjs';
import { createProbe, explore, substitute } from '../src/probes.mjs';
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
  const content =
    '/** @returns {void} mutates input array */\nexport default function f(a) { a.reverse(); }';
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
