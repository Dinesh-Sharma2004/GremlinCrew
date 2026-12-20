import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { save, load } from './journal.mjs';
const stryker = fileURLToPath(
  new URL('../node_modules/@stryker-mutator/core/bin/stryker.js', import.meta.url),
);
const tests = ['--test', '--experimental-test-isolation=none', 'test/*.test.js'];
export function invoke(cwd, exe, args, { timeout = 90000, log, input, allowFailure = false } = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(path|systemroot|temp|tmp|home|userprofile|comspec|windir|pathext|localappdata|appdata|lang|programfiles|programfiles\(x86\)|homedrive|homepath|number_of_processors|processor_architecture)$/i.test(
        key,
      ),
    ),
  );
  const result = spawnSync(exe, args, {
    cwd,
    env: { ...env, GIT_TERMINAL_PROMPT: '0' },
    shell: false,
    input,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 12e6,
    timeout,
    killSignal: 'SIGKILL',
  });
  const output = (result.stdout || '') + (result.stderr || '');
  if (log) writeFileSync(log, output);
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure)
    throw Error(log ? 'Command failed. Inspect ' + log.split(/[\\/]/).at(-1) : output.slice(-350));
  return { ok: result.status === 0, text: result.stdout || '', status: result.status };
}
export function git(dir, ...args) {
  return invoke(dir, 'git', [
    '-c',
    'safe.directory=' + resolve(dir).replaceAll('\\', '/'),
    '-c',
    'core.hooksPath=' + resolve(dir, '.git', 'gremlin-no-hooks'),
    '-c',
    'core.autocrlf=false',
    ...args,
  ]).text.trimEnd();
}
export function initFixture(work) {
  git(work, 'init', '-b', 'main');
  git(work, 'add', 'src', 'test', 'package.json');
  commit(work, 'Add the dispatch cutoff fixture');
}
export function commit(work, message) {
  git(
    work,
    '-c',
    'user.name=Gremlin Crew',
    '-c',
    'user.email=gremlin@localhost',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-m',
    message,
  );
  return git(work, 'rev-parse', 'HEAD');
}
export function checkout(target, work, revision, branch) {
  if (!existsSync(join(work, '.git'))) {
    mkdirSync(work, { recursive: true });
    git(work, 'init', '-b', branch);
  }
  if (!existsSync(join(work, '.git', 'refs', 'heads', branch))) {
    git(work, 'fetch', '--no-tags', '--depth=1', target, revision);
    git(work, 'checkout', '-B', branch, 'FETCH_HEAD');
  }
  if (git(work, 'branch', '--show-current') !== branch) throw Error('Workspace diverged');
  git(work, 'merge-base', '--is-ancestor', revision, 'HEAD');
}
export function suite(work, log) {
  return invoke(work, process.execPath, tests, { log, allowFailure: true }).ok;
}
export function mutate(work, file, dir) {
  mkdirSync(dir, { recursive: true });
  const output = join(dir, 'mutants.json');
  const config = join(dir, 'stryker.conf.json');
  const opts = {
    testRunner: 'command',
    commandRunner: { command: 'node --test --experimental-test-isolation=none "test/*.test.js"' },
    coverageAnalysis: 'off',
    mutate: [file],
    reporters: ['json', 'progress'],
    jsonReporter: { fileName: output },
    incremental: true,
    incrementalFile: join(dir, 'incremental.json'),
    concurrency: 1,
    timeoutMS: 8000,
    timeoutFactor: 2,
    cleanTempDir: true,
    logLevel: 'info',
    thresholds: { high: 90, low: 60, break: 0 },
  };
  save(config, opts);
  const result = invoke(work, process.execPath, [stryker, 'run', config], {
    timeout: 2700000,
    log: join(dir, 'stryker.log'),
  });
  const report = load(output);
  if (!report?.files) throw Error('No Stryker JSON report');
  return { report, output: result.text };
}
