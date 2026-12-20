import { pulse } from './pulse.mjs';
import { readFileSync, accessSync, constants, statSync } from 'node:fs';
import { join, resolve, win32 } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pinned = 'cc130a5adac67d13fe775d98739b6692aaee379a';
const read = (file) => readFileSync(file, 'utf8');
const view = (name) => read(fileURLToPath(new URL('./view/' + name, import.meta.url)));
const fileName = /^src\/[a-z0-9_-]+\.js$/;
export function publicRows(log) {
  const files = new Map();
  for (const line of log.trim().split(/\r?\n/)) {
    const match = /^\S+ (\w+) (.+)$/.exec(line);
    if (!match) continue;
    const {
      file,
      phase,
      completed,
      status,
      index,
      outcome,
      line: location,
      count,
      survivors,
    } = JSON.parse(match[2]);
    if (!fileName.test(file)) continue;
    if (match[1] === 'file_started')
      files.set(file, {
        file,
        steps: [],
        before: [],
        probes: [],
        gate: 'unconfigured',
        passes: null,
        clean: false,
        code: null,
        verdict: null,
        source: '',
      });
    const row = files.get(file);
    if (!row) continue;
    switch (match[1]) {
      case 'checkpoint':
        if (phase === 'finished') row.steps = completed;
        break;
      case 'mutants':
        row.mutationCount = count;
        row.notes =
          count +
          ' mutation' +
          (count === 1 ? '' : 's') +
          ' · ' +
          survivors +
          ' survivor' +
          (survivors === 1 ? '' : 's');
        break;
      case 'probe_result': {
        const probe = (row.probes[index] ??= { index, line: location, trials: [] });
        probe.trials.push(outcome);
        break;
      }
      case 'file_done':
        row.status = status;
        row.reason =
          status === 'held'
            ? 'Local verification passed. No target PR gate was checked.'
            : 'Open the corresponding local report for the full decision.';
        break;
    }
  }
  return [...files.values()].filter((r) => r.status);
}
function gitEnvironment(windows) {
  const env = {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: windows ? 'NUL' : '/dev/null',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_NO_LAZY_FETCH: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
  if (windows) env.SystemRoot = 'C:\\Windows';
  return env;
}

// Read the machine-wide installation record for non-default Windows installations.
function registeredGit(runner, env) {
  const record = runner(
    'C:\\Windows\\System32\\reg.exe',
    ['query', 'HKLM\\SOFTWARE\\GitForWindows', '/v', 'InstallPath'],
    {
      env,
      encoding: 'utf8',
      windowsHide: true,
      shell: false,
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  );
  const line = record.split('\n').find((row) => row.trim().startsWith('InstallPath '));
  const folder = line?.split('REG_SZ')[1]?.trim();
  if (!folder || !/^[a-z]:[\\/]/i.test(folder) || folder.slice(2).includes(':')) return undefined;
  if (folder.split(/[\\/]/).includes('..')) return undefined;
  return win32.join(folder, 'cmd', 'git.exe');
}

function executableGit(file) {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) return false;
    throw error;
  }
}

function benchmarkGitBinary(windows, runner, env, available) {
  if (!windows)
    return ['/usr/bin/git', '/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((path) =>
      available(path),
    );
  const standard = 'C:\\Program Files\\Git\\cmd\\git.exe';
  if (available(standard)) return standard;
  const registered = registeredGit(runner, env);
  return registered && available(registered) ? registered : undefined;
}

export function installedGit(
  windows = process.platform === 'win32',
  runner = execFileSync,
  available = executableGit,
) {
  const binary = benchmarkGitBinary(windows, runner, gitEnvironment(windows), available);
  if (!binary) throw Error('No trusted Git installation');
  return binary;
}

function runBenchmarkGit(binary, target, args, input, runner, env) {
  return runner(binary, ['-C', target, ...args], {
    input,
    encoding: input === undefined ? 'utf8' : null,
    env,
    shell: false,
    windowsHide: true,
    timeout: 15000,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'ignore'],
    maxBuffer: 8 * 1024 * 1024,
  });
}

