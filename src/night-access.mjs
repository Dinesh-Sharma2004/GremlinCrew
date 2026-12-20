import { spawnSync } from 'node:child_process';
import { git } from './process.mjs';
import { repo, crew, project, assertAllowed } from './permit.mjs';
import { reliabilitySnapshot } from './remote.mjs';

import { join, dirname, delimiter } from 'node:path';
import { installedGit } from '../studio/viewer.mjs';
import { load } from './journal.mjs';
export const readyQuery =
  'mutation Ready($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{number isDraft}}}';

function scanAllowed({ route, method, body, permit, get }, published) {
  const merged = get('merged');
  const source = merged ?? published;
  if (!source || method !== 'POST') return false;
  const pull = merged ? '0' : String(published.number);
  const scan = get('scan-' + source.head + '-' + pull);
  if (scan?.id && route === 'actions/runs/' + scan.id + '/rerun') return true;
  const params = body?.inputs;
  return (
    route === 'actions/workflows/overnight-gate.yml/dispatches' &&
    body?.ref === 'main' &&
    params?.head === source.head &&
    params.tree === source.tree &&
    params.pull === pull &&
    params.base === (merged ? merged.head : published.base) &&
    params.branch === (merged ? 'main' : permit.branch)
  );
}

function publishAllowed({ route, method, body, permit }, published) {
  if (method === 'POST' && ['git/trees', 'git/commits'].includes(route)) return true;
  if (route === 'git/refs' && method === 'POST' && !published)
    return body?.ref === 'refs/heads/' + permit.branch;
  if (route === 'git/refs/heads/' + permit.branch && method === 'PATCH' && published)
    return body?.force === false;
  return (
    route === 'pulls' &&
    method === 'POST' &&
    !published &&
    body?.base === 'main' &&
    body.head === permit.branch &&
    body.draft === true
  );
}

function mergeAllowed({ route, method, body, get }, published) {
  if (!published) return false;
  if (route === 'graphql' && method === 'POST')
    return published.node && body?.variables?.id === published.node && body.query === readyQuery;
  return (
    method === 'PUT' &&
    route === 'pulls/' + published.number + '/merge' &&
    body?.sha === published.head &&
    body.merge_method === 'merge' &&
    get('intent')?.head === published.head
  );
}

function operation(args) {
  const published = args.get('published');
  if (args.scan) {
    if (scanAllowed(args, published)) return 'scan';
  } else {
    if (mergeAllowed(args, published)) return 'merge';
    if (publishAllowed(args, published)) return 'publish';
  }
  throw Error('Unexpected write operation');
}

export function credentialEnvironment(binary, source = process.env) {
  const folder = dirname(binary);
  const helpers =
    process.platform === 'win32'
      ? [folder, join(folder, '..', 'mingw64', 'bin'), join(folder, '..', 'usr', 'bin')]
      : [folder, '/usr/bin', '/bin'];
  const allowed =
    /^(systemroot|windir|temp|tmp|userprofile|appdata|localappdata|home|homedrive|homepath|programdata|programfiles(\(x86\))?|lang)$/i;
  const env = Object.fromEntries(Object.entries(source).filter(([key]) => allowed.test(key)));
  return { ...env, PATH: helpers.join(delimiter), GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' };
}

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  const binary = installedGit();
  const result = spawnSync(binary, ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\nusername=' + repo.split('/')[0] + '\n\n',
    env: credentialEnvironment(binary),
    shell: false,
    timeout: 20000,
    encoding: 'utf8',
    windowsHide: true,
  });
  const value = result.stdout
    ?.split(/\r?\n/)
    .find((s) => s.startsWith('password='))
    ?.slice(9);
  if (result.status !== 0 || !value) throw Error('GitHub sign-in required before launch');
  return value;
}
export function github({ runs, permit, access = token(), request = fetch, now = Date.now }) {
  return async function api(route, method = 'GET', body) {
    const scan = route.startsWith('actions/') || route.startsWith('control/');
    if (route.startsWith('control/')) route = route.slice(8);
    const prefix = scan ? crew : repo;
    if (route.includes('..') || route.includes('\\') || route.includes('%2e'))
      throw Error('Unexpected API path');
    if (method !== 'GET') {
      const get = (name) => load(join(runs, permit.id, name + '.json'));
      assertAllowed(runs, permit, operation({ route, method, body, permit, get, scan }), now());
    }
    const path =
      route === 'graphql' || route === 'user' ? route : 'repos/' + prefix + (route ? '/' + route : '');
    const response = await request('https://api.github.com/' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + access,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
      redirect: 'error',
    });
    if (response.status === 404 && method === 'GET' && route.startsWith('git/ref/heads/gremlin/'))
      return null;
    if (!response.ok) throw Error('GitHub ' + method + ' HTTP ' + response.status);
    if (response.status === 204) return {};
    const result = await response.json();
    if (result.errors) throw Error('GitHub refused the requested operation');
    return result;
  };
}
export async function preflight(permit, api, scan = reliabilitySnapshot) {
  const { revision, target } = permit;
  if (git(target, 'rev-parse', 'HEAD') !== revision || git(target, 'status', '--porcelain'))
    throw Error('Expected a clean trusted checkout');
  if (permit.mode !== 'local') {
    const owner = await api('user');
    const info = await api('');
    const base = await api('git/ref/heads/main');
    if (
      owner.login !== repo.split('/')[0] ||
      info.full_name !== repo ||
      !info.permissions?.push ||
      !info.fork ||
      base.object?.sha !== revision
    )
      throw Error('Account, push permission or trusted fork revision mismatch');
    if (permit.mode === 'merge' && !info.allow_merge_commit) throw Error('Merge commits disabled');
  }
  return scan(project, revision);
}
