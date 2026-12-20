import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { git, initFixture } from '../src/process.mjs';
import { inspectPermit, assertAllowed, repo, crew } from '../src/permit.mjs';
import { begin } from '../src/begin-night.mjs';
import { github, preflight } from '../src/night-access.mjs';
import { advanceRemote } from '../src/night-live.mjs';
import { reapply, buildTree, publish } from '../src/night-stage.mjs';
import { selectCandidate, testCandidate, verifyCandidate } from '../src/night-candidate.mjs';
import { save, load, journal } from '../src/journal.mjs';
import { compile } from '../src/author.mjs';
import { ensureWorker, cycle, step, superviseNight } from '../src/night-supervisor.mjs';
import { renderMorning } from '../src/morning.mjs';

const head = 'a'.repeat(40),
  preview = 'b'.repeat(40),
  merged = 'c'.repeat(40);
async function local(t, mode = 'merge') {
  const runs = mkdtempSync(join(tmpdir(), 'crew-night-'));
  t.after(() => rmSync(runs, { recursive: true, force: true, maxRetries: 3 }));
  const target = join(runs, 'fixture');
  cpSync(resolve('example'), target, { recursive: true });
  initFixture(target);
  const revision = git(target, 'rev-parse', 'HEAD');
  const connect = () => async (route) =>
    ({
      user: { login: repo.split('/')[0] },
      '': { full_name: repo, permissions: { push: true }, fork: true, allow_merge_commit: true },
      'git/ref/heads/main': { object: { sha: revision } },
    })[route];
  const check = (p, api) => preflight(p, api, async () => ({ issues: [], analysis: 'analysis' }));
  const permit = await begin({
    runs,
    target,
    mode,
    check,
    connect,
    clock: () => 1000,
    ask: async (prompt) => prompt.split('\n')[0],
  });
  const dir = join(runs, permit.id);
  return { runs, dir, permit, ...journal(dir), now: () => 2000 };
}

function receipt(ctx) {
  const { revision, id } = ctx.permit;
  const file = 'src/dispatch.js';
  const key = createHash('sha256')
    .update(file + '@' + revision)
    .digest('hex')
    .slice(0, 12);
  const path = 'test/gremlin-dispatch-' + key.slice(0, 6) + '.test.js';
  const cases = [{ args: [17], expected: 'tomorrow' }];
  const row = {
    key,
    path,
    file,
    status: 'held',
    revision,
    clean: true,
    passes: 3,
    code: compile(file, cases),
    before: [{ key: 'mutation', status: 'Survived', mutator: 'EqualityOperator' }],
    after: [{ key: 'mutation', status: 'Killed', mutator: 'EqualityOperator' }],
  };
  const root = join(ctx.runs, id + '-work');
  const dir = join(root, key);
  mkdirSync(join(dir, 'work'), { recursive: true });
  save(join(dir, 'receipt.json'), row);
  save(join(dir, 'proposal-0.json'), { cases });
  save(join(root, 'report.json'), { rows: [row], queued: 104 });
  return { row, cases, revision, source: readFileSync(join(ctx.permit.target, file), 'utf8') };
}

