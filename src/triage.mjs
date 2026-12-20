import { acceptsArguments, onlyMessageChanges, requiresCallback, returnsCallback } from './contract.mjs';

import { isTransient } from './retry.mjs';
import { survived } from './gremlin.mjs';
const result = (action, reason, feedback = '') => ({ action, reason, feedback });
const blocked = (reason) => result('blocked', reason);
const change = (reason, feedback) => result('revise', reason, feedback);
export function fragileCase(entry) {
  return (
    entry?.args?.length > 0 &&
    entry.args.every((arg) => arg === 0) &&
    typeof entry.expected === 'number' &&
    entry.expected !== 0 &&
    Math.abs(entry.expected) < 1e-6
  );
}

function inputProblem(cases, source) {
  if (cases.some((test) => !acceptsArguments(source, test.args)))
    return change(
      'A proposed case violates the documented parameter types.',
      'Replace invalid arguments with documented types. Omit optional callbacks. Do not rely on coercion.',
    );
  if (cases.some(fragileCase))
    return change(
      'Near-zero output may freeze rounding noise.',
      'Use a different nonzero input and an independently justified mathematical expectation.',
    );
}

export function triage(row, source, cases = []) {
  if (row.status === 'ready') return result('complete', 'Verified pull request.');
  if (row.pr) return result('gate', 'Existing pull request requires a gate check.');
  if (row.status === 'error')
    return isTransient(new Error(row.reason))
      ? result('resume', 'Retry interrupted work.')
      : blocked('Check the original suite or provider.');
  if (!row.before?.length) return blocked('No mutations available to measure.');
  if (row.before.some((m) => m.status === 'Timeout'))
    return result('replay', 'Baseline timed out. Reproduce only the unresolved mutations.');
  if (row.status === 'clean') return result('complete', 'Existing tests detected all measured mutations.');
  if (requiresCallback(source) || returnsCallback(source))
    return blocked('Callback contracts are unsupported.');
  if (row.reason?.includes('not a callable')) return blocked('The original export is not callable.');
  if (!row.before.some((m) => survived(m) && m.mutator !== 'StringLiteral'))
    return blocked('No behavioral survivor. Changing only error wording is insufficient.');
  const issue = inputProblem(cases, source);
  if (issue) return issue;
  if (onlyMessageChanges(row.before, row.verdict?.gains))
    return change('Only message text was caught.', 'Target a behavioral change instead of exact error text.');
  if (row.status === 'held') return result('review', 'Local evidence passed. Human review before merging.');
  return change(
    'No verified behavioral improvement.',
    'The previous proposal did not clear verification. Try a different valid boundary. Calculate an independent expected value.',
  );
}
