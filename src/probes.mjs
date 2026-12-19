import { cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoke } from './process.mjs';
import { survived } from './gremlin.mjs';
import { invalidProposal } from './retry.mjs';
import { save } from './journal.mjs';

const runner = fileURLToPath(new URL('./check-case.mjs', import.meta.url));

// Use the exact Stryker coordinates and replacement, never the clipped UI text.
export function substitute(source, mutation) {
  const [sl, sc, el, ec, , replacement] = JSON.parse(mutation.key);
  const lines = source.split('\n');
  const offset = (line, col) => {
    if (lines[line - 1] === undefined || col < 1 || col > lines[line - 1].length + 1)
      throw Error('Invalid mutation location');
    return lines.slice(0, line - 1).reduce((n, text) => n + text.length + 1, 0) + col - 1;
  };
  const start = offset(sl, sc),
    end = offset(el, ec);
  if (start > end || source.slice(start, end).replaceAll('\r\n', '\n').slice(0, 140) !== mutation.original)
    throw Error('Mutation does not match checkout');
  return source.slice(0, start) + replacement + source.slice(end);
}

function runCase(dir, subject, input) {
  try {
    return invoke(
      dir,
      process.execPath,
      ['--max-old-space-size=96', runner, subject, ...(input ? [input] : [])],
      { timeout: 4000, allowFailure: true },
    ).status;
  } catch (err) {
    if (err.code === 'ETIMEDOUT') return null;
    throw err;
  }
}

export function createProbe({ dir, work, file, source }) {
  const scratch = join(dir, 'probe');
  const status = runCase(work, join(work, file));
  if (status === 10) return null;
  if (status !== 0) throw Error('Cannot load the original module for isolated checks');
  cpSync(join(work, 'src'), join(scratch, 'src'), { recursive: true });
  cpSync(join(work, 'package.json'), join(scratch, 'package.json'));
  const input = join(scratch, 'case.json');
  const original = join(work, file),
    changed = join(scratch, file);
  return (mutation, entry) => {
    save(input, entry);
    const first = runCase(work, original, input);
    if (first === 10) return 'unsupported export';
    if (first === 11) return 'expected result differs on original';
    if (first === 12) return 'original threw for that input';
    if (first !== 0) return 'original probe inconclusive';
    writeFileSync(changed, substitute(source, mutation));
    const second = runCase(scratch, changed, input);
    if (second === 11 || second === 12) return 'distinguished';
    return second === 0 ? 'same result on both versions' : 'mutant probe inconclusive';
  };
}

async function attemptCase({ author, probe, log, file, source, issues }, mutation, feedback) {
  let cases;
  try {
    cases = await author({ file, source, before: [mutation], issues, feedback, log, focused: true });
  } catch (e) {
    if (!invalidProposal(e)) throw e;
    return { outcome: e.message };
  }
  if (!cases.length) return { outcome: 'empty test proposal' };
  let outcome;
  for (const entry of cases) {
    if (/@returns?\s+\{void\}\s+mutates input array/i.test(source)) entry.observeFirst = true;
    outcome = probe(mutation, entry);
    if (outcome === 'distinguished') return { outcome, entry };
  }
  return { outcome, entry: cases.at(-1) };
}

async function investigate(options, mutation, index) {
  const { once, log, deadline } = options;
  let feedback = [];
  const trials = [];
  for (let n = 0; n < 2 && Date.now() < deadline; n++) {
    const result = await once('probe-' + index + '-' + n, () => attemptCase(options, mutation, feedback));
    const { outcome, entry } = result;
    trials.push(outcome);
    log('probe_result', { index, line: mutation.line, attempt: n + 1, outcome });
    if (outcome === 'distinguished') return { index, trials, entry };
    if (outcome === 'unsupported export' || outcome === 'Tirion exceeded its response budget') break;
    feedback = [
      outcome,
      'Try a different small input. Check argument types and the original result.',
      entry ? JSON.stringify(entry).slice(0, 180) : 'Use only JSON literals.',
    ];
  }
  return { index, trials };
}

export async function explore(options) {
  const { before, deadline } = options;
  if (!options.probe)
    return { cases: [], probes: [], error: 'Default export is not a callable test subject' };
  const survivors = before.filter(survived);
  const probes = [];
  const unique = new Map();
  for (const [index, mutation] of survivors.entries()) {
    if (Date.now() >= deadline) break;
    const result = await investigate(options, mutation, index);
    probes.push(result);
    if (result.entry) unique.set(JSON.stringify(result.entry), result.entry);
    if (result.trials.includes('unsupported export')) break;
  }
  // Retain every observation, but keep each proposed test patch small.
  const cases = [...unique.values()].slice(0, 5);
  const error = cases.length ? null : 'No proposed case distinguished a survivor in the isolated checks';
  return { cases, probes, error };
}
