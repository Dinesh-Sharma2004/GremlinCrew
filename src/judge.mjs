import { onlyMessageChanges } from './contract.mjs';
import { survived } from './gremlin.mjs';
import { git } from './process.mjs';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';

export function judge(before, after, passes, clean) {
  const keys = new Set(before.map((k) => k.key));
  const results = new Map(after.map((k) => [k.key, k.status]));
  const killed = before.filter((k) => k.status === 'Killed');
  const oldScore = before.length ? (100 * killed.length) / before.length : null;
  const newScore = after.length
    ? (100 * after.filter((k) => k.status === 'Killed').length) / after.length
    : null;
  const gains = before.filter((k) => survived(k) && results.get(k.key) === 'Killed').map((k) => k.key);
  const checks = [
    [clean, 'Unexpected diff outside the generated test'],
    [passes === 3, 'The suite did not pass three consecutive runs'],
    [
      keys.size > 0 &&
        keys.size === before.length &&
        results.size === after.length &&
        keys.size === results.size &&
        before.every((m) => results.has(m.key)),
      'Mutation sets differ or are empty',
    ],
    [
      [...before, ...after].every((m) => survived(m) || m.status === 'Killed'),
      'Inconclusive mutation result, including timeout or build failure',
    ],
    [!killed.some((k) => results.get(k.key) !== 'Killed'), 'Lost a previously detected mutation'],
    [
      !onlyMessageChanges(before, gains),
      'Only string literals changed. Review the message contract manually',
    ],
    [gains.length > 0 && newScore > oldScore, 'No additional mutants killed. Review for equivalent behavior'],
  ];
  const reason = checks.find(([ok]) => !ok)?.[1] ?? null;
  return { oldScore, newScore, gains: reason ? [] : gains, reason };
}

export function guard(work, revision, path, code) {
  if (!/^test\/gremlin-[a-zA-Z0-9_-]+-[a-f0-9]{6}\.test\.js$/.test(path)) return false;
  if (!lstatSync(join(work, path)).isFile() || readFileSync(join(work, path), 'utf8') !== code) return false;
  if (git(work, 'diff', '--no-renames', '--name-status', revision, '--') !== 'A\t' + path) return false;
  if (git(work, 'ls-files', '--others', '--exclude-standard') !== '') return false;
  return (
    git(work, 'ls-files', '-s', '--', path).startsWith('100644 ') && git(work, 'diff', '--name-only') === ''
  );
}
