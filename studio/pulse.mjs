import { readFileSync, existsSync, readdirSync, writeFileSync, renameSync, utimesSync } from 'node:fs';
import { join } from 'node:path';

import { load } from '../src/journal.mjs';

const publicCommit = 'cc130a5adac67d13fe775d98739b6692aaee379a';
const roles = ['scout', 'gremlin', 'author', 'judge', 'reporter'];
const eventList = (file) => {
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8');
  return text
    .slice(0, text.lastIndexOf('\n') + 1)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
};

function isRunning(file) {
  if (!existsSync(file)) return false;
  const pid = Number(readFileSync(file, 'utf8'));
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Only project aggregate counts, agent names and filenames from the public benchmark.
// Never serialize raw events, notes, model responses, paths, keys or private checkout data.
export function pulse(root, allowed, alive = isRunning) {
  const runs = join(root, 'runs');
  const choices = [];
  for (const entry of readdirSync(runs, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[\w-]+$/.test(entry.name)) continue;
    const dir = join(runs, entry.name);
    const plan = load(join(dir, 'plan.json'));
    if (
      !plan?.settings?.deep ||
      plan.settings.revision !== publicCommit ||
      plan.settings.file ||
      plan.queue?.length < 2
    )
      continue;
    if (!plan.queue?.every((item) => allowed.has(item.file))) continue;
    choices.push({ dir, plan, active: alive(join(dir, 'running.pid')) });
  }
  const latest = choices.sort(
    (a, b) => Number(b.active) - Number(a.active) || b.plan.started - a.plan.started,
  )[0];
  if (!latest) return null;
  const { dir, plan, active } = latest;
  const events = eventList(join(dir, 'events.jsonl'));
  const last = events.at(-1);
  const finished = last?.kind === 'shift_finished';
  const files = new Map(),
    outcomes = new Map();
  for (const e of events) {
    if (e.kind === 'file_started' && allowed.has(e.file)) files.set(e.key, e.file);
    if (!files.has(e.key)) continue;
    if (e.kind === 'file_done' || e.kind === 'file_error')
      outcomes.set(e.key, e.kind === 'file_error' ? 'error' : e.status);
  }
  const current = events.findLast((e) => e.kind === 'file_started');
  const key = current?.key;
  const file =
    active && !finished && !outcomes.has(key) && files.has(key) && /^[0-9a-f]{12}$/.test(key)
      ? files.get(key)
      : null;
  const log = file ? eventList(join(dir, key, 'events.jsonl')) : [];
  const step = log.findLast((e) => e.kind === 'start' && roles.includes(e.step))?.step;
  const role = step ? step[0].toUpperCase() + step.slice(1) : null;
  const count = (status) => [...outcomes.values()].filter((s) => s === status).length;
  const at = log.at(-1)?.at ?? last?.at;
  return {
    state: finished ? 'Finished' : active ? 'Running' : 'Stopped',
    file,
    role,
    done: outcomes.size,
    queued: plan.queue.length,
    held: count('held'),
    clean: count('clean'),
    rejected: count('rejected'),
    errors: count('error'),
    at: Number.isFinite(Date.parse(at)) ? new Date(at).toISOString() : null,
  };
}

export function monitor(root, ui, allowed, untilIdle = false) {
  const path = join(ui, 'index.html');
  const manifest = join(ui, 'asset-manifest.json');
  const refresh = () => {
    const snapshot = pulse(root, allowed);
    const original = readFileSync(path, 'utf8');
    const page = original.replace(
      /<meta name="gc-progress" content="[^"]*">/,
      '<meta name="gc-progress" content="' + encodeURIComponent(JSON.stringify(snapshot)) + '">',
    );
    if (page !== original) {
      writeFileSync(path + '.tmp', page);
      renameSync(path + '.tmp', path);
      utimesSync(manifest, new Date(), new Date());
    }
    return snapshot;
  };
  const tick = () => {
    try {
      if (refresh()?.state !== 'Running' && untilIdle) clearInterval(timer);
    } catch {
      console.warn('Shift snapshot temporarily unavailable. Retrying.');
    }
  };
  const timer = setInterval(tick, 25000);
  tick();
  return () => clearInterval(timer);
}
