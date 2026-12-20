import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoke } from './process.mjs';
import { survived } from './gremlin.mjs';
import { invalidProposal } from './retry.mjs';
import { save } from './journal.mjs';
import { acceptsArguments } from './contract.mjs';
import { checkedJSON, validException } from './author.mjs';

const runner = fileURLToPath(new URL('./check-case.mjs', import.meta.url));
const mutatesFirst = /@returns?\s+\{void\}\s+mutates input array/i;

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

function runCase(dir, subject, paths = []) {
  try {
    return invoke(dir, process.execPath, ['--max-old-space-size=96', runner, resolve(subject), ...paths], {
      timeout: 4000,
      allowFailure: true,
    }).status;
  } catch (err) {
    if (err.code === 'ETIMEDOUT' || err.code === 'ENOBUFS') return null;
    throw err;
  }
}

function readOutcome(output, status) {
  if (![0, 10, 11, 12, 13].includes(status)) return { status: null };
  try {
    const result = JSON.parse(readFileSync(output, 'utf8'));
    return result?.status === status ? result : { status: null };
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return { status: null };
    throw error;
  }
}

function isolated(scratch, cwd, subject, entry, observe = false) {
  const id = randomUUID();
  const input = resolve(scratch, `case-${id}.json`);
  const output = resolve(scratch, `observation-${id}.json`);
  try {
    save(input, { entry, observe });
    return readOutcome(output, runCase(cwd, subject, [input, output]));
  } finally {
    rmSync(input, { force: true });
    rmSync(output, { force: true });
  }
}

function candidate(entry, characterize, source) {
  if (!entry || !Array.isArray(entry.args)) throw Error('Invalid test case');
  checkedJSON(entry.args);
  const input = { args: entry.args };
  if (entry.observeFirst === true || mutatesFirst.test(source)) input.observeFirst = true;
  if (characterize) return input;
  if (Object.hasOwn(entry, 'throws')) {
    if (!entry.throws || typeof entry.throws !== 'object' || Array.isArray(entry.throws))
      throw Error('Invalid exception request');
    input.throws = true;
  } else {
    if (!Object.hasOwn(entry, 'expected')) throw Error('Invalid test case');
    checkedJSON(entry.expected);
    input.expected = entry.expected;
  }
  return input;
}

function applyObservation(entry, input, result) {
  if (result.status !== 0) throw Error('Original observation inconclusive');
  if (validException(result.throws)) {
    const { name, message } = result.throws;
    entry.throws = { name, message };
    delete entry.expected;
  } else {
    if (input.throws || !Object.hasOwn(result, 'expected')) throw Error('Invalid original observation');
    checkedJSON(result.expected);
    entry.expected = result.expected;
    delete entry.throws;
  }
  if (input.observeFirst) entry.observeFirst = true;
}

function originalFailure(status) {
  if (status === 10) return 'unsupported export';
  if (status === 11) return 'expected result differs on original';
  if (status === 12) return 'original threw for that input';
  return status === 0 ? null : 'original probe inconclusive';
}

function prepare(context, entry, characterize) {
  const { scratch, work, original, source } = context;
  if (!acceptsArguments(source, entry?.args)) return 'arguments conflict with documented parameter types';
  const input = candidate(entry, characterize, source);
  if (characterize || input.throws) {
    const result = isolated(scratch, work, original, input, true);
    if (result.status === 11 && input.throws) return 'original did not throw for that input';
    if (result.status !== 0) return originalFailure(result.status);
    applyObservation(entry, input, result);
    if (entry.throws) input.throws = entry.throws;
    else input.expected = entry.expected;
  }
  if (input.observeFirst) entry.observeFirst = true;
  return input;
}

function contextFor({ dir, work, file, source }) {
  const scratch = join(dir, 'probe');
  mkdirSync(scratch, { recursive: true });
  return { scratch, work, source, original: join(work, file) };
}