function setupAPI(ctx, candidate) {
  const { branch, revision: base } = ctx.permit;
  const { tree } = candidate;
  const url = 'https://github.com/' + repo + '/pull/3';
  const pr = {
    number: 3,
    node_id: 'P3',
    state: 'open',
    draft: true,
    mergeable: true,
    mergeable_state: 'clean',
    merge_commit_sha: preview,
    head: { repo: { full_name: repo }, ref: branch, sha: head },
    base: { repo: { full_name: repo }, ref: 'main', sha: base },
    html_url: url,
  };
  const commit = { tree: { sha: tree }, parents: [{ sha: base }, { sha: head }] };
  let ref,
    created = false;
  const writes = [];
  const pull = {
    key: '3',
    url,
    base: 'main',
    branch,
    commit: { sha: head },
    analysisDate: 'today',
    status: { qualityGateStatus: 'OK' },
  };
  ctx.sonar = async (name) =>
    ({
      'project_pull_requests/list': { pullRequests: [pull] },
      'qualitygates/project_status': { projectStatus: { status: 'OK' } },
      'project_analyses/search': { analyses: [{ revision: merged, key: 'analysis' }] },
    })[name];
  ctx.scan = async (_, inputs) => ({ ...inputs, status: 'completed', conclusion: 'success' });
  const data = {
    ['git/commits/' + base]: { tree: { sha: 'initial' } },
    'git/trees': { sha: tree },
    'git/commits': { sha: head, tree: { sha: tree }, parents: [{ sha: base }] },
    ['git/commits/' + preview]: { sha: preview, ...commit },
    ['git/commits/' + merged]: { sha: merged, ...commit },
    ['commits/' + head + '/check-runs']: { total_count: 0, check_runs: [] },
    ['commits/' + head + '/status']: { total_count: 0, statuses: [] },
    'pulls/3/reviews': [],
    'pulls/3': pr,
    pulls: pr,
    graphql: { data: { markPullRequestReadyForReview: { pullRequest: { number: 3, isDraft: false } } } },
    'pulls/3/merge': { merged: true },
  };
  const request = async (url, { method, body }) => {
    const path = new URL(url).pathname;
    const route = path.replace('/repos/' + repo + '/', '');
    if (method !== 'GET') writes.push([path, JSON.parse(body)]);
    if (route === 'git/ref/heads/main') return Response.json({ object: { sha: pr.merged ? merged : base } });
    if (route === 'git/ref/heads/' + branch)
      return ref ? Response.json(ref) : new Response(null, { status: 404 });
    if (route === 'git/refs') {
      ref = { object: { sha: JSON.parse(body).sha } };
      return Response.json(ref);
    }
    if (route === 'pulls' && method === 'GET') return Response.json(created ? [pr] : []);
    if (route === 'pulls') created = true;
    if (path === '/graphql') {
      pr.draft = false;
      return Response.json(data.graphql);
    }
    if (route === 'pulls/3/merge')
      Object.assign(pr, { merged: true, state: 'closed', merge_commit_sha: merged });
    if (path.startsWith('/repos/' + crew + '/actions/')) return new Response(null, { status: 204 });
    assert.ok(route in data, route);
    return Response.json(data[route]);
  };
  ctx.api = github({ ...ctx, access: 'fixture', request });
  return { pr, writes, pull };
}

test('one reviewed patch survives a restart through promotion, merge and main verification', async (t) => {
  const ctx = await local(t);
  const { row, source, cases, revision } = receipt(ctx);
  const verify = (_work, _dir, stage) => (stage === 'baseline' ? 10 : 11);
  const candidate = await selectCandidate({ ...ctx, ask: async () => '["approve"]', verify });
  assert.equal(candidate.count, 11);
  assert.deepEqual(await selectCandidate(ctx), candidate);
  assert.equal(testCandidate({ ...row, code: 'changed' }, source, cases, revision), undefined);
  assert.equal(testCandidate({ ...row, passes: 2 }, source, cases, revision), undefined);
  assert.equal(testCandidate({ ...row, key: 'bad' }, source, cases, revision), undefined);
  assert.equal(buildTree(ctx, candidate, revision).tree, candidate.tree);
  assert.throws(() => buildTree(ctx, { ...candidate, tree: head }, revision), /approval tree/);
  const { pr, writes, pull } = setupAPI(ctx, candidate);
  const advance = () => advanceRemote(ctx, candidate);
  await assert.rejects(ctx.api('git/refs', 'POST', { ref: 'refs/heads/main' }), /Unexpected write/);
  assert.equal((await advance()).action, 'wait');
  const record = load(join(ctx.dir, 'published.json'));
  assert.deepEqual(await publish(ctx, candidate, revision), record);
  assert.equal(writes.filter(([route]) => route.endsWith('/pulls')).length, 1);
  const inputs = { head, base: revision, tree: candidate.tree, branch: ctx.permit.branch, pull: '3' };
  const dispatch = (inputs) =>
    ctx.api('actions/workflows/overnight-gate.yml/dispatches', 'POST', { ref: 'main', inputs });
  await assert.rejects(dispatch({ ...inputs, head: merged }), /Unexpected write/);
  await dispatch(inputs);
  await assert.rejects(ctx.api('pulls/9/merge', 'PUT', { sha: head }), /Unexpected write/);
  pull.commit.sha = merged;
  assert.equal((await advance()).action, 'wait');
  assert.ok(pr.draft);
  pull.commit.sha = head;
  assert.equal((await advance()).action, 'wait');
  assert.equal(pr.draft, false);
  assert.equal((await advance()).action, 'merged');
  assert.equal(load(join(ctx.dir, 'state.json')).merges, 1);
  assert.equal((await advance()).action, 'complete');
  assert.equal((await advance()).action, 'complete');
  assert.equal(load(join(ctx.dir, 'confirmed.json')).gate, 'OK');
  assert.equal(writes.filter(([route]) => route.endsWith('/merge')).length, 1);
  assert.throws(() => assertAllowed(ctx.runs, ctx.permit, 'merge', ctx.now()), /already recorded/);
});

