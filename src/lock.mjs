import { processAlive } from './night.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { linkSync, lstatSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function canonical(path) {
  const resolved = realpathSync(path);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function readRecord(path) {
  if (!lstatSync(path).isFile()) throw new Error('Invalid target lock');
  let record;
  try {
    record = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Error('Unreadable or malformed target lock');
  }
  if (
    !record ||
    !Number.isSafeInteger(record.pid) ||
    record.pid < 1 ||
    record.pid > 2147483647 ||
    typeof record.token !== 'string' ||
    !/^[0-9a-f-]{36}$/i.test(record.token)
  ) {
    throw new Error('Malformed target lock');
  }
  return record;
}

function withGuard(path, action) {
  const guard = `${path}.recovery`;
  const token = randomUUID();
  writeFileSync(guard, token, { flag: 'wx', mode: 0o600 });
  try {
    return action();
  } finally {
    if (readFileSync(guard, 'utf8') === token) unlinkSync(guard);
  }
}

function clearStale(path) {
  let existing;
  try {
    existing = readRecord(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (processAlive(existing.pid)) throw new Error('Target already locked');
  const current = readRecord(path);
  if (current.token !== existing.token || current.pid !== existing.pid)
    throw new Error('Target lock changed during recovery');
  unlinkSync(path);
}

export function lockTarget(runs, target) {
  const root = canonical(runs);
  const key = createHash('sha256').update(canonical(target)).digest('hex');
  const path = join(root, `.target-${key}.lock`);
  const record = { pid: process.pid, token: randomUUID() };
  const temporary = join(root, `.target-${key}.${record.token}.tmp`);

  writeFileSync(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
  try {
    try {
      linkSync(temporary, path);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      withGuard(path, () => clearStale(path));
      linkSync(temporary, path);
    }
  } finally {
    unlinkSync(temporary);
  }

  return () => {
    // Reclaimers refuse a live owner, so the owner can release without racing a guard.
    if (readRecord(path).token === record.token) unlinkSync(path);
  };
}
