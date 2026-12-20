import { prBody } from '../src/pr-body.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publisher, recheck, scoutMetrics, verifiedGate } from '../src/remote.mjs';
const check = {
  head_sha: 'head',
  app: { id: 12526, owner: { login: 'SonarSource' }, slug: 'sonarcloud' },
  name: 'SonarQube Cloud Code Analysis',
  status: 'completed',
  conclusion: 'success',
};
test('Only the SonarCloud app on the exact head and its matching gate can pass', () => {
  assert.equal(verifiedGate([check], 'head', 'OK'), 'OK');
  for (const change of [
    { head_sha: 'stale' },
    { app: { slug: 'fake' } },
    { conclusion: 'neutral' },
    { status: 'in_progress' },
  ]) {
    assert.equal(verifiedGate([{ ...check, ...change }], 'head', 'OK'), 'pending');
  }
  assert.equal(verifiedGate([check], 'head', 'ERROR'), 'pending');
});
test('The current SonarQube Cloud app identity matches a real analysis on the pinned head', () => {
  const current = {
    ...check,
    name: 'SonarCloud Code Analysis',
    app: { ...check.app, slug: 'sonarqubecloud' },
  };
  assert.equal(verifiedGate([current], 'head', 'OK'), 'OK');
  assert.equal(verifiedGate([{ ...current, conclusion: 'failure' }], 'head', 'ERROR'), 'ERROR');
  for (const change of [
    { app: { ...current.app, id: 555 } },
    { app: { ...current.app, owner: { login: 'unrelated' } } },
    { app: { ...current.app, slug: 'anotherapp' } },
    { app: { slug: 'sonarqubecloud' } },
    { app: { slug: 'sonarcloud' } },
    { name: 'SonarQube gate' },
    { head_sha: 'other' },
    { app: null },
  ])
    assert.equal(verifiedGate([{ ...current, ...change }], 'head', 'OK'), 'pending');
});
test('Scout paginates and preserves missing coverage', async () => {
  const result = await scoutMetrics('demo', async (route, { p }) =>
    route === 'issues/search'
      ? { issues: [{ component: 'demo:src/x.js', rule: 'foo', line: 2 }] }
      : {
          paging: { total: 2 },
          components: [
            { path: 'src/' + p + '.js', measures: p === 1 ? [{ metric: 'coverage', value: '0' }] : [] },
          ],
        },
  );
  assert.equal(result.coverage['src/1.js'], 0);
  assert.equal(result.coverage['src/2.js'], undefined);
  assert.equal(result.issues[0].file, 'src/x.js');
});
const config = { repo: 'org/test', project: 'demo', base: 'main', revision: 'rev' };
const row = {
  path: 'test/gremlin-x-111111.test.js',
  branch: 'branch',
  tree: 'tree',
  clean: true,
  passes: 3,
  verdict: { reason: null, gains: [1], oldScore: 78.5714, newScore: 92.8571 },
  file: 'src/x.js',
  code: 'code',
  attempt: 0,
};
function fake({ ok = true, stale = false, existing = false } = {}) {
  const calls = [];
  const pr = {
    number: 11,
    node_id: 'id',
    html_url: 'https://github.com/org/test/pull/11',
    head: { repo: { full_name: 'org/test' }, sha: 'head' },
    base: { sha: 'rev' },
    state: 'open',
    draft: true,
  };
  const github = async (route, method, body) => {
    calls.push(route);
    if (route.startsWith('/pulls?')) return existing ? [pr] : [];
    if (route === '/git/ref/heads/main') return { object: { sha: 'rev' } };
    if (route === '/git/ref/heads/branch') return existing ? { object: { sha: 'head' } } : null;
    if (route === '/git/refs') return {};
    if (route === '/git/commits/rev') return { tree: { sha: 'old' } };
    if (route === '/contents/' + row.path) return { commit: { sha: 'head' } };
    if (route === '/git/commits/head') return { tree: { sha: 'tree' }, parents: [{ sha: 'rev' }] };
    if (route === '/pulls') {
      assert.equal(body.draft, true);
      assert.equal(body.body, prBody(row));
      return pr;
    }
    if (route === '/pulls/11') return pr;
    if (route === '/commits/head/check-runs')
      return {
        check_runs: [
          { ...check, head_sha: stale ? 'stale' : 'head', conclusion: ok ? 'success' : 'failure' },
        ],
      };
    if (route === '/graphql')
      return { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } };
    throw Error(route);
  };
  const api = async (route) =>
    route === 'qualitygates/project_status'
      ? { projectStatus: { status: ok ? 'OK' : 'ERROR' } }
      : { issues: [{ message: 'review', rule: 'test', line: 3 }] };
  return { calls, github, api, send: publisher(config, { github, api, polls: 1 }) };
}
test('Draft comes before review and no merge request is made', async () => {
  const { calls, send } = fake();
  const r = await send(row, () => {});
  assert.equal(r.ready, true);
  assert.ok(calls.indexOf('/pulls') < calls.indexOf('/graphql'));
  assert.equal(
    calls.some((c) => c.includes('merge')),
    false,
  );
});
test('Resume reuses branch and draft', async () => {
  const { calls, send } = fake({ existing: true });
  assert.equal((await send(row, () => {})).ready, true);
  assert.ok(!calls.includes('/git/refs') && !calls.includes('/pulls'));
});
test('Failed gates return actionable feedback without promoting', async () => {
  const { calls, send } = fake({ ok: false });
  const result = await send(row, () => {});
  assert.equal(result.gate, 'ERROR');
  assert.equal(result.issues[0].rule, 'test');
  assert.ok(!calls.includes('/graphql'));
});
test('Stale checks hold a draft', async () => {
  const { send } = fake({ stale: true });
  assert.equal((await send(row, () => {})).gate, 'pending');
});
test('Local failures cannot publish and the upstream benchmark is excluded', async () => {
  const { calls, send } = fake();
  await assert.rejects(send({ ...row, clean: false }, () => {}));
  assert.equal(calls.length, 0);
  assert.throws(() => publisher({ ...config, repo: 'simple-statistics/simple-statistics' }));
});

