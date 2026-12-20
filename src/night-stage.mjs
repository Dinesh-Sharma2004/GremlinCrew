import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { git, invoke } from './process.mjs';
import { load, save } from './journal.mjs';
import { validFile } from './reliability-edit.mjs';

export function reapply(candidate, base, oldFiles, currentFiles) {
  const conflict = (path) => oldFiles.get(path) !== currentFiles.get(path);
  if (candidate.kind === 'test' && conflict(candidate.file))
    throw Error('Subject changed. A new mutation baseline is needed.');
  return candidate.changes.map((change) => {
    if (!validFile(change.path)) throw Error('Unsupported file');
    if (!conflict(change.path)) return change;
    if (candidate.kind !== 'test' || oldFiles.has(change.path))
      throw Error('Overlapping source change requires review');
    const path = change.path.replace('.test.js', '-' + base.slice(0, 8) + '.test.js');
    if (path === change.path || currentFiles.has(path))
      throw Error('Cannot resolve filename collision safely');
    return { ...change, path };
  });
}

function listing(work, sha) {
  const map = new Map();
  for (const item of git(work, 'ls-tree', '-r', sha, '--', 'src', 'test').split('\n')) {
    const [meta, path] = item.split('\t');
    map.set(path, meta);
  }
  return map;
}

export function buildTree(ctx, candidate, base) {
  const { permit, dir } = ctx;
  const stage = join(dir, 'index-' + base);
  if (!/^[a-f0-9]{40}$/.test(base)) throw Error('Bad base');
  mkdirSync(stage, { recursive: true });
  git(stage, 'init', '-q');
  git(stage, 'fetch', '--no-tags', '--depth=1', permit.target, permit.revision);
  if (base !== permit.revision)
    git(stage, 'fetch', '--no-tags', '--depth=1', 'https://github.com/' + permit.repo + '.git', base);
  const oldFiles = listing(stage, permit.revision);
  if (candidate.kind === 'test' && oldFiles.has(candidate.changes[0].path))
    throw Error('Test path already exists');
  function writeTree(sha, changes) {
    git(stage, 'read-tree', sha);
    for (const { path, text } of changes) {
      if (!validFile(path)) throw Error('Unexpected path');
      const blob = invoke(stage, 'git', ['hash-object', '-w', '--stdin'], { input: text }).text.trim();
      git(stage, 'update-index', '--add', '--cacheinfo', '100644,' + blob + ',' + path);
    }
    return git(stage, 'write-tree');
  }
  if (writeTree(permit.revision, candidate.changes) !== candidate.tree)
    throw Error('Original approval tree mismatch');
  const changes = reapply(candidate, base, oldFiles, listing(stage, base));
  return { changes, tree: writeTree(base, changes) };
}

async function prepare(ctx, candidate, base, prior) {
  const { api, dir, permit, log } = ctx;
  const file = join(dir, 'staged-' + base + '.json');
  const saved = load(file);
  if (saved) return saved;
  const { changes, tree } = buildTree(ctx, candidate, base);
  const parent = await api('git/commits/' + base);
  const next = await api('git/trees', 'POST', {
    base_tree: parent.tree.sha,
    tree: changes.map(({ path, text }) => ({ path, mode: '100644', type: 'blob', content: text })),
  });
  if (next.sha !== tree) throw Error('GitHub tree differs from reviewed patch');
  const parents = prior ? [base, prior.head] : [base];
  const newCommit = await api('git/commits', 'POST', {
    message: 'Verify ' + candidate.file + ' with GremlinCrew',
    tree,
    parents,
  });
  if (
    newCommit.tree.sha !== tree ||
    parents.some((p, i) => newCommit.parents[i]?.sha !== p) ||
    newCommit.parents.length !== parents.length
  )
    throw Error('GitHub created an unexpected commit');
  const staged = {
    base,
    tree,
    head: newCommit.sha,
    branch: permit.branch,
    refreshes: (prior?.refreshes ?? -1) + 1,
  };
  save(file, staged);
  log(prior ? 'conflict_rebuilt' : 'commit_prepared', {
    head: staged.head,
    base,
    paths: changes.map((c) => c.path),
  });
  return staged;
}

export async function publish(ctx, candidate, base, prior) {
  const { api, permit, log } = ctx;
  const { branch, repo } = permit;
  const staged = await prepare(ctx, candidate, base, prior);
  const ref = 'git/ref/heads/' + branch;
  const existing = await api(ref);
  const current = existing?.object.sha;
  if (current !== staged.head) {
    if (current !== prior?.head) throw Error('Unexpected branch change');
    if (prior) await api('git/refs/heads/' + branch, 'PATCH', { sha: staged.head, force: false });
    else await api('git/refs', 'POST', { ref: 'refs/heads/' + branch, sha: staged.head });
  }
  if ((await api(ref))?.object.sha !== staged.head) throw Error('Branch did not advance as expected');
  const query = new URLSearchParams({ head: repo.split('/')[0] + ':' + branch, state: 'all', base: 'main' });
  const list = await api('pulls?' + query);
  if (list.length > 1 || list.some((p) => p.state !== 'open') || (prior && list[0]?.number !== prior.number))
    throw Error('Conflicting or closed PR');
  const title =
    candidate.kind === 'test'
      ? 'Add regression coverage for ' + candidate.file
      : 'Correct verified SonarQube reliability findings';
  const body = [
    'GremlinCrew prepared this change in an isolated Omega run with Tirion review.',
    'Local tests passed before and after the change (' + candidate.before + ' to ' + candidate.count + ').',
    candidate.kind === 'test'
      ? 'Newly detected mutations: ' + candidate.verdict.gains.length + '. No lost detections.'
      : 'Only reviewed reliability edits are included.',
    'The shift requires hosted tests and a matching SonarQube gate before any authorized merge.',
  ].join('\n\n');
  const pr =
    list[0] ?? (await api('pulls', 'POST', { base: 'main', head: branch, title, body, draft: true }));
  if (
    pr.head.sha !== staged.head ||
    pr.head.repo.full_name !== repo ||
    pr.base.repo.full_name !== repo ||
    pr.head.ref !== branch
  )
    throw Error('Unexpected PR identity');
  const record = { ...staged, number: pr.number, node: pr.node_id, url: pr.html_url };
  save(join(ctx.dir, 'published.json'), record);
  log('pr_verified', record);
  return record;
}