export function observeOriginal(options, cases, { characterize = false } = {}) {
  if (!Array.isArray(cases) || !cases.length) throw Error('Invalid cases array length');
  const context = contextFor(options);
  const { scratch, work, original } = context;
  for (const entry of cases) {
    const input = prepare(context, entry, characterize);
    if (typeof input === 'string') throw Error(input);
    const failure = originalFailure(isolated(scratch, work, original, input).status);
    if (failure) throw Error(failure);
  }
  return cases;
}

function probeInput(context, entry, characterize) {
  try {
    return prepare(context, entry, characterize);
  } catch (error) {
    if (error.code) throw error;
    return 'original probe inconclusive';
  }
}

export function createProbe({ dir, work, file, source, characterize = false }) {
  const context = contextFor({ dir, work, file, source });
  const { scratch, original } = context;
  const status = runCase(work, original);
  if (status === 10) return null;
  if (status !== 0) throw Error('Cannot load the original module for isolated checks');
  cpSync(join(work, 'src'), join(scratch, 'src'), { recursive: true });
  cpSync(join(work, 'package.json'), join(scratch, 'package.json'));
  const changed = join(scratch, file);
  return (mutation, entry) => {
    const input = probeInput(context, entry, characterize);
    if (typeof input === 'string') return input;
    const failure = originalFailure(isolated(scratch, work, original, input).status);
    if (failure) return failure;
    writeFileSync(changed, substitute(source, mutation));
    const second = isolated(scratch, scratch, changed, input).status;
    if (second === 11 || second === 12) return 'distinguished';
    return second === 0 ? 'same result on both versions' : 'mutant probe inconclusive';
  };
}

async function attemptCase(options, mutation, feedback) {
  const { author, probe, log, file, source, issues, characterize } = options;
  let cases;
  try {
    const request = { file, source, before: [mutation], issues, feedback, log, focused: true };
    if (characterize) request.characterize = true;
    cases = await author(request);
  } catch (e) {
    if (!invalidProposal(e)) throw e;
    return { outcome: e.message, invalid: true };
  }
  if (!cases.length) return { outcome: 'empty test proposal' };
  let outcome;
  for (const entry of cases) {
    if (mutatesFirst.test(source)) entry.observeFirst = true;
    outcome = probe(mutation, entry);
    if (outcome === 'distinguished') return { outcome, entry };
  }
  return { outcome, entry: cases.at(-1) };
}

async function investigate(options, mutation, index) {
  const { once, log, deadline, now = Date.now } = options;
  let feedback = [];
  const trials = [];
  for (let n = 0; n < 2 && now() < deadline; n++) {
    const result = await once('probe-' + index + '-' + n, () => attemptCase(options, mutation, feedback));
    const { outcome, entry } = result;
    trials.push(outcome);
    log('probe_result', { index, line: mutation.line, attempt: n + 1, outcome });
    if (outcome === 'distinguished') return { index, trials, entry };
    if (result.invalid || outcome === 'unsupported export') break;
    feedback = [
      outcome,
      'Try a different small input. Check argument types and the original result.',
      entry ? JSON.stringify(entry).slice(0, 180) : 'Use only JSON literals.',
    ];
  }
  return { index, trials };
}

export async function explore(options) {
  const { before, deadline, now = Date.now } = options;
  if (!options.probe)
    return { cases: [], probes: [], error: 'Default export is not a callable synchronous test subject' };
  const survivors = before.filter(survived);
  const probes = [];
  const unique = new Map();
  for (const [index, mutation] of survivors.entries()) {
    if (now() >= deadline) break;
    const result = await investigate(options, mutation, index);
    probes.push(result);
    if (result.entry) unique.set(JSON.stringify(result.entry), result.entry);
    if (result.trials.includes('unsupported export')) break;
  }
  const cases = [...unique.values()].slice(0, 5);
  const error = cases.length ? null : 'No proposed case distinguished a survivor in the isolated checks';
  return { cases, probes, error };
}