test('overlapping edits stop and a test filename collision gets a fresh name', () => {
  const file = 'src/a.js',
    path = 'test/a.test.js';
  const original = new Map([[file, 'initial']]);
  const update = new Map([...original, [path, 'human']]);
  const candidate = { kind: 'test', file, changes: [{ path, text: 'content' }] };
  assert.equal(reapply(candidate, head, original, update)[0].path, 'test/a-aaaaaaaa.test.js');
  update.set('test/a-aaaaaaaa.test.js', 'other');
  assert.throws(() => reapply(candidate, head, original, update), /collision/);
  update.set(file, 'changed');
  assert.throws(() => reapply(candidate, head, original, update), /Subject changed/);
  assert.throws(
    () => reapply({ kind: 'repair', changes: [{ path: file }] }, head, original, update),
    /Overlapping/,
  );
  assert.throws(() => reapply({ changes: [{ path: '../a.js' }] }, head, original, update), /Unsupported/);
});

test('review holds and failed validations cannot advance a candidate', async (t) => {
  const ctx = await local(t, 'local');
  const { row, source, cases, revision } = receipt(ctx);
  const raw = testCandidate(row, source, cases, revision);
  assert.throws(() => verifyCandidate({ ...ctx, verify: () => 4 }, raw), /validation/);
  assert.equal(await selectCandidate({ ...ctx, ask: async () => '["hold"]' }), undefined);
  assert.equal(await selectCandidate(ctx), undefined);
  assert.equal((await advanceRemote(ctx, raw)).action, 'complete');
  assert.throws(() => assertAllowed(ctx.runs, ctx.permit, 'publish', ctx.now()), /not authorized/);
  const state = join(ctx.dir, 'state.json');
  save(state, { ...load(state), mode: 'merge' });
  assert.throws(() => inspectPermit(ctx.runs, ctx.permit.id), /Invalid permit/);
});

