import { configFile, targetFolder } from './local-paths.mjs';
import { attemptFile } from './recover.mjs';
import { providerBlocked, temporaryProviderFailure } from './provider.mjs';
import { isTransient } from './retry.mjs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdirSync, existsSync, cpSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { git, initFixture } from './process.mjs';
import { lockTarget } from './lock.mjs';
import { checkRunningTarget, chooseShift, previousResults, prioritize } from './night.mjs';
import { rank } from './scout.mjs';
import { journal, save, load } from './journal.mjs';
import { processFile, createCrew } from './crew.mjs';
import { setTimeout as pause } from 'node:timers/promises';
import { followUp } from './followup.mjs';

const configTypes = {
  id: 'string',
  target: 'string',
  file: 'string',
  limit: 'number',
  deep: 'boolean',
  characterize: 'boolean',
  publish: 'boolean',
  hours: 'number',
};

function readConfig(path, root) {
  if (path === undefined) return {};
  const config = JSON.parse(readFileSync(configFile(path, root), 'utf8'));
  if (config === null || typeof config !== 'object' || Array.isArray(config))
    throw Error('Config must be a JSON object');
  const settings = {};
  for (const [key, type] of Object.entries(configTypes)) {
    if (!Object.hasOwn(config, key)) continue;
    if (typeof config[key] !== type) throw Error(`Invalid config ${key}: expected ${type}`);
    settings[key] = config[key];
  }
  return settings;
}

export function readArgs(argv = process.argv.slice(2), root = process.cwd()) {
  const { values: cli } = parseArgs({
    args: argv,
    allowNegative: true,
    options: {
      night: { type: 'boolean' },
      pilot: { type: 'boolean' },
      id: { type: 'string' },
      target: { type: 'string' },
      file: { type: 'string' },
      limit: { type: 'string' },
      deep: { type: 'boolean' },
      characterize: { type: 'boolean' },
      demo: { type: 'boolean' },
      publish: { type: 'boolean' },
      hours: { type: 'string' },
      config: { type: 'string' },
    },
  });
  return { ...readConfig(cli.config, root), ...cli };
}

function automaticArgs(args) {
  if (args.demo || args.id || args.publish || args.file || args.target || (args.night && args.pilot))
    throw Error('Automatic shifts use trusted local settings only');
  return {
    ...args,
    target: automaticTarget(),
    deep: true,
    limit: args.pilot ? '1' : process.env.GREMLIN_LIMIT || '200',
    hours: args.pilot ? '0.5' : process.env.GREMLIN_HOURS || '8',
  };
}

function automaticTarget() {
  return resolve(process.env.GREMLIN_TARGET || '../GremlinTarget');
}
function automaticRevision() {
  const target = automaticTarget();
  const revision = git(target, 'rev-parse', 'HEAD');
  if (!process.env.GREMLIN_TARGET && revision !== 'cc130a5adac67d13fe775d98739b6692aaee379a')
    throw Error(
      'Automatic benchmark requires the pinned revision. Set GREMLIN_TARGET only for a trusted checkout.',
    );
  return revision;
}

function makeSettings(args, automatic, target, revision) {
  return {
    ...(args.deep ? { deep: true } : {}),
    ...(args.characterize ? { characterize: true } : {}),
    ...(automatic ? { policy: args.pilot ? 'pilot-v1' : 'night-v1' } : {}),
    target,
    revision,
    project: args.demo ? '' : (process.env.SONAR_PROJECT_KEY ?? ''),
    repo: args.publish ? process.env.GREMLIN_REPO : '',
    example: Boolean(args.demo),
    file: args.file ?? '',
    hours: Number(args.hours ?? 12),
    limit: Number(args.limit ?? 200),
    base: process.env.GREMLIN_BASE ?? 'main',
  };
}

function validateMode(args, id) {
  if (!/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(id)) throw Error('Use a short alphanumeric run ID');
  if (args.deep && args.demo) throw Error('Deep investigation requires a real target');
  if (args.demo && (args.target || args.publish)) throw Error('Example and target modes are exclusive');
  if (!args.demo && !args.target) throw Error('Specify --target PATH or use npm run demo');
}

function validateBudget(args) {
  const limit = Number(args.limit ?? 200);
  const hours = Number(args.hours ?? 12);
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isFinite(hours) || hours <= 0 || hours > 168)
    throw Error('Invalid run budget');
}

