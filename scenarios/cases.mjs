import { isDeepStrictEqual } from 'node:util';
import { legacy, reconcile } from './job-stream.mjs';

const accepting = (args, expected) => [{ args, expected }];
const proposal = (name, reason, input, expected = 'rejected') => ({
  file: 'src/designer.mjs',
  group: 'Test data',
  name,
  reason,
  input,
  expected,
});
const gate = (name, reason, checks, status = 'OK', expected = 'pending') => ({
  file: 'src/remote.mjs',
  group: 'PR gate',
  name,
  reason,
  input: { checks, status },
  expected,
});
const event = (job, attempt, seq, state) => ({ job, attempt, seq, state });
const build = (a, n, s) => event('build', a, n, s);
const feed = (name, reason, input, expected) => ({
  file: 'scenarios/job-stream.mjs',
  group: 'CI replay',
  name,
  reason,
  input,
  expected,
});
const ok = build(1, 3, 'passed'),
  busy = build(1, 2, 'running'),
  late = build(1, 3, 'failed');
const retry = build(2, 1, 'queued'),
  lint = event('lint', 1, 1, 'passed');

export const cases = [
  proposal(
    'Overflow becomes null',
    'A literal outside the numeric range cannot safely cross the JSON boundary.',
    '[1e999,true]',
  ),
  proposal(
    'Nested overflow',
    'A single invalid element changes an entire array-based test.',
    '[[0,1e999,2],false]',
  ),
  proposal(
    'Overflow in the expected result',
    'Turning an infinite result into null can produce a misleading assertion.',
    '[5,1e999]',
  ),
  proposal(
    'Signed zero',
    'The test compiler would lose the sign of zero. Reject the case until sign-preserving transport exists.',
    '[-0,1]',
  ),
  proposal(
    'Integer loses precision',
    'A large numeric job identifier rounds to a different identifier. Require a string or an exact integer.',
    '[{"args":[9007199254740993],"expected":1}]',
  ),
  proposal(
    'Largest safe integer',
    'Rejecting every large identifier would discard an exactly representable boundary.',
    '[9007199254740991,true]',
    accepting([9007199254740991], true),
  ),
  proposal(
    'Zero and false',
    'Both values are legitimate data despite being falsy.',
    '[0,false]',
    accepting([0], false),
  ),
  proposal(
    'Nested structured null',
    'An intentional null is different from numeric overflow.',
    '[{"args":[[0,null]],"expected":null}]',
    accepting([[0, null]], null),
  ),
  proposal(
    'Structured overflow',
    'Both structured and positional formats must follow the same rule.',
    '[{"args":[1e999],"expected":true}]',
  ),
  proposal(
    'Probability endpoints',
    'An array result is legitimate for probability zero.',
    '[0,[1,0]]',
    accepting([0], [1, 0]),
  ),
  gate(
    'Passing check followed by a rerun',
    'The first check is green while the same head is being checked again. Wait for agreement.',
    ['success', 'running'],
  ),
  gate(
    'Rerun listed first',
    'The API can reorder checks. The decision must be independent of response order.',
    ['running', 'success'],
  ),
  gate('Conflicting conclusions', 'One success and one failure cannot establish a safe promotion.', [
    'success',
    'failure',
  ]),
  gate('Conflicting results reversed', 'Reversing a conflicting list still leaves the decision unresolved.', [
    'failure',
    'success',
  ]),
  gate('Cancelled after a green check', 'A cancelled rerun does not prove a fresh pass.', [
    'success',
    'cancelled',
  ]),
  gate(
    'All checks agree',
    'Two independent completed successes on the same head agree with the project gate.',
    ['success', 'success'],
    'OK',
    'OK',
  ),
  gate(
    'Prior commit failed',
    'A failure from an old commit cannot veto a matching current success.',
    ['old', 'success'],
    'OK',
    'OK',
  ),
  gate(
    'Failure with pending analysis',
    'Do not trigger a revision while results for that head disagree.',
    ['failure', 'running'],
    'ERROR',
  ),
  gate(
    'Confirmed failure',
    'A completed failure and red gate should trigger feedback.',
    ['failure'],
    'ERROR',
    'ERROR',
  ),
  gate('No current result', 'An unrelated app and an old check do not establish a current gate.', [
    'other',
    'old',
  ]),
  feed(
    'Late progress update',
    'A running event arrives after the completion for the same attempt.',
    [ok, busy],
    [ok],
  ),
  feed(
    'Previous attempt arrived late',
    'A failed first attempt arrives after a retry has started at sequence one.',
    [retry, late],
    [retry],
  ),
  feed('Duplicate delivery', 'Identical webhooks should be idempotent.', [busy, ok, ok], [ok]),
  feed(
    'Conflicting terminal events',
    'The same attempt and sequence report success and failure. A redelivery cannot erase the conflict.',
    [ok, late, ok],
    [build(1, 3, 'conflict')],
  ),
  feed(
    'Later evidence resolves conflict',
    'A higher sequence supersedes the conflicting events.',
    [ok, late, build(1, 4, 'passed')],
    [build(1, 4, 'passed')],
  ),
  feed(
    'Concurrent jobs',
    'Ignore stale updates per job, even when another job completes between them.',
    [ok, lint, busy],
    [ok, lint],
  ),
  feed(
    'Retry resets sequence',
    'Attempt number takes precedence over sequence number.',
    [ok, retry],
    [retry],
  ),
  feed('Empty batch', 'An idle poll produces no job records.', [], []),
];

function asCheck(kind) {
  return {
    head_sha: kind === 'old' ? 'previous' : 'current',
    name: 'SonarQube Cloud Code Analysis',
    app: { id: 12526, owner: { login: 'SonarSource' }, slug: kind === 'other' ? 'unrelated' : 'sonarcloud' },
    status: kind === 'running' ? 'in_progress' : 'completed',
    conclusion: kind === 'running' ? null : kind === 'other' ? 'success' : kind === 'old' ? 'failure' : kind,
  };
}
export async function observe(item, implementations, original = false) {
  if (item.group === 'CI replay') return (original ? legacy : reconcile)(structuredClone(item.input));
  if (item.group === 'PR gate')
    return implementations.verifiedGate(item.input.checks.map(asCheck), 'current', item.input.status);
  try {
    const candidate = await implementations.design(
      { file: 'src/subject.js', source: 'function subject(x) { return x; }', before: [] },
      async () => item.input,
    );
    // Exercise the same JSON round trip that saves a proposal for the child process.
    return JSON.parse(JSON.stringify(candidate));
  } catch (error) {
    if (error.message.startsWith('Tirion returned invalid test data')) return 'rejected';
    throw error;
  }
}
export function compare(item, before, after) {
  const wasCorrect = isDeepStrictEqual(before, item.expected);
  const correct = isDeepStrictEqual(after, item.expected);
  return {
    ...item,
    before,
    after,
    wasCorrect,
    correct,
    outcome: correct ? (wasCorrect ? 'Unchanged' : 'Fixed') : wasCorrect ? 'Regressed' : 'Unresolved',
  };
}