function parseBenchmarkBlobs(paths, entries) {
  const sources = {};
  let cursor = 0;
  for (const file of paths) {
    const next = entries.indexOf(10, cursor);
    if (next < 0) return {};
    const header = /^[0-9a-f]{40} blob (\d{1,16})$/.exec(entries.toString('ascii', cursor, next));
    if (!header) return {};
    const end = next + 1 + Number(header[1]);
    if (end >= entries.length || entries[end] !== 10) return {};
    sources[file] = entries.toString('utf8', next + 1, end);
    cursor = end + 1;
  }
  return sources;
}

export function benchmarkSources(
  target,
  files,
  { runner = execFileSync, windows = process.platform === 'win32', available = executableGit } = {},
) {
  const allowed = files ? new Set(files.filter((name) => fileName.test(name))) : null;
  if (allowed?.size === 0) return {};
  try {
    const env = gitEnvironment(windows);
    const binary = benchmarkGitBinary(windows, runner, env, available);
    if (!binary) return {};
    const git = (args, input) => runBenchmarkGit(binary, target, args, input, runner, env);
    const paths = git(['ls-tree', '-r', '--name-only', pinned, '--', 'src'])
      .split('\n')
      .filter((file) => fileName.test(file) && (!allowed || allowed.has(file)));
    if (!paths.length) return {};
    const input = paths.map((file) => pinned + ':' + file + '\n').join('');
    return parseBenchmarkBlobs(paths, git(['cat-file', '--batch'], input));
  } catch {
    return {};
  }
}

export function inspectReport(report, sources, kind = 'CLI') {
  return {
    id: report.id,
    kind,
    revision: report.revision,
    queued: report.queued,
    rows: report.rows.map((row) => {
      const { file, status, reason, gate, passes, clean, code, before, verdict, probes } = row;
      const completed = report.events?.find(
        (e) => e.kind === 'checkpoint' && e.file === file && e.phase === 'finished',
      )?.completed;
      return {
        file,
        status,
        reason,
        gate,
        passes,
        clean,
        code,
        before: before || [],
        verdict,
        probes: probes || [],
        steps: completed || row.steps || [],
        source: report.revision === pinned ? sources[file] || '' : '',
      };
    }),
  };
}

function script(text) {
  return text.replace(/<\/script/gi, '<\\/script');
}
export function prepareViewer(root) {
  const rows = publicRows(read(join(root, 'runs/overnight-evidence.log')));
  const sources = benchmarkSources(
    resolve(process.env.GREMLIN_STUDIO_TARGET || join(root, '../GremlinTarget')),
    null,
  );

  const comparison = JSON.parse(read(join(root, 'studio/scenarios.json')));
  const sample = {
    comparison,
    sources,
    id: 'Published excerpt',
    kind: 'CLI',
    revision: pinned,
    queued: 104,
    rows,
  };
  // The public Studio page receives only the shared excerpt and the unmodified public benchmark.
  // Private report.json data is selected explicitly via the browser and stays in its tab.
  const pack = JSON.stringify(sample).replaceAll('<', '\\u003c');
  const css = JSON.stringify(view('inspector.css'));
  const nonce = ' nonce="__OMEGA_STUDIO_CSP_NONCE__"';
  return (
    '<meta name="gc-progress" content="' +
    encodeURIComponent(JSON.stringify(pulse(root, new Set(Object.keys(sources))))) +
    '">' +
    '<style' +
    nonce +
    '>' +
    view('layout.css') +
    '</style>' +
    '<script' +
    nonce +
    '>' +
    script(view('inspector.js') + '\n' + view('comparison.js')) +
    '</script>' +
    '<script' +
    nonce +
    '>(' +
    script(view('bridge.js')) +
    ')(' +
    pack +
    ',' +
    script(css) +
    ',document.currentScript.nonce)</script>' +
    '<script' +
    nonce +
    '>' +
    script(view('native.js')) +
    '</script>'
  );
}
