import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makePermit, approvalText, authorize, assertAllowed, repo } from '../src/permit.mjs';
import { mergeDecision } from '../src/night-policy.mjs';
import { scanStatus, scanTitle } from '../src/night-scan.mjs';

const head = 'a'.repeat(40);
const base = 'b'.repeat(40);
const tree = 'c'.repeat(40);
const previewSha = 'd'.repeat(40);
const now = 1_700_000_000_000;

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'overnight-policy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function approved(t, mode = 'merge') {
  const dir = temporary(t);
  const permit = makePermit({ now, revision: base, target: dir, mode });
  authorize(dir, permit, approvalText(permit));
  return { dir, permit };
}

function evidence(permit) {
  return {
    permit,
    now: now + 1000,
    head,
    base,
    tree,
    pr: {
      state: 'open',
      draft: false,
      mergeable: true,
      mergeable_state: 'clean',
      merge_commit_sha: previewSha,
      head: { repo: permit.repo, ref: permit.branch, sha: head },
      base: { repo: permit.repo, ref: permit.base, sha: base },
    },
    preview: {
      sha: previewSha,
      tree: { sha: tree },
      parents: [{ sha: base }, { sha: head }],
    },
    checks: {
      total_count: 1,
      check_runs: [{ head_sha: head, status: 'completed', conclusion: 'success' }],
    },
    reviews: [{ state: 'APPROVED' }],
    statuses: { total_count: 1, statuses: [{ state: 'success' }] },
    scan: { status: 'completed', conclusion: 'success', head, base, tree },
    gate: 'OK',
  };
}

test('approval is required up front and limits actions by mode', (t) => {
  const dir = temporary(t);
  const permit = makePermit({ now, revision: base, target: dir, mode: 'draft' });
  assert.throws(() => assertAllowed(dir, permit, 'publish', now + 1));
  assert.throws(() => authorize(dir, permit, 'yes'), /Approval required/);
  authorize(dir, permit, approvalText(permit));
  assert.equal(assertAllowed(dir, permit, 'publish', now + 1), true);
  assert.throws(() => assertAllowed(dir, permit, 'merge', now + 1), /Merge not authorized/);
});

test('STOP and expiry revoke authorization', (t) => {
  const { dir, permit } = approved(t);
  assert.equal(assertAllowed(dir, permit, 'merge', now + 1), true);
  writeFileSync(join(dir, permit.id, 'STOP'), '');
  assert.throws(() => assertAllowed(dir, permit, 'merge', now + 1), /Permit inactive/);
  assert.throws(() => assertAllowed(dir, permit, 'local', permit.deadline), /Permit inactive/);
});

test('merge requires active authority and matching PR identity', (t) => {
  const { permit } = approved(t);
  const input = evidence(permit);
  assert.equal(mergeDecision(input).action, 'merge');
  assert.equal(mergeDecision({ ...input, now: permit.deadline }).action, 'hold');
  assert.equal(
    mergeDecision({
      ...input,
      permit: { ...permit, mode: 'draft' },
    }).action,
    'hold',
  );
  assert.equal(
    mergeDecision({
      ...input,
      pr: { ...input.pr, head: { ...input.pr.head, repo: 'other/repo' } },
    }).action,
    'hold',
  );
});

test('changed base and merge conflicts require a refresh', (t) => {
  const input = evidence(approved(t).permit);
  assert.equal(
    mergeDecision({
      ...input,
      pr: { ...input.pr, base: { ...input.pr.base, sha: head } },
    }).action,
    'refresh',
  );
  assert.equal(
    mergeDecision({
      ...input,
      pr: { ...input.pr, mergeable: false },
    }).action,
    'refresh',
  );
});

test('missing or stale verification cannot authorize a merge', (t) => {
  const input = evidence(approved(t).permit);
  assert.equal(mergeDecision({ ...input, scan: null }).action, 'wait');
  assert.equal(
    mergeDecision({
      ...input,
      scan: { ...input.scan, head: base },
    }).action,
    'wait',
  );
  assert.equal(
    mergeDecision({
      ...input,
      checks: { total_count: 2, check_runs: input.checks.check_runs },
    }).action,
    'wait',
  );
  assert.equal(
    mergeDecision({
      ...input,
      preview: { ...input.preview, tree: { sha: head } },
    }).action,
    'wait',
  );
});

test('CI and hosted verification failures hold the merge', (t) => {
  const input = evidence(approved(t).permit);
  assert.equal(
    mergeDecision({
      ...input,
      checks: {
        total_count: 1,
        check_runs: [{ head_sha: head, status: 'completed', conclusion: 'failure' }],
      },
    }).action,
    'hold',
  );
  assert.equal(
    mergeDecision({
      ...input,
      statuses: { total_count: 1, statuses: [{ state: 'error' }] },
    }).action,
    'hold',
  );
  assert.equal(mergeDecision({ ...input, gate: 'ERROR' }).action, 'hold');
});

test('verified draft is ready and promotion requires an exact preview', (t) => {
  const input = evidence(approved(t).permit);
  assert.equal(
    mergeDecision({
      ...input,
      pr: { ...input.pr, draft: true },
    }).action,
    'ready',
  );
  assert.equal(
    mergeDecision({
      ...input,
      preview: { ...input.preview, parents: [{ sha: base }, { sha: base }] },
    }).action,
    'wait',
  );
  assert.equal(mergeDecision(input).action, 'merge');
});