export function prepareShift(input, now = Date.now, root = process.cwd()) {
  const automatic = Boolean(input.night || input.pilot);
  const args = automatic ? automaticArgs(input) : input;
  const targetPath = automatic ? automaticTarget() : undefined;
  const revisionAtStart = automatic ? automaticRevision() : undefined;
  const decision = args.night
    ? chooseShift({
        runs: resolve('runs'),
        settings: makeSettings(args, automatic, targetPath, revisionAtStart),
        now: now(),
      })
    : null;
  if (decision) console.log('Night shift', decision.action, decision.id);
  const id = decision?.id ?? args.id ?? (args.pilot ? 'pilot-' : 'shift-') + now();
  validateMode(args, id);
  const dir = resolve('runs', id);
  validateBudget(args);
  const target = args.demo ? join(dir, 'fixture') : (targetPath ?? targetFolder(args.target, root));
  const skip = decision?.action === 'busy' || decision?.action === 'complete';
  return {
    args,
    automatic,
    revisionAtStart,
    id,
    dir,
    target,
    skip,
    completed: decision?.action === 'complete',
  };
}

function acquire(lock) {
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, 'utf8'));
    try {
      process.kill(pid, 0);
      throw Error('Run already active');
    } catch (e) {
      if (e.code !== 'ESRCH') throw e;
    }
    unlinkSync(lock);
  }
  writeFileSync(lock, String(process.pid), { flag: 'wx' });
}

function inspectTarget({ args, automatic, target, revisionAtStart }) {
  if (args.demo && !existsSync(join(target, '.git'))) {
    cpSync(resolve('example'), target, { recursive: true });
    initFixture(target);
  }
  const revision = git(target, 'rev-parse', 'HEAD');
  if (automatic && revision !== revisionAtStart) throw Error('Target changed before start');
  return makeSettings(args, automatic, target, revision);
}

function validatePublication({ project, repo }) {
  if (!project || !repo || !process.env.GITHUB_TOKEN || !process.env.SONAR_TOKEN)
    throw Error('Publication requires an explicit repository, SonarQube project and both tokens');
}

async function buildQueue(settings, automatic, remote, log) {
  const { target, revision, project, file, limit } = settings;
  const files = git(target, 'ls-tree', '-r', '--name-only', revision, '--', 'src')
    .split('\n')
    .filter((f) => /^src\/[\w-]+\.(js|ts)$/.test(f));
  const history = git(target, 'log', '-80', '--format=', '--name-only', revision, '--', 'src');
  const metrics = project ? await (await remote()).scoutMetrics(project, undefined, revision) : {};
  if (project)
    log('sonar_read', {
      revision,
      coverage: Object.keys(metrics.coverage).length,
      issues: metrics.issues.length,
    });
  const baseRank = rank(files, history, metrics.coverage, metrics.issues);
  const ranked = automatic ? prioritize(baseRank, previousResults(resolve('runs'), settings)) : baseRank;
  const queue = ranked.filter((r) => !file || r.file === file).slice(0, limit);
  if (!queue.length) throw Error('No matching source files in target HEAD');
  return queue;
}

async function loadPlan(shift, settings, { now, remote }) {
  const { dir, id, automatic, log } = shift;
  const plan = join(dir, 'plan.json');
  const saved = load(plan);
  if (saved && JSON.stringify(saved.settings) !== JSON.stringify(settings))
    throw Error('Target revision or settings changed. Use a fresh ID.');
  if (saved) {
    if (!shift.read().some((e) => e.kind === 'shift_finished'))
      log('shift_resumed', {
        id,
        revision: settings.revision,
        queued: saved.queue.length,
        sinceStartMs: now() - saved.started,
      });
    return saved;
  }
  const started = now();
  const queue = await buildQueue(settings, automatic, remote, log);
  const created = { settings, started, queue };
  save(plan, created);
  log('shift_started', {
    model: process.env.GREMLIN_MODEL_LABEL ?? 'unspecified',
    id,
    revision: settings.revision,
    queued: queue.length,
    deep: Boolean(settings.deep),
    sonar: settings.project ? 'connected' : 'unconfigured',
    mode: settings.example ? 'example' : 'tirion',
  });
  return created;
}

function createReport(id, settings, saved) {
  const { revision, target, example, deep } = settings;
  return {
    id,
    revision,
    project: example ? 'Dispatch desk' : basename(target),
    started: saved.started,
    mode: example ? 'example' : 'tirion',
    queued: saved.queue.length,
    deep: Boolean(deep),
    characterize: Boolean(settings.characterize),
    rows: [],
  };
}

