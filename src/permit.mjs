import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, lstatSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

export const repo = 'Dinesh-Sharma2004/simple-statistics';
export const project = repo.replace('/', '_');
export const crew = 'Dinesh-Sharma2004/GremlinCrew';

const modes = new Set(['local', 'draft', 'merge']);
const sha = /^[0-9a-f]{40}$/i;
const permitId = /^overnight-[0-9a-f]{16}$/;

function valid(permit) {
  if (!permit || typeof permit !== 'object' || Array.isArray(permit)) return false;
  const { id, base, revision, target, mode, started, deadline, maxMerges, branch } = permit;
  const hours = (deadline - started) / 3_600_000;
  return (
    permitId.test(id) &&
    permit.repo === repo &&
    permit.project === project &&
    base === 'main' &&
    sha.test(revision) &&
    typeof target === 'string' &&
    isAbsolute(target) &&
    modes.has(mode) &&
    Number.isFinite(started) &&
    Number.isFinite(deadline) &&
    hours > 0 &&
    hours <= 8 &&
    maxMerges === (mode === 'merge' ? 1 : 0) &&
    branch === `gremlin/${id}`
  );
}

function directory(runs, id) {
  if (typeof runs !== 'string' || !isAbsolute(runs) || !permitId.test(id))
    throw new Error('Invalid runs path or permit ID');
  return join(runs, id);
}

function read(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function makePermit({ now, revision, target, hours = 8, mode = 'local' }) {
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(hours) ||
    hours <= 0 ||
    hours > 8 ||
    !modes.has(mode) ||
    typeof revision !== 'string' ||
    !sha.test(revision) ||
    typeof target !== 'string' ||
    !isAbsolute(target)
  )
    throw new Error('Invalid permit parameters');
  const id = `overnight-${randomBytes(8).toString('hex')}`;
  return {
    id,
    repo,
    project,
    base: 'main',
    revision,
    target,
    mode,
    started: now,
    deadline: now + hours * 3_600_000,
    maxMerges: mode === 'merge' ? 1 : 0,
    branch: `gremlin/${id}`,
  };
}

export function approvalText(permit) {
  if (!valid(permit)) throw new Error('Invalid permit');
  const hours = (permit.deadline - permit.started) / 3_600_000;
  return `Authorize ${permit.mode} for ${repo} for ${hours} hours, maxMerges ${permit.maxMerges}.`;
}

export function authorize(runs, permit, answer) {
  if (!valid(permit) || answer !== approvalText(permit)) throw new Error('Approval required');
  const dir = directory(runs, permit.id);
  mkdirSync(dir, { recursive: false });
  writeFileSync(join(dir, 'approval.json'), JSON.stringify({ permit, answer }) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  writeFileSync(
    join(dir, 'state.json'),
    JSON.stringify({
      id: permit.id,
      repo,
      project,
      revision: permit.revision,
      target: permit.target,
      started: permit.started,
      deadline: permit.deadline,
      mode: permit.mode,
      merges: 0,
    }) + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  return permit;
}

export function inspectPermit(runs, id) {
  directory(runs, id);
  const entry = readdirSync(runs, { withFileTypes: true }).find(
    (item) => item.name === id && item.isDirectory(),
  );
  if (!entry) throw Error('Unknown or unsafe approval directory');
  const dir = join(runs, entry.name);
  for (const name of ['approval.json', 'state.json']) {
    if (!lstatSync(join(dir, name)).isFile()) throw Error('Invalid approval file');
  }
  const approval = read(join(dir, 'approval.json'));
  const permit = approval?.permit;
  const state = read(join(dir, 'state.json'));
  if (
    !valid(permit) ||
    permit.id !== id ||
    approval.answer !== approvalText(permit) ||
    state.id !== id ||
    state.repo !== repo ||
    state.project !== project ||
    state.mode !== permit.mode ||
    state.started !== permit.started ||
    state.deadline !== permit.deadline ||
    state.revision !== permit.revision ||
    state.target !== permit.target ||
    !Number.isSafeInteger(state.merges) ||
    state.merges < 0 ||
    state.merges > permit.maxMerges
  )
    throw new Error('Invalid permit state');
  return permit;
}

export function assertAllowed(runs, permit, action, now) {
  if (!valid(permit) || !['local', 'publish', 'merge', 'scan'].includes(action) || !Number.isFinite(now))
    throw new Error('Invalid authorization request');
  const stored = inspectPermit(runs, permit.id);
  if (JSON.stringify(stored) !== JSON.stringify(permit)) throw new Error('Permit differs from approval');
  const dir = directory(runs, permit.id);
  if (now < permit.started || now >= permit.deadline || existsSync(join(dir, 'STOP')))
    throw new Error('Permit inactive');
  if (['publish', 'merge'].includes(action) && existsSync(join(dir, 'merged.json')))
    throw new Error('Merge already recorded');
  if (action !== 'local' && permit.mode === 'local') throw new Error('Publishing not authorized');
  if (
    action === 'merge' &&
    (permit.mode !== 'merge' || read(join(dir, 'state.json')).merges >= permit.maxMerges)
  )
    throw new Error('Merge not authorized');
  return true;
}