test('recorded merge prevents publishing and merging again', (t) => {
  const { dir, permit } = approved(t);
  writeFileSync(join(dir, permit.id, 'merged.json'), '{}');
  assert.throws(() => assertAllowed(dir, permit, 'merge', now + 1), /Merge already recorded/);
  assert.throws(() => assertAllowed(dir, permit, 'publish', now + 1), /Merge already recorded/);
});

test('scan dispatch is idempotent and a failed run gets one retry', async (t) => {
  const dir = temporary(t);
  const inputs = { head, base, tree, pull: '42' };
  const calls = [];
  const events = [];
  let clock = now;
  let run;
  const api = async (path, method = 'GET', body) => {
    calls.push({ path, method, body });
    if (path.includes('/runs?')) return { workflow_runs: run ? [run] : [] };
    if (path.startsWith('control/contents/')) return { sha: 'workflow-hash' };
    return {};
  };
  const ctx = {
    api,
    dir,
    now: () => clock,
    log: (...event) => events.push(event),
    permit: { repo },
    workflowHash: 'workflow-hash',
  };
  assert.equal((await scanStatus(ctx, inputs)).status, 'queued');
  assert.equal((await scanStatus(ctx, inputs)).status, 'queued');
  assert.equal(calls.filter((call) => call.path.endsWith('/dispatches')).length, 1);
  run = {
    id: 7,
    display_title: scanTitle(inputs),
    event: 'workflow_dispatch',
    head_branch: 'main',
    actor: { login: repo.split('/')[0] },
    head_sha: head,
    status: 'completed',
    conclusion: 'failure',
    html_url: 'https://example.invalid/run/7',
  };
  assert.equal((await scanStatus(ctx, inputs)).status, 'queued');
  assert.equal((await scanStatus(ctx, inputs)).conclusion, 'failure');
  assert.equal(calls.filter((call) => call.path.endsWith('/rerun')).length, 1);
  assert.equal(events.filter(([name]) => name === 'retry_scan').length, 1);
  const saved = JSON.parse(readFileSync(join(dir, `scan-${head}-42.json`), 'utf8'));
  assert.equal(saved.reruns, 1);
});

test('requested changes, pending checks, and an incomplete review page block merging', (t) => {
  const input = evidence(approved(t).permit);
  assert.equal(mergeDecision({ ...input, reviews: [{ state: 'CHANGES_REQUESTED' }] }).action, 'hold');
  assert.equal(mergeDecision({ ...input, reviews: Array(100).fill({ state: 'APPROVED' }) }).action, 'wait');
  input.checks.check_runs[0].status = 'in_progress';
  assert.equal(mergeDecision(input).action, 'wait');
  input.checks.check_runs[0].head_sha = base;
  assert.equal(mergeDecision(input).action, 'hold');
});
test('a stale workflow or unacknowledged dispatch cannot generate unbounded scans', async (t) => {
  const inputs = { head, base, tree, pull: '9' };
  const ctx = { ...approved(t), now: () => now, log: () => {}, workflowHash: 'expected' };
  ctx.api = async (path) =>
    path.startsWith('control/')
      ? { sha: 'wrong' }
      : {
          workflow_runs: [
            {
              event: 'workflow_dispatch',
              head_branch: 'main',
              actor: { login: repo.split('/')[0] },
              display_title: scanTitle(inputs),
            },
          ],
        };
  await assert.rejects(scanStatus(ctx, inputs), /workflow changed/);
  ctx.api = async () => ({ workflow_runs: [] });
  await scanStatus(ctx, inputs);
  ctx.now = () => now + 400000;
  await scanStatus(ctx, inputs);
  await assert.rejects(scanStatus(ctx, inputs), /limit/);
});

test('credential helper ignores inherited executables, configuration and unrelated secrets', async () => {
  const { credentialEnvironment } = await import('../src/night-access.mjs');
  const { installedGit } = await import('../studio/viewer.mjs');
  const binary = installedGit(false, undefined, (path) => path === '/usr/bin/git');
  assert.equal(binary, '/usr/bin/git');
  assert.throws(() => installedGit(false, undefined, () => false), /No trusted/);
  const env = credentialEnvironment(binary, {
    PATH: 'untrusted',
    Path: 'untrusted',
    HOME: 'home',
    GIT_CONFIG: 'untrusted',
    SONAR_TOKEN: 'private',
  });
  assert.doesNotMatch(env.PATH, /untrusted/);
  assert.equal(env.Path, undefined);
  assert.equal(env.HOME, 'home');
  assert.equal(env.SONAR_TOKEN, undefined);
  assert.equal(env.GIT_CONFIG, undefined);
  assert.equal(env.GCM_INTERACTIVE, 'Never');
});

test('only a named local directory with a matching permit may start a worker', async (t) => {
  const { inspectPermit } = await import('../src/permit.mjs');
  const { dir, permit } = approved(t);
  assert.throws(() => inspectPermit(dir, '../' + permit.id), /Invalid runs/);
  const path = 'overnight-0000000000000000';
  writeFileSync(join(dir, path), 'untrusted');
  assert.throws(() => inspectPermit(dir, path), /unsafe/);
  assert.deepEqual(inspectPermit(dir, permit.id), permit);
});
