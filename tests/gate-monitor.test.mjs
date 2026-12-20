import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmedAnalysis } from '../src/analysis-match.mjs';
import { recheck } from '../src/remote.mjs';
import { revisitGates } from '../src/cli.mjs';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = 'org/target',
  project = 'org_target';
const sha = 'a'.repeat(40),
  base = 'b'.repeat(40);
const pr = {
  draft: false,
  number: 7,
  state: 'open',
  html_url: 'https://github.com/org/target/pull/7',
  head: { sha, ref: 'review', repo: { full_name: repo } },
  base: { sha: base, ref: 'main', repo: { full_name: repo } },
};
const record = {
  branch: 'review',
  commit: { sha },
  base: 'main',
  url: pr.html_url,
  key: '7',
  status: { qualityGateStatus: 'OK' },
  analysisDate: '2026-12-20T11:00:01Z',
};
function sonar(records = [record], status = 'OK') {
  return async (path) =>
    path === 'project_pull_requests/list' ? { pullRequests: records } : { projectStatus: { status } };
}

test('Only the stable matching SonarCloud record verifies a non-draft without an app check', async () => {
  const check = (api, ref = pr) => confirmedAnalysis(api, project, repo, ref);
  assert.equal(await check(sonar()), 'OK');
  assert.equal(await check(sonar([{ ...record, status: { qualityGateStatus: 'ERROR' } }], 'ERROR')), 'ERROR');
  for (const patch of [
    { draft: true },
    { state: 'closed' },
    { head: null },
    { base: {} },
    { number: 0 },
    { html_url: 'other' },
  ]) {
    assert.equal(await check(sonar(), { ...pr, ...patch }), null);
  }
  for (const patch of [
    { commit: { sha: base } },
    { branch: 'other' },
    { base: 'other' },
    { analysisDate: null },
    { key: '8' },
    { url: 'other' },
    { status: { qualityGateStatus: 'NONE' } },
  ]) {
    assert.equal(await check(sonar([{ ...record, ...patch }])), null);
  }
  assert.equal(await check(sonar([record, record])), null);
  assert.equal(await check(sonar([record], 'ERROR')), null);
  let visits = 0;
  assert.equal(
    await check(async (path) =>
      path === 'project_pull_requests/list'
        ? { pullRequests: [{ ...record, analysisDate: 'date' + visits++ }] }
        : { projectStatus: { status: 'OK' } },
    ),
    null,
  );
});

test('An empty complete check page permits read-only verification. Missing GitHub app never auto-promotes a draft', async () => {
  const make = (page, refs = [pr, pr]) => {
    let n = 0;
    const github = async (path, method = 'GET') => {
      assert.equal(method, 'GET');
      if (path === '/pulls/7') return refs[n++];
      if (path === '/git/commits/' + sha) return { tree: { sha: 'tree' } };
      if (path === '/commits/' + sha + '/check-runs') return page;
      assert.fail('unexpected route');
    };
    return recheck({ repo, project, revision: base }, { github, api: sonar() })(7, 'tree');
  };
  const none = { total_count: 0, check_runs: [] };
  assert.deepEqual(await make(none), { gate: 'OK', ready: true });
  const draft = { ...pr, draft: true };
  assert.equal((await make(none, [draft])).ready, false);
  assert.equal((await make(none, [pr, draft])).ready, false);
  await assert.rejects(make(none, [pr, { ...pr, head: { sha: 'new' } }]), /changed/);
  for (const page of [
    { total_count: 1, check_runs: [] },
    { check_runs: [] },
    { total_count: 1, check_runs: [{ app: { id: 12526 }, name: 'SonarCloud', status: 'in_progress' }] },
  ]) {
    assert.equal((await make(page)).ready, false);
  }
});

test('Late review results are checked repeatedly until verified, then the watcher stops', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const row = { status: 'held', file: 'src/x.js', key: '1234', pr: pr.html_url, tree: 'tree' };
  mkdirSync(join(dir, row.key));
  const shift = { dir, settings: { repo }, report: { rows: [row] }, deadline: 100000 };
  let time = 0,
    checks = 0;
  const services = {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    remote: async () => ({
      recheck: () => async () => {
        checks++;
        return checks === 3 ? { gate: 'OK', ready: true } : { gate: 'pending', ready: false };
      },
    }),
  };
  await revisitGates(shift, services);
  assert.equal(checks, 3);
  assert.equal(row.status, 'ready');
  assert.equal(time, 90000);
  await revisitGates(shift, services);
  assert.equal(checks, 3);
});
