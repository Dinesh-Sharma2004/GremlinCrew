import { needsReview } from './pending-state.mjs';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'EPERM') return true;
    if (error.code === 'ESRCH') return false;
    throw error;
  }
}

function readLocal(path) {
  try {
    if (!lstatSync(path).isFile()) return null;
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function directories(runs) {
  try {
    if (!lstatSync(runs).isDirectory()) return [];
    return readdirSync(runs, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[a-zA-Z0-9][\w.-]*$/.test(entry.name))
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export function providerPaused(dir) {
  const raw = readLocal(join(dir, 'events.jsonl')) ?? '';
  const last = raw.trimEnd().split('\n').at(-1);
  if (!last) return false;
  try {
    return JSON.parse(last).kind === 'shift_blocked';
  } catch {
    return false;
  }
}

export function finished(dir) {
  const text = readLocal(join(dir, 'events.jsonl')) ?? '';
  return text.split(/\r?\n/).some((line) => {
    if (!line.trim()) return false;
    try {
      return JSON.parse(line)?.kind === 'shift_finished';
    } catch {
      return false;
    }
  });
}

export function locked(dir, alive) {
  const value = readLocal(join(dir, 'running.pid'))?.trim();
  if (!value || !/^[1-9]\d*$/.test(value)) return false;
  const pid = Number(value);
  return Number.isSafeInteger(pid) && pid <= 2147483647 && alive(pid);
}

function readPlan(dir) {
  const text = readLocal(join(dir, 'plan.json'));
  if (text === null) return null;
  const plan = JSON.parse(text);
  if (
    typeof plan?.settings?.target !== 'string' ||
    !isAbsolute(plan.settings.target) ||
    !Number.isFinite(plan.started) ||
    !Array.isArray(plan.queue) ||
    !plan.queue.every((row) => typeof row?.file === 'string' && row.file.length > 0)
  ) {
    throw new Error(`Invalid shift plan: ${dir}`);
  }
  return plan;
}

// Also recognize pre-upgrade workers that hold only the per-run PID.
export function checkRunningTarget(runs, target) {
  for (const id of directories(runs)) {
    const dir = join(runs, id);
    if (!locked(dir, processAlive)) continue;
    const plan = readPlan(dir);
    if (plan && resolve(plan.settings.target) === resolve(target))
      throw Error('Target already locked by ' + id);
  }
}

export function chooseShift({ runs, settings, now = Date.now(), alive = processAlive }) {
  const date = new Date(now).toISOString().slice(0, 10).replaceAll('-', '');
  const hash = createHash('sha256').update(JSON.stringify(settings)).digest('hex').slice(0, 10);
  const today = `night-${date}-${hash}`;
  const target = resolve(settings.target);
  const candidates = [];
  let invalid;
  for (const id of directories(runs)) {
    const dir = join(runs, id);
    let plan;
    try {
      plan = readPlan(dir);
    } catch (error) {
      invalid ??= error;
      continue;
    }
    if (!plan) continue;
    if (resolve(plan.settings.target) === target && locked(dir, alive)) {
      return { action: 'busy', id };
    }
    if (/^night-\d{8}-[a-f0-9]{10}$/.test(id) && isDeepStrictEqual(plan.settings, settings)) {
      candidates.push({ id, dir, started: plan.started });
    } else if (id === today) {
      invalid ??= new Error(`Conflicting shift plan: ${id}`);
    }
  }
  if (invalid) throw invalid;
  return selectCandidate(candidates, settings, now, date, today);
}

function selectCandidate(candidates, settings, now, date, today) {
  candidates.sort((a, b) => b.started - a.started || b.id.localeCompare(a.id));
  const prefix = 'night-' + date + '-';
  const budget = (settings.hours ?? Infinity) * 3600000;
  for (const { id, dir, started } of candidates) {
    if (finished(dir)) {
      if (id.startsWith(prefix) || (now < started + budget && needsReview(dir, settings)))
        return { action: 'complete', id };
    } else if (now < started + budget) {
      return { action: 'resume', id };
    }
  }
  // An expired plan owns its directory forever. A same-day replacement needs a new id.
  let id = today;
  for (let n = 1; candidates.some((row) => row.id === id); n++) {
    id =
      prefix +
      createHash('sha256')
        .update(today + '-' + n)
        .digest('hex')
        .slice(0, 10);
  }
  return { action: 'start', id };
}

function mutations(before) {
  return Array.isArray(before) ? before : [];
}

export function eligible(before) {
  const rows = mutations(before);
  return (
    rows.every((row) => ['Killed', 'Survived', 'NoCoverage'].includes(row?.status)) &&
    rows.some((row) => row.status === 'Survived' || row.status === 'NoCoverage')
  );
}

function opportunity(row) {
  if (row.status !== 'Survived') return null;
  const original = String(row.original ?? '');
  const replacement = String(row.replacement ?? '');
  const pattern = /(?<![<>=!])([<>]=?)(?![<>=])\s*(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\b/i;
  const match = original.match(pattern);
  if (!match) return null;
  const [, op, literal] = match;
  const toggle = op.length === 1 ? `${op}=` : op[0];
  const changed = replacement.match(pattern);
  if (replacement.trim() !== toggle && (!changed || changed[1] !== toggle || changed[2] !== literal))
    return null;
  return { strict: op.length === 1, endpoint: Number(literal) };
}

function priority(prior) {
  if (!prior) return [2, 0, 'New file'];
  const outcome = String(prior.status ?? '');
  const before = prior.before;
  if (!eligible(before) || outcome !== 'rejected' || prior.reason?.includes('not a callable')) {
    return [3, 0, 'Clean, held or inconclusive prior result'];
  }
  const guards = mutations(before).map(opportunity).filter(Boolean);
  const endpoints = new Set(guards.filter((g) => g.strict).map((g) => g.endpoint));
  if (guards.length > 1) {
    return endpoints.size > 1
      ? [0, guards.length, 'Rejected: distinct strict numeric guard endpoints']
      : [1, guards.length, 'Rejected: multiple surviving numeric equality toggles'];
  }
  return [1.5, guards.length, 'Conclusive unresolved mutations'];
}

export function prioritize(ranked, previous = []) {
  const prior = new Map((previous ?? []).map((row) => [row.file, row]));
  return ranked
    .map((row, index) => {
      const [tier, opportunities, reason] = priority(prior.get(row.file));
      const sonar = Array.isArray(row.issues) && row.issues.length > 0;
      const priorityReason = sonar ? `SonarQube findings · ${reason}` : reason;
      return {
        tier: sonar ? Math.min(tier, 1) : tier,
        index,
        row: { ...row, priorityReason, opportunities },
      };
    })
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map((item) => item.row);
}

export function previousResults(runs, settings) {
  const byFile = new Map();
  const shifts = directories(runs)
    .map((id) => join(runs, id))
    .map((dir) => ({ dir, plan: readPlan(dir) }))
    .filter(
      ({ plan }) =>
        plan &&
        plan.settings.target === settings.target &&
        plan.settings.revision === settings.revision &&
        !plan.settings.example,
    )
    .sort((a, b) => a.plan.started - b.plan.started);
  for (const { dir } of shifts) {
    if (!finished(dir)) continue;
    const data = readLocal(join(dir, 'report.json'));
    if (!data) continue;
    const report = JSON.parse(data);
    if (report.revision !== settings.revision) continue;
    for (const row of report.rows) byFile.set(row.file, row);
  }
  return [...byFile.values()];
}
