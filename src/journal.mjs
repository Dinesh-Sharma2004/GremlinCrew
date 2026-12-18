import { appendFileSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

function readText(file, fallback) {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

export function load(file, fallback = null) {
  const value = readText(file, null);
  return value === null ? fallback : JSON.parse(value);
}

export function save(file, data) {
  writeFileSync(file + '.tmp', JSON.stringify(data, null, 2) + '\n', { flush: true });
  renameSync(file + '.tmp', file);
}

function recoverTail(file) {
  const raw = readText(file, '');
  if (!raw || raw.endsWith('\n')) return;
  const start = raw.lastIndexOf('\n') + 1;
  try {
    JSON.parse(raw.slice(start));
  } catch {
    // Keep the uncommitted bytes for inspection. Do not discard or rewrite committed events.
    writeFileSync(file + '.partial-' + Date.now(), raw.slice(start));
    writeFileSync(file + '.tmp', raw.slice(0, start), { flush: true });
    renameSync(file + '.tmp', file);
    return;
  }
  appendFileSync(file, '\n', { flush: true });
}

export function journal(dir) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'events.jsonl');
  const state = join(dir, 'checkpoint.json');
  recoverTail(file);
  function log(kind, details = {}) {
    const at = new Date().toISOString();
    appendFileSync(file, JSON.stringify({ at, kind, ...details }) + '\n', { flush: true });
    console.log(at, kind, JSON.stringify(details));
  }
  function onEvent(event) {
    if (event.kind !== 'workflow.checkpointed') return;
    const cp = event.checkpoint;
    save(state, cp);
    log('checkpoint', {
      run: event.workflowRunId,
      phase: cp.phase,
      step: cp.superstep,
      next: cp.nextNodeIds,
      completed: cp.completedNodeIds,
    });
  }
  return {
    log,
    onEvent,
    checkpoint: () => load(state),
    read: () =>
      readText(file, '')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  };
}
