const decision = (action, reason) => ({ action, reason });

const sha = (value) => (typeof value === 'string' && /^[a-f0-9]{40}$/.test(value) ? value : null);
const ref = (value) => (typeof value === 'string' ? value.replace(/^refs\/heads\//, '') : null);
const identity = (value) => (typeof value === 'string' ? value : value?.full_name);
const complete = (page) =>
  page &&
  Number.isInteger(page.total_count) &&
  page.total_count >= 0 &&
  Array.isArray(page.items) &&
  page.items.length === page.total_count;
const failed = (conclusion) =>
  ['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure'].includes(conclusion);

function active(permit, now) {
  return (
    Number.isFinite(now) &&
    now >= permit.started &&
    now < permit.deadline &&
    permit.maxMerges === 1 &&
    permit.mode === 'merge'
  );
}
function eligible(pr, permit) {
  return (
    pr?.state === 'open' &&
    identity(pr.head?.repo) === permit.repo &&
    identity(pr.base?.repo) === permit.repo &&
    ref(pr.head?.ref) === permit.branch &&
    ref(pr.base?.ref) === permit.base
  );
}
function readyChecks(checks, reviews, statuses, head) {
  const runPage = checks && { ...checks, items: checks.check_runs };
  const statusPage = statuses && { ...statuses, items: statuses.statuses };
  if (!complete(runPage) || !complete(statusPage) || !Array.isArray(reviews) || reviews.length >= 100)
    return decision('wait', 'Incomplete check pages');
  if (reviews.some((review) => review.state === 'CHANGES_REQUESTED'))
    return decision('hold', 'Changes requested');
  if (
    checks.check_runs.some((run) => run.head_sha !== head || failed(run.conclusion)) ||
    statuses.statuses.some((status) => ['failure', 'error'].includes(status.state))
  )
    return decision('hold', 'A check failed or does not match the head');
  if (
    checks.check_runs.some((run) => run.status !== 'completed' || run.conclusion !== 'success') ||
    statuses.statuses.some((status) => status.state !== 'success') ||
    reviews.some((review) => !['APPROVED', 'COMMENTED', 'DISMISSED'].includes(review.state))
  )
    return decision('wait', 'Checks or reviews pending');
}
function verifiedPreview(pr, preview, head, tree, base) {
  return (
    pr.mergeable_state === 'clean' &&
    pr.draft === false &&
    sha(preview?.sha) &&
    preview.sha === pr.merge_commit_sha &&
    preview.tree?.sha === tree &&
    preview.parents?.length === 2 &&
    preview.parents[0].sha === base &&
    preview.parents[1].sha === head
  );
}
function proofFor(scan, gate, head, base, tree) {
  return (
    gate === 'OK' &&
    scan?.status === 'completed' &&
    scan.conclusion === 'success' &&
    scan.head === head &&
    scan.base === base &&
    scan.tree === tree
  );
}
export function mergeDecision({
  permit,
  pr,
  head,
  tree,
  base,
  preview,
  checks,
  reviews,
  statuses,
  scan,
  gate,
  now,
}) {
  if (!active(permit, now)) return decision('hold', 'Merge not authorized or expired');
  if (!eligible(pr, permit) || !sha(tree) || !sha(base) || !sha(head) || pr.head.sha !== head)
    return decision('hold', 'PR identity changed');
  if (pr.base.sha !== base || pr.mergeable === false)
    return decision('refresh', 'Base changed or merge conflict');
  if (gate === 'ERROR' || failed(scan?.conclusion)) return decision('hold', 'Hosted verification failed');
  if (pr.mergeable !== true || !proofFor(scan, gate, head, base, tree))
    return decision('wait', 'Waiting for proof of the reviewed revision');
  const pending = readyChecks(checks, reviews, statuses, head);
  if (pending) return pending;
  if (pr.draft === true) return decision('ready', 'Verified draft');
  if (!verifiedPreview(pr, preview, head, tree, base))
    return decision('wait', 'Waiting for exact clean merge preview');
  return decision('merge', 'Hosted checks, SonarQube and merge preview verified');
}
