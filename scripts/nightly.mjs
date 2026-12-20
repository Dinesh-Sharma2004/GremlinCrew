import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, save } from '../src/journal.mjs';
import {
  providerPaused,
  finished as isFinished,
  locked as hasLiveLock,
  processAlive,
} from '../src/night.mjs';
import { decide } from '../src/schedule.mjs';

function validateConfig(config) {
  const hour = config?.start?.hour;
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new Error('Invalid config: start.hour must be an integer from 0 to 23');
  }
}

function validateState(state) {
  if (typeof state?.id !== 'string' || !/^[a-z0-9-]+$/.test(state.id)) {
    throw new Error('Invalid active shift id');
  }
  if (!Number.isSafeInteger(state.restarts) || state.restarts < 0) {
    throw new Error('Invalid active shift restart count');
  }
  if (typeof state.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) {
    throw new Error('Invalid active shift date');
  }
}

function currentShift(marker, runs, alive, now) {
  if (!existsSync(marker)) {
    return { state: null, finished: false, alive: false };
  }

  const state = load(marker);
  validateState(state);
  const dir = join(runs, state.id);
  const plan = load(join(dir, 'plan.json'));
  const expired = plan && now.getTime() >= plan.started + plan.settings.hours * 3600000;
  const running = hasLiveLock(dir, alive);
  const needsFollowUp =
    plan?.settings.deep &&
    !plan.settings.repo &&
    !plan.settings.characterize &&
    !existsSync(join(dir, 'follow-up', 'finished.json'));
  const finished = (isFinished(dir) && !needsFollowUp) || (!running && (expired || providerPaused(dir)));
  return {
    state,
    finished,
    alive: !finished && running,
  };
}

function launch(root, id, spawn) {
  const result = spawn(
    process.execPath,
    ['--env-file-if-exists=.env', 'src/cli.mjs', '--config', 'gremlin.config.json', '--id', id],
    { cwd: root, stdio: 'inherit' },
  );

  if (result.error) throw result.error;
  return result.status ?? 1;
}

export function runNightly({
  root = process.cwd(),
  now = new Date(),
  alive = processAlive,
  spawn = spawnSync,
} = {}) {
  try {
    const config = JSON.parse(readFileSync(join(root, 'gremlin.config.json'), 'utf8'));
    validateConfig(config);

    const runs = join(root, 'runs');
    const marker = join(runs, '.active-shift');
    const current = currentShift(marker, runs, alive, now);
    const decision = decide({ ...current, now, config });

    if (decision.action === 'skip') return 0;
    if (decision.action === 'stop') {
      console.error(`Shift ${current.state.id} reached the restart limit`);
      return 1;
    }

    mkdirSync(runs, { recursive: true });
    save(marker, decision.state);
    return launch(root, decision.id, spawn);
  } catch (error) {
    console.error(
      'Nightly failed. Check gremlin.config.json, the shift marker and worker permissions.',
      error.code ?? '',
    );
    return 1;
  }
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) process.exitCode = runNightly();