async function planShift(shift, services) {
  const settings = inspectTarget(shift);
  if (shift.args.publish) validatePublication(settings);
  const saved = await loadPlan(shift, settings, services);
  const publish = shift.args.publish ? (await services.remote()).publisher(settings) : null;
  const report = createReport(shift.id, settings, saved);
  const deadline = Math.min(saved.started + settings.hours * 3600000, services.deadline ?? Infinity);
  return { ...shift, settings, saved, publish, report, deadline };
}

async function afterStep(example, step, path) {
  if (example && process.env.GREMLIN_DRILL === '1') {
    writeFileSync(join(path, 'interrupted'), step, { flush: true });
    await new Promise(() => setInterval(() => {}, 1000));
  }
}

function receiptPaths(dir, item, revision) {
  const key = createHash('sha256')
    .update(item.file + '@' + revision)
    .digest('hex')
    .slice(0, 12);
  const folder = join(dir, key);
  return { key, folder, file: join(folder, 'receipt.json') };
}

function errorRow(item, key, folder, error) {
  return {
    ...item,
    key,
    status: 'error',
    reason: error,
    before: load(join(folder, 'baseline.json'), []),
    gate: 'unknown',
    passes: 0,
    attempts: [],
  };
}

async function runItem(shift, item, paths, { processItem, now, sleep }) {
  const { settings, id, publish, deadline, log } = shift;
  const { target, revision, example, deep } = settings;
  const { key, folder, file } = paths;
  log('file_started', {
    file: item.file,
    key,
    priority: item.priorityReason,
    findings: item.issues?.length,
  });
  try {
    const row = await attemptFile(
      () =>
        processItem({
          target,
          revision,
          item,
          id,
          key,
          dir: folder,
          example,
          publish,
          deep: Boolean(deep),
          deadline,
          now,
          characterize: Boolean(settings.characterize),
          afterStep: (step, path) => afterStep(example, step, path),
        }),
      { key, deadline, log, isTransient, now, sleep },
    );
    save(file, row);
    log('file_done', { key, file: item.file, status: row.status, gains: row.verdict?.gains.length ?? 0 });
    return { row, errors: 0 };
  } catch (e) {
    const error = String(e.message).slice(0, 300);
    const row = errorRow(item, key, folder, error);
    return { row, errors: 1, blocked: providerBlocked(e) || e.message === temporaryProviderFailure };
  }
}

function reportEvents(dir, rows, read) {
  return [
    ...read(),
    ...rows.flatMap((r) =>
      journal(join(dir, r.key))
        .read()
        .map((e) => ({ ...e, file: r.file })),
    ),
  ].sort((a, b) => a.at.localeCompare(b.at));
}

async function writeReport(dir, report) {
  save(join(dir, 'report.json'), report);
  const { render } = await import('./report.mjs');
  render(dir, report);
}

async function runQueue(shift, services) {
  const { now } = services;
  const { dir, settings, saved, report, deadline, read } = shift;
  const finished = read().findLast((e) => e.kind === 'shift_finished');
  if (finished) {
    const prior = load(join(dir, 'report.json'));
    if (prior) report.rows = prior.rows.map((row) => load(join(dir, row.key, 'receipt.json'), row));
    return finished.errors ?? 0;
  }
  let errors = 0;
  for (const item of saved.queue) {
    const paths = receiptPaths(dir, item, settings.revision);
    let row = load(paths.file);
    let blocked = false;
    if (!row) {
      if (now() >= deadline) break;
      const result = await runItem(shift, item, paths, services);
      row = result.row;
      errors += result.errors;
      blocked = result.blocked;
      if (blocked) shift.log('shift_blocked', { key: paths.key, reason: row.reason });
    }
    report.rows.push(row);
    report.events = reportEvents(dir, report.rows, read);
    await writeReport(dir, report);
    if (blocked) throw Error(row.reason + ' Shift stopped. Restore access before starting another run.');
  }
  return errors;
}

function printFailures(rows, errors) {
  const failures = rows.filter((r) => r.status === 'error');
  for (const row of failures) console.error(row.file + ' — ' + row.reason);
  console.error(errors + ' file errors. Other results are saved in the report.');
  process.exitCode = 1;
}

async function handleGate(shift, row, result) {
  const { settings, dir, publish, deadline } = shift;
  if (result.ready && result.gate === 'OK') return { ...row, status: 'ready', gate: 'OK', reason: null };
  if (result.gate === 'closed')
    return { ...row, status: 'rejected', gate: 'closed', reason: 'Pull request closed' };
  if (!publish || result.gate !== 'ERROR' || !Array.isArray(result.issues) || Date.now() >= deadline)
    return null;
  const item = shift.saved.queue.find((x) => x.file === row.file);
  if (!item || receiptPaths(dir, item, settings.revision).key !== row.key)
    throw Error('Unrecognized gate receipt');
  const crew = createCrew({
    ...settings,
    item,
    dir: join(dir, row.key),
    id: shift.id,
    key: row.key,
    publish,
    deadline,
  });
  return crew.recordLateFailure(row, result.issues);
}

