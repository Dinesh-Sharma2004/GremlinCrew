import { join } from 'node:path';
import { save, load } from './journal.mjs';
import { mergeDecision } from './night-policy.mjs';
import { observedAnalysis } from './analysis-match.mjs';
import { sonar } from './remote.mjs';
import { scanStatus } from './night-scan.mjs';
import { publish } from './night-stage.mjs';
import { readyQuery } from './night-access.mjs';
const note = (action, reason) => ({ action, reason });
const hold = (reason) => note('hold', reason);
const wait = (reason) => note('wait', reason);

async function markReady(api, pr) {
  const result = await api('graphql', 'POST', { query: readyQuery, variables: { id: pr.node_id } });
  const updated = result.data?.markPullRequestReadyForReview?.pullRequest;
  if (updated?.number !== pr.number || updated.isDraft !== false) throw Error('Ready state unverified');
}

async function evidence(ctx, pr, record, scan) {
  const { api, permit } = ctx;
  const { number, head } = record;
  const gate = await observedAnalysis(ctx.sonar ?? sonar, permit.project, permit.repo, pr);
  const [checks, statuses, reviews] = await Promise.all([
    api('commits/' + head + '/check-runs?per_page=100'),
    api('commits/' + head + '/status?per_page=100'),
    api('pulls/' + number + '/reviews?per_page=100'),
  ]);
  const current = await api('pulls/' + number);
  const preview = current.merge_commit_sha ? await api('git/commits/' + current.merge_commit_sha) : null;
  const decision = mergeDecision({
    ...record,
    pr: current,
    preview,
    checks,
    reviews,
    statuses,
    scan,
    gate,
    permit,
    now: ctx.now(),
  });
  return { decision, current, gate };
}

export async function confirmMerged(ctx, record, pr) {
  const { api, dir, log } = ctx;
  if (
    !pr.merged ||
    pr.head.sha !== record.head ||
    pr.number !== record.number ||
    pr.base.ref !== 'main' ||
    pr.head.ref !== ctx.permit.branch
  )
    return hold('PR closed or head changed');
  const commit = await api('git/commits/' + pr.merge_commit_sha);
  if (
    commit.tree.sha !== record.tree ||
    commit.parents.length !== 2 ||
    commit.parents[0].sha !== record.base ||
    commit.parents[1].sha !== record.head
  )
    return hold('Merged tree differs from the reviewed change');
  const merged = { head: commit.sha, tree: record.tree, number: record.number, url: record.url };
  save(join(dir, 'merged.json'), merged);
  const path = join(dir, 'state.json');
  save(path, { ...load(path), merges: 1 });
  log('merge_confirmed', merged);
  return note('merged', 'GitHub confirmed the reviewed merge. Waiting for the main scan.');
}

async function verifyMain(ctx, merged) {
  if ((await ctx.api('git/ref/heads/main')).object.sha !== merged.head)
    return hold('Main moved after the merge. Preserve the original evidence.');
  const job = await (ctx.scan ?? scanStatus)(ctx, {
    head: merged.head,
    base: merged.head,
    tree: merged.tree,
    pull: '0',
    branch: 'main',
  });
  if (job.status !== 'completed') return wait('Merged change is undergoing hosted verification.');
  if (job.conclusion !== 'success') return hold('Hosted main verification failed');
  const check = ctx.sonar ?? sonar;
  const { project } = ctx.permit;
  const latest = (await check('project_analyses/search', { project, ps: 1 })).analyses[0];
  if (latest?.revision !== merged.head) return wait('Waiting for matching main analysis.');
  const result = await check('qualitygates/project_status', { analysisId: latest.key });
  if (result.projectStatus.status !== 'OK') return hold('Main SonarQube gate needs attention.');
  save(join(ctx.dir, 'confirmed.json'), { ...merged, gate: 'OK', run: job.url, at: ctx.now() });
  return note('complete', 'Merged and verified on main.');
}

async function verifiedAction(ctx, record, pr, scan) {
  const { api, log, dir, permit } = ctx;
  const { decision, current, gate } = await evidence(ctx, pr, record, scan);
  if (permit.mode === 'draft')
    return gate === 'OK'
      ? note('complete', 'Verified draft left open.')
      : wait('Awaiting draft quality gate.');
  if (decision.action === 'ready') {
    await markReady(api, current);
    log('ready_for_review', { number: record.number });
    return wait('Refreshing the merge preview and checks after draft promotion.');
  }
  if (decision.action !== 'merge') return decision;
  const fresh = await api('pulls/' + record.number);
  if (
    fresh.head.sha !== record.head ||
    fresh.base.sha !== record.base ||
    fresh.draft ||
    fresh.state !== 'open' ||
    fresh.merge_commit_sha !== current.merge_commit_sha ||
    fresh.mergeable_state !== 'clean' ||
    !fresh.mergeable
  )
    return wait('Pull request changed before merge.');
  if ((await api('git/ref/heads/main')).object.sha !== record.base) return wait('Main changed before merge.');
  save(join(dir, 'intent.json'), { head: record.head, number: record.number, at: ctx.now() });
  log('merge_requested', { head: record.head, number: record.number });
  const result = await api('pulls/' + record.number + '/merge', 'PUT', {
    sha: record.head,
    merge_method: 'merge',
  });
  if (!result.merged) return wait('GitHub did not confirm merge');
  return confirmMerged(ctx, record, await api('pulls/' + record.number));
}

async function advancePull(ctx, candidate, record) {
  const { api, permit } = ctx;
  const pr = await api('pulls/' + record.number);
  if (pr.number !== record.number || pr.node_id !== record.node) return hold('PR identity changed');
  if (pr.merged) return confirmMerged(ctx, record, pr);
  if (
    pr.state !== 'open' ||
    pr.head.sha !== record.head ||
    pr.head.ref !== permit.branch ||
    pr.head.repo?.full_name !== permit.repo ||
    pr.base.repo?.full_name !== permit.repo ||
    pr.base.ref !== 'main'
  )
    return hold('PR closed or modified externally');
  if (pr.base.sha !== record.base) {
    if (record.refreshes >= 2) return hold('Repeated changes on main exceeded the refresh limit');
    await (ctx.publish ?? publish)(ctx, candidate, pr.base.sha, record);
    return wait('Rebuilt on current main. All checks must pass again.');
  }
  if (pr.mergeable === false) return hold('Unresolved conflict on the current base');
  const { head, tree, base, branch, number } = record;
  const scan = await (ctx.scan ?? scanStatus)(ctx, { head, tree, base, branch, pull: String(number) });
  if (scan.status !== 'completed') return wait('Waiting for hosted tests and SonarQube.');
  if (scan.conclusion !== 'success') return hold('Hosted checks did not pass after retry.');
  return verifiedAction(ctx, record, pr, scan);
}

export async function advanceRemote(ctx, candidate) {
  const { permit, dir, api } = ctx;
  if (permit.mode === 'local') return note('complete', 'Verified patch kept local.');
  const merged = load(join(dir, 'merged.json'));
  if (merged) return verifyMain(ctx, merged);
  const prior = load(join(dir, 'published.json'));
  if (prior) return advancePull(ctx, candidate, prior);
  const base = (await api('git/ref/heads/main')).object.sha;
  await (ctx.publish ?? publish)(ctx, candidate, base);
  return wait('Draft created for the verified patch.');
}
