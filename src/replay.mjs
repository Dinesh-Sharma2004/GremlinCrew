import { lstatSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invoke } from './process.mjs';
import { substitute } from './probes.mjs';

const testArgs = [
  '--max-old-space-size=192',
  '--test',
  '--test-reporter=tap',
  '--experimental-test-isolation=none',
  'test/*.test.js',
];

export function classifyReplay(text, status) {
  // Node's TAP plan counts top-level suites, not the nested individual tests.
  const lines = text.split(/\r?\n/);
  const metric = (name) => {
    const values = lines.filter((line) => line.startsWith('# ' + name + ' '));
    return values.length === 1 ? Number(values[0].split(' ')[2]) : Number.NaN;
  };
  const count = metric('tests'),
    failed = metric('fail');
  if (
    !lines.includes('TAP version 13') ||
    !(count > 0) ||
    metric('cancelled') !== 0 ||
    metric('pass') + failed + metric('skipped') + metric('todo') !== count
  )
    return 'inconclusive';
  if (status === 1 && failed > 0) return 'tests failed';
  return status === 0 && failed === 0 ? 'tests passed' : 'inconclusive';
}

function run(work, timeout) {
  try {
    const result = invoke(work, process.execPath, testArgs, { timeout, allowFailure: true });
    return classifyReplay(result.text, result.status);
  } catch (error) {
    if (error.code === 'ETIMEDOUT') return 'timeout';
    if (error.code === 'ENOBUFS') return 'inconclusive';
    throw error;
  }
}

function replayOne({ path, original, work }, mutation, timeout) {
  const replacement = substitute(original, mutation);
  try {
    writeFileSync(path, replacement);
    return run(work, timeout);
  } finally {
    writeFileSync(path, original);
  }
}

// Only run inside Scout's disposable, revision-checked copy. Recover a killed replay
// from the tracked blob before consulting any saved checkpoints.
export async function replayTimeouts({ work, file, before, once, log, deadline, now = Date.now }) {
  if (!/^src\/[\w-]+\.(js|ts)$/.test(file)) throw Error('Unsafe replay file');
  const path = join(work, file);
  if (!lstatSync(join(work, 'src')).isDirectory() || !lstatSync(path).isFile())
    throw Error('Unsafe replay target');
  const original = invoke(work, 'git', ['show', 'HEAD:' + file]).text;
  writeFileSync(path, original);
  const outcomes = [];
  for (const [index, mutation] of before.entries()) {
    if (mutation.status !== 'Timeout') continue;
    if (now() >= deadline) throw Error('Follow-up budget reached');
    const outcome = await once('timeout-replay-' + index, () =>
      replayOne({ path, original, work }, mutation, 5500),
    );
    outcomes.push({ index, line: mutation.line, outcome });
    log('timeout_replay', { index, line: mutation.line, outcome });
  }
  const retryBaseline =
    outcomes.length > 0 &&
    outcomes.every((x) => x.outcome === 'tests failed' || x.outcome === 'tests passed');
  return { retryBaseline, outcomes };
}
