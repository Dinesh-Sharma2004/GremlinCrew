import { join } from 'node:path';
import { git } from './process.mjs';
import { sonar } from './remote.mjs';
import { observedAnalysis } from './analysis-match.mjs';
import { validFile } from './reliability-edit.mjs';

async function publicGitHub(path) {
  const response = await fetch('https://api.github.com/repos/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error('Public PR query failed');
  return response.json();
}

function matchesFiles(files, expected) {
  return (
    files.length === expected.size &&
    new Set(files.map((f) => f.filename)).size === files.length &&
    files.every(
      (f) => f.status === 'modified' && expected.has(f.filename) && f.sha === expected.get(f.filename),
    )
  );
}

async function inspect(record, ctx) {
  const { repo, expected, github, api, project, revision } = ctx;
  if (!/^[1-9]\d*$/.test(record.key) || record.url !== 'https://github.com/' + repo + '/pull/' + record.key)
    return;
  const path = repo + '/pulls/' + record.key;
  const pr = await github(path);
  if (
    pr.state !== 'open' ||
    pr.base.sha !== revision ||
    pr.head.sha !== record.commit?.sha ||
    pr.changed_files !== expected.size
  )
    return;
  const files = await github(path + '/files?per_page=100');
  if (!matchesFiles(files, expected)) return;
  const gate = await observedAnalysis(api, project, repo, pr);
  if (!gate) return;
  const last = await github(path);
  if (last.state !== 'open' || last.head.sha !== pr.head.sha || last.base.sha !== revision) return;
  return { gate, pr: record.url, head: pr.head.sha, draft: last.draft };
}

// Read-only evidence for a local batch. Never changes pull request state.
export async function repairGate(
  result,
  work,
  {
    api = sonar,
    github = publicGitHub,
    repo = process.env.GREMLIN_REPO,
    hash = (file) => git(work, 'hash-object', '--no-filters', '--', file),
  } = {},
) {
  const { project, revision, files } = result;
  const pending = { gate: 'pending' };
  if (!files?.length || files.length > 100 || !files.every(validFile)) return pending;
  const target = repo || project.replace('_', '/');
  if (!/^[\w-]+\/[\w.-]+$/.test(target)) return pending;
  const expected = new Map(files.map((file) => [file, hash(file)]));
  const entries = await api('project_pull_requests/list', { project });
  for (const record of entries.pullRequests.slice(0, 10)) {
    const verified = await inspect(record, { repo: target, project, revision, api, github, expected });
    if (verified) return verified;
  }
  return pending;
}
