import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { existsSync, cpSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { git, initFixture } from './process.mjs';
import { chooseShift, previousResults, prioritize } from './night.mjs';
import { rank } from './scout.mjs';
import { journal, save, load } from './journal.mjs';
import { processFile } from './crew.mjs';

const { values: args } = parseArgs({
  options: {
    night: { type: 'boolean' },
    pilot: { type: 'boolean' },
    id: { type: 'string' },
    target: { type: 'string' },
    file: { type: 'string' },
    limit: { type: 'string' },
    deep: { type: 'boolean' },
    demo: { type: 'boolean' },
    publish: { type: 'boolean' },
    hours: { type: 'string' },
  },
});
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const automatic = Boolean(args.night || args.pilot);
if (automatic) {
  if (args.demo || args.id || args.publish || args.file || args.target || (args.night && args.pilot))
    throw Error('Automatic shifts use trusted local settings only');
  args.target = process.env.GREMLIN_TARGET || '../GremlinTarget';
  args.deep = true;
  args.limit = args.pilot ? '1' : process.env.GREMLIN_LIMIT || '200';
  args.hours = args.pilot ? '0.5' : process.env.GREMLIN_HOURS || '8';
}
const targetPath = args.target && resolve(args.target);
const revisionAtStart = automatic ? git(targetPath, 'rev-parse', 'HEAD') : undefined;
if (
  automatic &&
  !process.env.GREMLIN_TARGET &&
  revisionAtStart !== 'cc130a5adac67d13fe775d98739b6692aaee379a'
)
  throw Error(
    'Automatic benchmark requires the pinned revision. Set GREMLIN_TARGET only for a trusted checkout.',
  );
function makeSettings(target, revision) {
  return {
    ...(args.deep ? { deep: true } : {}),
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
const decision = args.night
  ? chooseShift({ runs: resolve('runs'), settings: makeSettings(targetPath, revisionAtStart) })
  : null;
if (decision) console.log('Night shift', decision.action, decision.id);
const id = decision?.id ?? args.id ?? (args.pilot ? 'pilot-' : 'shift-') + Date.now();
if (!/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(id)) throw Error('Use a short alphanumeric run ID');
const example = Boolean(args.demo);
if (args.deep && (example || args.publish))
  throw Error('Deep investigation requires a local target without publication');
if (example && (args.target || args.publish)) throw Error('Example and target modes are exclusive');
if (!example && !args.target) throw Error('Specify --target PATH or use npm run demo');
const dir = resolve('runs', id);
const target = example ? join(dir, 'fixture') : resolve(args.target);
const limit = Number(args.limit ?? 200);
const hours = Number(args.hours ?? 12);
if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isFinite(hours) || hours <= 0 || hours > 168)
  throw Error('Invalid run budget');
const skip = decision?.action === 'busy' || decision?.action === 'complete';
const { log, read } = skip ? {} : journal(dir);
const lock = join(dir, 'running.pid');
function acquire() {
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
async function main() {
  if (example && !existsSync(join(target, '.git'))) {
    cpSync(resolve('example'), target, { recursive: true });
    initFixture(target);
  }
  const revision = git(target, 'rev-parse', 'HEAD');
  if (automatic && revision !== revisionAtStart) throw Error('Target changed before start');
  const settings = makeSettings(target, revision);
  const { project, repo } = settings;
  if (args.publish && (!project || !repo || !process.env.GITHUB_TOKEN || !process.env.SONAR_TOKEN))
    throw Error('Publication requires an explicit repository, SonarQube project and both tokens');
  const plan = join(dir, 'plan.json');
  let saved = load(plan);
  if (saved && JSON.stringify(saved.settings) !== JSON.stringify(settings))
    throw Error('Target revision or settings changed. Use a fresh ID.');
  if (!saved) {
    const started = Date.now();
    const files = git(target, 'ls-tree', '-r', '--name-only', revision, '--', 'src')
      .split('\n')
      .filter((f) => /^src\/[\w-]+\.(js|ts)$/.test(f));
    const history = git(target, 'log', '-80', '--format=', '--name-only', revision, '--', 'src');
    const metrics = project ? await (await import('./remote.mjs')).scoutMetrics(project) : {};
    const baseRank = rank(files, history, metrics.coverage, metrics.issues);
    const ranked = automatic ? prioritize(baseRank, previousResults(resolve('runs'), settings)) : baseRank;
    const queue = ranked.filter((r) => !args.file || r.file === args.file).slice(0, limit);
    if (!queue.length) throw Error('No matching source files in target HEAD');
    saved = { settings, started, queue };
    save(plan, saved);
    log('shift_started', {
      id,
      revision,
      queued: queue.length,
      deep: Boolean(args.deep),
      sonar: project ? 'connected' : 'unconfigured',
      mode: example ? 'example' : 'tirion',
    });
  }
  const publish = args.publish ? (await import('./remote.mjs')).publisher(settings) : null;
  const report = {
    id,
    revision,
    project: example ? 'Dispatch desk' : basename(target),
    started: saved.started,
    mode: example ? 'example' : 'tirion',
    queued: saved.queue.length,
    deep: Boolean(args.deep),
    rows: [],
  };
  let errors = 0;
  for (const item of saved.queue) {
    const key = hash(item.file + '@' + revision);
    const folder = join(dir, key);
    const file = join(folder, 'receipt.json');
    let row = load(file);
    if (!row) {
      if (Date.now() >= saved.started + hours * 3600000) break;
      log('file_started', {
        file: item.file,
        key,
        priority: item.priorityReason,
        findings: item.issues?.length,
      });
      try {
        row = await processFile({
          target,
          revision,
          item,
          id,
          key,
          dir: folder,
          example,
          publish,
          deep: Boolean(args.deep),
          deadline: saved.started + hours * 3600000,
          afterStep: async (step, path) => {
            if (example && process.env.GREMLIN_DRILL === '1') {
              writeFileSync(join(path, 'interrupted'), step, { flush: true });
              await new Promise(() => setInterval(() => {}, 1000));
            }
          },
        });
        save(file, row);
        log('file_done', { key, status: row.status, gains: row.verdict?.gains.length ?? 0 });
      } catch (e) {
        errors++;
        const error = String(e.message).slice(0, 300);
        row = {
          ...item,
          key,
          status: 'error',
          reason: error,
          before: load(join(folder, 'baseline.json'), []),
          gate: 'unknown',
          passes: 0,
          attempts: [],
        };
        log('file_error', { key, error });
      }
    }
    report.rows.push(row);
    report.events = [
      ...read(),
      ...report.rows.flatMap((r) =>
        journal(join(dir, r.key))
          .read()
          .map((e) => ({ ...e, file: r.file })),
      ),
    ].sort((a, b) => a.at.localeCompare(b.at));
    save(join(dir, 'report.json'), report);
    const { render } = await import('./report.mjs');
    render(dir, report);
  }
  if (read().at(-1)?.kind !== 'shift_finished')
    log('shift_finished', {
      files: report.rows.length,
      errors,
      elapsedMs: Date.now() - saved.started,
      remaining: saved.queue.length - report.rows.length,
      reason: Date.now() >= saved.started + hours * 3600000 ? 'budget' : 'queue_exhausted',
    });
  if (report.rows.length) {
    report.events = [...report.events.filter((e) => e.kind !== 'shift_finished'), read().at(-1)];
    save(join(dir, 'report.json'), report);
    (await import('./report.mjs')).render(dir, report);
  }
  if (errors) {
    const failures = report.rows.filter((r) => r.status === 'error');
    for (const row of failures) console.error(row.file + ' — ' + row.reason);
    console.error(errors + ' file errors. Other results are saved in the report.');
    process.exitCode = 1;
  }
  console.log(join(dir, 'index.html'));
}
if (skip) {
  console.log('Existing shift · no duplicate work started.', join(dir, 'index.html'));
} else {
  acquire();
  try {
    await main();
  } finally {
    unlinkSync(lock);
  }
}
