import { needsReview } from '../src/pending-state.mjs';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { prepareShift } from '../src/cli.mjs';
import { load, save } from '../src/journal.mjs';

const INTERVAL = 10 * 60 * 1000;
const MAX_FAILURES = 5;
const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..');

export function isDue(shift, now) {
  if (!shift.completed) return !shift.skip;
  const plan = load(path.join(shift.dir, 'plan.json'));
  return Boolean(
    needsReview(shift.dir, plan?.settings) && now < plan.started + plan.settings.hours * 3600000,
  );
}

export function tick({
  prepare = prepareShift,
  spawn = spawnSync,
  now = Date.now,
  root = DEFAULT_ROOT,
} = {}) {
  const shift = prepare({ night: true }, now, root);
  if (!isDue(shift, now())) return 'idle';
  const runs = path.join(root, 'runs');
  mkdirSync(runs, { recursive: true });
  const file = path.join(runs, '.watch-retry.json');
  const record = load(file);
  const previous = record?.id === shift.id ? record : null;
  if (previous?.failures >= MAX_FAILURES) return 'blocked';
  if (previous && now() - previous.lastAttempt < INTERVAL) return 'waiting';
  const failure = { id: shift.id, lastAttempt: now(), failures: (previous?.failures ?? 0) + 1 };
  save(file, failure);
  const result = spawn(
    process.execPath,
    ['--env-file-if-exists=.env', 'src/cli.mjs', '--night', '--no-publish'],
    { cwd: root, stdio: 'inherit', windowsHide: true },
  );
  if (result.status === 0 && !result.error && !result.signal) {
    save(file, null);
    return 'done';
  }
  save(file, { ...failure, lastAttempt: now() });
  return 'failed';
}

export function supervise({
  project = process.env.SONAR_PROJECT_KEY,
  spawn = spawnSync,
  run = tick,
  root = DEFAULT_ROOT,
} = {}) {
  if (project) {
    const result = spawn(process.execPath, ['--env-file-if-exists=.env', 'scripts/repair.mjs'], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true,
    });
    if (result.status !== 0)
      console.error('Reliability pass paused. Saved steps will be checked again on the next scan.');
  }
  return run();
}

export function watch(run = supervise, schedule = setInterval) {
  const check = () => {
    try {
      console.log('Watcher', run());
    } catch {
      console.error('Watcher could not check the trusted checkout. Retrying in ten minutes.');
    }
  };
  const timer = schedule(check, INTERVAL);
  check();
  return timer;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const timer = watch();
  process.once('SIGINT', () => clearInterval(timer));
}