export async function sweep(shift, remote) {
  const { report, settings, log, dir } = shift;
  for (const row of report.rows) {
    if (row.status !== 'held' || !row.pr) continue;
    let number;
    try {
      const link = new URL(row.pr);
      const parts = link.pathname.split('/');
      number = Number(parts[4]);
      if (
        link.origin !== 'https://github.com' ||
        parts.slice(1, 3).join('/').toLowerCase() !== settings.repo.toLowerCase() ||
        parts[3] !== 'pull' ||
        !Number.isSafeInteger(number) ||
        number <= 0
      )
        throw Error('Invalid review link');
      const check = (await remote()).recheck(settings);
      const result = await check(number, row.tree, true);
      const { gate, ready } = result;
      const updated = await handleGate(shift, row, result);
      if (updated) {
        save(join(dir, row.key, 'receipt.json'), updated);
        Object.assign(row, updated);
      }
      log('gate_recheck', { file: row.file, number, gate, ready });
    } catch {
      log('gate_recheck_error', { file: row.file, number });
    }
  }
}

export async function revisitGates(shift, { now, remote, sleep = pause }) {
  const { deadline, report, dir } = shift;
  const folder = join(dir, 'gate-checks');
  const state = join(folder, 'progress.json');
  let checks = load(state)?.checks ?? 0;
  while (checks < 5 && report.rows.some((row) => row.status === 'held' && row.pr)) {
    if (checks) {
      const delay = 30000 * 2 ** (checks - 1);
      if (now() + delay >= deadline) break;
      await sleep(delay);
    }
    if (now() >= deadline) break;
    await sweep({ ...shift, log: journal(folder).log }, remote);
    save(state, { checks: ++checks });
  }
}
async function finishShift(shift, errors, { now, notify, remote, sleep }) {
  const { dir, saved, report, deadline, read, log } = shift;
  if (shift.publish) await revisitGates(shift, { now, remote, sleep });
  if (!read().some((e) => e.kind === 'shift_finished'))
    log('shift_finished', {
      files: report.rows.length,
      errors,
      elapsedMs: now() - saved.started,
      remaining: saved.queue.length - report.rows.length,
      reason: now() >= deadline ? 'budget' : 'queue_exhausted',
    });
  report.events = reportEvents(dir, report.rows, read);
  await writeReport(dir, report);
  if (report.rows.length) {
    try {
      await (notify ?? (await import('./notify.mjs')).send)(report, dir);
    } catch {
      console.error('Morning report could not be delivered. Check the local report and webhook settings.');
    }
  }
  if (errors) printFailures(report.rows, errors);
  console.log(join(dir, 'index.html'));
}

export async function main(input, services) {
  const shift = prepareShift(input, services.now, services.root);
  if (shift.skip && !shift.completed) {
    console.log('Existing shift · no duplicate work started.', join(shift.dir, 'index.html'));
    return;
  }
  mkdirSync(shift.dir, { recursive: true });
  const runs = resolve('runs');
  const target = shift.args.demo ? shift.dir : shift.target;
  const release = lockTarget(runs, target);
  try {
    checkRunningTarget(runs, target);
    await runLocked(shift, services);
  } finally {
    release();
  }
}

async function runLocked(shift, services) {
  const lock = join(shift.dir, 'running.pid');
  acquire(lock);
  try {
    const { log, read } = journal(shift.dir);
    const planned = await planShift({ ...shift, log, read }, services);
    if (shift.completed) {
      planned.report = load(join(shift.dir, 'report.json'));
      if (!planned.report) throw Error('Missing completed report');
    } else {
      const errors = await runQueue(planned, services);
      await finishShift(planned, errors, services);
    }
    if (shift.args.night || shift.args.config) {
      const pending = await followUp(planned, services);
      if (pending) {
        const { render } = await import('./report.mjs');
        render(shift.dir, { ...planned.report, followUp: pending.counts });
        console.log('Follow-up', pending.counts, join(shift.dir, 'follow-up', 'index.html'));
      }
    }
  } finally {
    unlinkSync(lock);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main(readArgs(), {
    now: () => Date.now(),
    remote: () => import('./remote.mjs'),
    processItem: processFile,
  });