test('A partial GitHub response never promotes a draft', async () => {
  const f = fake();
  const gh = async (...args) => {
    const r = await f.github(...args);
    if (r?.check_runs) r.total_count = 2;
    return r;
  };
  const result = await publisher(config, { ...f, github: gh, polls: 1 })(row, () => {});
  assert.equal(result.gate, 'pending');
  assert.equal(result.ready, false);
  assert.ok(!f.calls.includes('/graphql'));
});

test('Publishing requires an explicit GraphQL promotion confirmation', async () => {
  const f = fake();
  const github = (...params) =>
    params[0] === '/graphql' ? { errors: [{ message: 'denied' }] } : f.github(...params);
  await assert.rejects(
    publisher(config, { github, api: f.api, polls: 1 })(row, () => {}),
    /promotion not confirmed/,
  );
});

test('The environment sets the poll count and sleep occurs between attempts', async () => {
  const f = fake({ stale: true });
  const saved = process.env.GREMLIN_GATE_POLLS;
  const pauses = [];
  try {
    process.env.GREMLIN_GATE_POLLS = '2';
    const result = await publisher(config, {
      github: f.github,
      api: f.api,
      sleep: async (ms) => pauses.push(ms),
    })(row, () => {});
    assert.equal(result.gate, 'pending');
    assert.equal(f.calls.filter((x) => x.endsWith('/check-runs')).length, 2);
    assert.deepEqual(pauses, [15000]);
  } finally {
    if (saved === undefined) delete process.env.GREMLIN_GATE_POLLS;
    else process.env.GREMLIN_GATE_POLLS = saved;
  }
});

test('Draft description shows verified percentages and the exact reproduction path', () => {
  const body = prBody(row);
  for (const text of [
    row.path,
    row.file,
    'no source file changes',
    '78.6% → 92.9%',
    '1 newly killed',
    'none lost',
    'suite passed 3 times',
    'draft until the SonarQube Cloud gate passes on this exact head',
    'node --test ' + row.path,
    'Stryker',
    'nothing merges automatically',
  ])
    assert.ok(body.includes(text), text);
});

function review(options = {}, transform = (_route, result) => result) {
  const f = fake(options);
  const github = async (...params) => transform(params[0], await f.github(...params));
  return { calls: f.calls, checkPR: recheck(config, { github, api: f.api }) };
}
test('Sweep promotes verified drafts exactly once and recognizes a ready PR', async () => {
  for (const draft of [true, false]) {
    const { calls, checkPR } = review({}, (route, r) => (route === '/pulls/11' ? { ...r, draft } : r));
    assert.deepEqual(await checkPR(11, 'tree'), { gate: 'OK', ready: true });
    assert.equal(calls.filter((x) => x === '/graphql').length, Number(draft));
  }
});
test('Sweep leaves closed, failed, stale, malformed and incomplete checks alone', async () => {
  for (const [options, patch, gate] of [
    [{}, { state: 'closed' }, 'closed'],
    [{ ok: false }, null, 'ERROR'],
    [{ stale: true }, null, 'pending'],
    [{}, null, 'pending'],
    [{}, { count: 2 }, 'pending'],
  ]) {
    const { calls, checkPR } = review(options, (route, result) => {
      if (patch?.state && route === '/pulls/11') return { ...result, ...patch };
      if (result.check_runs && !Object.keys(options).length)
        return patch ? { ...result, total_count: patch.count } : {};
      return result;
    });
    assert.deepEqual(await checkPR(11, 'tree'), { gate, ready: false });
    assert.ok(!calls.includes('/graphql'));
  }
});
test('Sweep fails closed on missing identities, moved base, tree mismatch, and a mid-check push', async () => {
  for (const [patch, expected] of [
    [{ head: null }, /Missing/],
    [{ base: { sha: 'different' } }, /base changed/],
  ]) {
    const f = review({}, (route, result) => (route === '/pulls/11' ? { ...result, ...patch } : result));
    await assert.rejects(f.checkPR(11, 'tree'), expected);
    assert.ok(!f.calls.includes('/graphql'));
  }
  await assert.rejects(review().checkPR(11, 'unreviewed'), /tree differs/);
  let reads = 0;
  const f = review({}, (route, result) =>
    route === '/pulls/11' && ++reads === 2 ? { ...result, head: { sha: 'new' } } : result,
  );
  await assert.rejects(f.checkPR(11, 'tree'), /changed during/);
  assert.ok(!f.calls.includes('/graphql'));
});

test('The draft discloses recorded behavior only for characterization tests', () => {
  const message =
    "characterization: expected values are the original's current outputs, review for correctness";
  assert.ok(!prBody(row).includes(message));
  assert.ok(prBody({ ...row, characterize: true }).includes(message));
});

test('Benchmark metrics must be from a stable Sonar analysis on the target commit', async () => {
  const api = (revision, move = false) => {
    let reads = 0;
    return async (route) => {
      if (route === 'project_analyses/search')
        return { analyses: [{ revision, key: move ? String(++reads) : 'unchanged' }] };
      return { components: [], issues: [] };
    };
  };
  await assert.rejects(scoutMetrics('benchmark', api('other'), 'pin'), /target revision/);
  await assert.rejects(scoutMetrics('benchmark', api('pin', true), 'pin'), /changed/);
  const data = await scoutMetrics('benchmark', api('pin'), 'pin');
  assert.equal(data.issues.length, 0);
});