test('worker leases, bounded retries and safe reports survive interruption', async (t) => {
  const ctx = await local(t, 'local');
  let clock = 2000;
  ctx.now = () => clock;
  assert.equal(
    ensureWorker(ctx, () => 23),
    'running',
  );
  assert.equal(
    ensureWorker(ctx, null, (pid) => pid === 23),
    'running',
  );
  assert.equal(
    ensureWorker(ctx, null, () => false),
    'backoff',
  );
  ctx.ensure = () => 'backoff';
  ctx.select = async () => null;
  assert.equal((await cycle(ctx)).action, 'working');
  ctx.select = async () => {
    throw Error('private-value');
  };
  const failed = await step(ctx);
  assert.equal(failed.failures, 1);
  assert.deepEqual(await step(ctx), failed);
  clock = failed.retryAt;
  ctx.select = async () => null;
  ctx.ensure = () => 'finished';
  const result = await superviseNight(ctx.permit.id, {
    runs: ctx.runs,
    now: ctx.now,
    delay: async () => {
      clock = ctx.permit.deadline;
    },
    ensure: ctx.ensure,
    select: ctx.select,
  });
  assert.equal(result.phase, 'finished');
  assert.equal(load(join(ctx.dir, 'outcome.json')).action, 'complete');
  const html = renderMorning({
    ...result,
    reason: '<script>',
    published: { url: 'javascript:bad' },
    id: '../unsafe',
  });
  assert.ok(html.includes('&lt;script&gt;'));
  assert.doesNotMatch(html, /javascript:bad|private-value|href="\.\.\/\.\.\//);
  writeFileSync(join(ctx.dir, 'STOP'), 'stop');
  const stopped = await superviseNight(ctx.permit.id, { runs: ctx.runs, now: ctx.now });
  assert.equal(stopped.phase, 'stopped');
});

test('the dedicated worker skips completed repairs and cannot publish or extend its budget', async (t) => {
  const ctx = await local(t, 'local');
  const { work } = await import('../scripts/night-work.mjs');
  const { id, deadline, revision } = ctx.permit;
  const env = { GITHUB_TOKEN: 'private', GREMLIN_WEBHOOK_URL: 'private' };
  let reviews = 0;
  let calls = 0;
  const services = {
    env,
    clock: ctx.now,
    snapshot: async (_project, sha) => {
      assert.equal(sha, revision);
      return { issues: [{}] };
    },
    repair: async () => {
      reviews++;
      return { proposed: 0 };
    },
    run: async (args, options) => {
      assert.equal(options.deadline, deadline);
      assert.equal(options.now(), ctx.now());
      assert.equal(args.publish, false);
      assert.equal(args.deep, true);
      assert.equal(args.id, id + '-work');
      const path = join(ctx.runs, args.id);
      mkdirSync(path, { recursive: true });
      save(join(path, 'report.json'), { rows: [{}], revision, queued: 104 });
      calls++;
    },
  };
  await work(id, ctx.runs, services);
  await work(id, ctx.runs, services);
  assert.equal(calls, 1);
  assert.equal(reviews, 1);
  assert.equal(env.GITHUB_TOKEN, undefined);
  assert.equal(env.GREMLIN_WEBHOOK_URL, undefined);
  assert.equal(ensureWorker(ctx), 'finished');
  assert.equal(load(join(ctx.dir, 'worker-done.json')).completed, 1);
  await assert.rejects(work(id, ctx.runs, { ...services, clock: () => deadline }), /inactive/);
});

test('only a compatible changed base gets a fresh evaluation', async (t) => {
  const ctx = await local(t);
  const { permit, dir } = ctx;
  const record = {
    head,
    base: permit.revision,
    branch: permit.branch,
    node: 'node',
    number: 3,
    refreshes: 0,
  };
  const pr = {
    number: 3,
    node_id: record.node,
    state: 'open',
    head: { sha: head, ref: permit.branch, repo: { full_name: repo } },
    base: { sha: merged, repo: { full_name: repo }, ref: 'main' },
  };
  save(join(dir, 'published.json'), record);
  let refreshes = 0;
  ctx.api = async () => pr;
  ctx.publish = async (_ctx, _candidate, base, prior) => {
    assert.equal(base, merged);
    assert.deepEqual(prior, record);
    refreshes++;
  };
  assert.equal((await advanceRemote(ctx, {})).action, 'wait');
  save(join(dir, 'published.json'), { ...record, refreshes: 2 });
  assert.equal((await advanceRemote(ctx, {})).action, 'hold');
  pr.base.sha = record.base;
  pr.mergeable = false;
  assert.equal((await advanceRemote(ctx, {})).action, 'hold');
  pr.mergeable = true;
  ctx.scan = async () => ({ status: 'completed', conclusion: 'failure' });
  assert.equal((await advanceRemote(ctx, {})).action, 'hold');
  pr.head.sha = merged;
  assert.equal((await advanceRemote(ctx, {})).action, 'hold');
  assert.equal(refreshes, 1);
});

test('a later shift reuses only a verified merge and preserves the original checkout', async (t) => {
  const { verifiedTarget } = await import('../src/verified-target.mjs');
  const ctx = await local(t);
  const { target, revision, branch } = ctx.permit;
  const source = join(ctx.runs, 'next');
  cpSync(target, source, { recursive: true });
  writeFileSync(join(source, 'test', 'new.test.js'), '// example');
  git(source, 'add', 'test');
  const { commit } = await import('../src/process.mjs');
  const sha = commit(source, 'Add a new check');
  const tree = git(source, 'rev-parse', 'HEAD^{tree}');
  assert.equal(verifiedTarget(ctx.runs, target, revision), target);
  assert.throws(() => verifiedTarget(ctx.runs, target, sha, source), /outside/);
  const set = (file, value) => save(join(ctx.dir, file + '.json'), value);
  set('confirmed', { head: sha, tree, gate: 'OK', number: 3 });
  set('merged', { head: sha, tree });
  set('published', { tree, branch, base: revision, number: 3 });
  set('candidate', { tree });
  const next = verifiedTarget(ctx.runs, target, sha, source);
  assert.equal(git(next, 'rev-parse', 'HEAD'), sha);
  assert.equal(git(target, 'rev-parse', 'HEAD'), revision);
  set('candidate', { tree: head });
  assert.throws(() => verifiedTarget(ctx.runs, target, sha, source), /outside/);
});
