import { join, resolve } from 'node:path';
import { existsSync, readFileSync, writeFileSync, openSync, closeSync, renameSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { load, save, journal } from './journal.mjs';
import { lockTarget } from './lock.mjs';
import { processAlive } from './night.mjs';
import { github } from './night-access.mjs';
import { assertAllowed, inspectPermit } from './permit.mjs';
import { selectCandidate } from './night-candidate.mjs';
import { advanceRemote } from './night-live.mjs';
import { renderMorning } from './morning.mjs';

export function writeMorning(ctx, status) {
  const { permit, dir, runs } = ctx;
  const work = join(runs, permit.id + '-work');
  const r = load(join(work, 'report.json'));
  const get = (name) => load(join(dir, name + '.json'));
  const counts = {};
  for (const row of r?.rows ?? []) counts[row.status] = (counts[row.status] ?? 0) + 1;
  const published = get('published'),
    merged = get('merged');
  const key = merged ? 'scan-' + merged.head + '-0' : 'scan-' + published?.head + '-' + published?.number;
  const candidate = get('candidate');
  const events = ctx
    .read()
    .slice(-12)
    .map((e) => ({
      at: Date.parse(e.at),
      kind: e.kind,
      message: e.reason ?? e.file ?? e.head ?? e.message ?? '',
    }));
  const view = {
    id: permit.id,
    mode: permit.mode,
    started: permit.started,
    deadline: permit.deadline,
    now: ctx.now(),
    phase: status.action,
    reason: status.reason,
    processed: r?.rows?.length ?? 0,
    queued: r?.queued ?? 104,
    counts,
    followUp: load(join(work, 'follow-up', 'summary.json'))?.counts,
    proposed: get('repairs')?.proposed ?? 0,
    candidate: candidate
      ? {
          file: candidate.file,
          kind: candidate.kind,
          count: candidate.count,
          before: candidate.before,
          verdict: candidate.verdict,
        }
      : null,
    published,
    merged,
    confirmed: get('confirmed'),
    scan: get(key),
    events,
  };
  save(join(dir, 'morning.json'), view);
  writeFileSync(join(dir, 'morning.tmp'), renderMorning(view));
  renameSync(join(dir, 'morning.tmp'), join(dir, 'morning.html'));
  return view;
}

function launch(dir, id) {
  const out = openSync(join(dir, 'worker.log'), 'a');
  const err = openSync(join(dir, 'worker-error.log'), 'a');
  try {
    const worker = spawn(process.execPath, ['--env-file-if-exists=.env', 'scripts/night-work.mjs', id], {
      windowsHide: true,
      stdio: ['ignore', out, err],
    });
    worker.on('error', () => console.error('Could not start the local worker.'));
    worker.unref();
    return worker.pid;
  } finally {
    closeSync(out);
    closeSync(err);
  }
}

export function ensureWorker(ctx, start = launch, alive = processAlive) {
  const { dir, permit, now, log } = ctx;
  if (existsSync(join(dir, 'worker-done.json'))) return 'finished';
  const path = join(dir, 'worker.json');
  const first = join(dir, 'initial.pid');
  const state = load(path, { pid: existsSync(first) ? Number(readFileSync(first, 'utf8')) : 0, starts: 0 });
  if (state.pid && alive(state.pid)) return 'running';
  if (state.starts >= 6) return 'blocked';
  if (state.next > now()) return 'backoff';
  const next = now() + Math.min(900000, 60000 * 2 ** state.starts);
  save(path, { next, starts: state.starts + 1 });
  const pid = start(dir, permit.id);
  save(path, { pid, next, starts: state.starts + 1 });
  log('worker_started', { message: 'Launch ' + (state.starts + 1) });
  return 'running';
}

export async function cycle(ctx) {
  const { dir, permit, now, runs } = ctx;
  assertAllowed(runs, permit, 'local', now());
  const worker = (ctx.ensure ?? ensureWorker)(ctx);
  const terminal = load(join(dir, 'outcome.json'));
  if (terminal) return terminal;
  const candidate = await (ctx.select ?? selectCandidate)(ctx);
  if (!candidate) {
    if (worker === 'finished')
      return { action: 'complete', reason: 'No eligible change passed every check. No merge was made.' };
    if (worker === 'blocked')
      return { action: 'hold', reason: 'Worker restart budget exhausted. Inspect the last local log.' };
    return {
      action: 'working',
      reason: worker === 'backoff' ? 'Waiting to resume a checkpoint.' : 'Scanning for a verified change.',
    };
  }
  return (ctx.advance ?? advanceRemote)(ctx, candidate);
}

function safeReason(err) {
  const message = String(err?.message);
  if (
    /^(Unresolved conflict|Subject changed|Overlapping source change|Unexpected branch change|Repeated changes|Permit inactive|GitHub (GET|POST|PUT|PATCH) HTTP \d{3})/.test(
      message,
    )
  )
    return message.slice(0, 100);
  return 'A step failed. Check local worker logs and saved evidence.';
}

export async function step(ctx) {
  const { dir, now, log } = ctx;
  const file = join(dir, 'progress.json');
  const last = load(file, {});
  if (last.retryAt > now()) return last;
  let result;
  try {
    result = await cycle(ctx);
  } catch (err) {
    const failures = (last.failures ?? 0) + 1;
    const retryAt = now() + Math.min(900000, 60000 * 2 ** (failures - 1));
    const reason = safeReason(err);
    result = { action: 'retry', reason, failures, retryAt };
    if (failures >= 6 || /^(Subject changed|Overlapping|Unexpected branch)/.test(reason))
      result = { action: 'hold', reason };
  }
  if (['complete', 'hold'].includes(result.action)) save(join(dir, 'outcome.json'), result);
  if (last.action !== result.action || last.reason !== result.reason || result.failures)
    log('decision', result);
  save(file, result);
  return result;
}

export async function superviseNight(
  id,
  { runs = resolve('runs'), now = Date.now, delay = sleep, connect = github, ...options } = {},
) {
  const permit = inspectPermit(runs, id);
  const dir = join(runs, id);
  const release = lockTarget(runs, dir);
  try {
    const ctx = { permit, runs, dir, now, ...journal(dir), ...options };
    ctx.api = permit.mode === 'local' ? null : connect(ctx);
    let status = load(join(dir, 'progress.json'), {
      action: 'starting',
      reason: 'Starting overnight checks.',
    });
    writeMorning(ctx, status);
    while (now() < permit.deadline && !existsSync(join(dir, 'STOP'))) {
      status = await step(ctx);
      writeMorning(ctx, status);
      const interval = existsSync(join(dir, 'outcome.json')) ? 120000 : 30000;
      await delay(Math.max(0, Math.min(interval, permit.deadline - now())));
    }
    const stopped = existsSync(join(dir, 'STOP'));
    const reason = stopped ? 'Stopped by the user.' : status.reason;
    ctx.log(stopped ? 'stopped' : 'deadline', { reason });
    return writeMorning(ctx, { action: stopped ? 'stopped' : 'finished', reason });
  } finally {
    release();
  }
}
