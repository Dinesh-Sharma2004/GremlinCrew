import { setTimeout as pause } from 'node:timers/promises';
import { confirmedAnalysis } from './analysis-match.mjs';
import { prBody } from './pr-body.mjs';

const sonarBase = 'https://sonarcloud.io/api/';
const ghBase = 'https://api.github.com';

async function json(url, token, method = 'GET', body, optional = false) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(url, {
    headers,
    method,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  });
  if (optional && r.status === 404) return null;
  if (!r.ok) throw Error(new URL(url).hostname + ' returned HTTP ' + r.status);
  return r.json();
}

export const sonar = (route, params) =>
  json(sonarBase + route + '?' + new URLSearchParams(params), process.env.SONAR_TOKEN);

async function pages(api, route, query, field) {
  const result = [];
  for (let p = 1; p <= 100; p++) {
    const response = await api(route, { ...query, p, ps: 100 });
    if (!Array.isArray(response[field])) throw Error('Malformed SonarQube result');
    result.push(...response[field]);
    if (
      !response[field].length ||
      result.length >= (response.paging?.total ?? response.total ?? result.length)
    )
      return result;
  }
  throw Error('SonarQube results exceeded pagination budget');
}

async function analysisKey(project, revision, api) {
  const result = await api('project_analyses/search', { project, ps: 1 });
  const latest = result.analyses?.[0];
  if (!latest?.key || latest.revision !== revision)
    throw Error(
      'SonarQube analysis does not match the target revision. Check SONAR_PROJECT_KEY and scan the pinned checkout.',
    );
  return latest.key;
}

export async function reliabilitySnapshot(project, revision, api = sonar) {
  const analysis = await analysisKey(project, revision, api);
  const issues = await pages(
    api,
    'issues/search',
    { componentKeys: project, issueStatuses: 'OPEN,CONFIRMED', impactSoftwareQualities: 'RELIABILITY' },
    'issues',
  );
  if ((await analysisKey(project, revision, api)) !== analysis)
    throw Error('Analysis changed during repair scan');
  const prefix = project + ':';
  const mapped = issues
    .map(({ component, rule, textRange, key }) => {
      if (!component?.startsWith(prefix) || !key) throw Error('Mismatched SonarQube issue');
      return { file: component.slice(prefix.length), rule, textRange, key };
    })
    .sort((a, b) => a.key.localeCompare(b.key));
  if (new Set(mapped.map((i) => i.key)).size !== mapped.length) throw Error('Duplicate SonarQube issue');
  return { analysis, revision, project, issues: mapped };
}

export async function scoutMetrics(project, api = sonar, revision) {
  const analysis = revision && (await analysisKey(project, revision, api));
  const coverage = Object.create(null);
  const files = await pages(
    api,
    'measures/component_tree',
    { component: project, metricKeys: 'coverage', qualifiers: 'FIL' },
    'components',
  );
  for (const f of files) {
    const value = f.measures?.find((m) => m.metric === 'coverage')?.value;
    if (value != null && Number.isFinite(Number(value))) coverage[f.path] = Number(value);
  }
  const open = await pages(api, 'issues/search', { componentKeys: project, resolved: 'false' }, 'issues');
  if (analysis && analysis !== (await analysisKey(project, revision, api)))
    throw Error('SonarQube analysis changed while reading results');
  return {
    coverage,
    issues: open.map((i) => ({ file: i.component.slice(project.length + 1), line: i.line, rule: i.rule })),
  };
}

function sonarCheck(check, revision) {
  return (
    typeof revision === 'string' &&
    revision.length > 0 &&
    check?.head_sha === revision &&
    check.app?.id === 12526 &&
    check.app?.owner?.login === 'SonarSource' &&
    (check.app?.slug === 'sonarqubecloud' || check.app?.slug === 'sonarcloud') &&
    typeof check.name === 'string' &&
    /sonar/i.test(check.name) &&
    /analysis/i.test(check.name)
  );
}

export function verifiedGate(checks, revision, status) {
  if (!Array.isArray(checks) || typeof revision !== 'string' || !revision.trim()) return 'pending';
  const expected = status === 'OK' ? 'success' : status === 'ERROR' ? 'failure' : null;
  if (!expected) return 'pending';
  let found = false;
  for (const check of checks) {
    if (!sonarCheck(check, revision)) continue;
    if (check.status !== 'completed' || check.conclusion !== expected) return 'pending';
    found = true;
  }
  return found ? status : 'pending';
}

function connect(repo, github) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.toLowerCase() === 'simple-statistics/simple-statistics')
    throw Error('Choose your own repository and a single base branch');
  return (
    github ??
    ((route, method, body, optional) =>
      json(
        ghBase + (route === '/graphql' ? route : '/repos/' + repo + route),
        process.env.GITHUB_TOKEN,
        method,
        body,
        optional,
      ))
  );
}

async function markReady(gh, pr) {
  const response = await gh('/graphql', 'POST', {
    query:
      'mutation Mark($id: ID!) { markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{isDraft}} }',
    variables: { id: pr.node_id },
  });
  if (response.errors || response.data?.markPullRequestReadyForReview?.pullRequest?.isDraft !== false)
    throw Error('PR promotion not confirmed');
}

async function readGate(gh, api, project, number, sha, existing) {
  const checks = await gh('/commits/' + sha + '/check-runs');
  if (!Array.isArray(checks?.check_runs)) return null;
  // A green first page cannot establish agreement across a partial list.
  if (checks.total_count != null && checks.total_count !== checks.check_runs.length) return null;
  // An already-open, non-draft PR can be verified read-only in the absence of app decoration.
  // Never promote a draft, override a conflicting check, or accept an incomplete page here.
  if (
    existing &&
    checks.total_count === checks.check_runs.length &&
    !checks.check_runs.some((c) => c?.app?.id === 12526 || /sonar/i.test(c?.name ?? ''))
  ) {
    return confirmedAnalysis(api, project, existing.repo, existing.pr);
  }
  if (!checks.check_runs.some((c) => sonarCheck(c, sha) && c.status === 'completed')) return null;
  const status = await api('qualitygates/project_status', {
    projectKey: project,
    pullRequest: number,
  });
  return verifiedGate(checks.check_runs, sha, status.projectStatus?.status);
}

async function unchangedPull(gh, number, sha, revision) {
  const fresh = await gh('/pulls/' + number);
  if (fresh.state !== 'open' || fresh.head?.sha !== sha || fresh.base?.sha !== revision)
    throw Error('PR changed during gate verification');
  return fresh;
}

async function gateIssues(api, project, number) {
  const feedback = await api('issues/search', {
    componentKeys: project,
    pullRequest: number,
    resolved: 'false',
    ps: 20,
  });
  return feedback.issues.map((i) => ({
    line: i.line,
    rule: i.rule,
    message: i.message.slice(0, 220),
  }));
}

export function publisher(
  { repo, revision, base, project },
  { github, api = sonar, sleep = pause, polls = Number(process.env.GREMLIN_GATE_POLLS) || 24 } = {},
) {
  const gh = connect(repo, github);
  if (!/^[\w.-]+$/.test(base)) throw Error('Choose your own repository and a single base branch');
  const owner = repo.split('/')[0];

  async function lookup(branch) {
    const list = await gh(
      '/pulls?' + new URLSearchParams({ state: 'all', head: owner + ':' + branch, base }),
    );
    if (list.length > 1 || list.some((pr) => pr.state !== 'open' || pr.head.repo?.full_name !== repo))
      throw Error('Conflicting or closed pull request');
    return list[0];
  }

  async function currentHead(branch) {
    return (await gh('/git/ref/heads/' + branch, 'GET', undefined, true))?.object?.sha;
  }

  async function ensureBranch(row) {
    const { branch, tree, code, path, attempt } = row;
    if ((await currentHead(base)) !== revision) throw Error('Base advanced. Start a new run.');
    let sha = await currentHead(branch);
    if (!sha) {
      await gh('/git/refs', 'POST', { ref: 'refs/heads/' + branch, sha: revision });
      sha = revision;
    }
    const head = await gh('/git/commits/' + sha);
    if (head.tree.sha === tree) return sha;
    let previous;
    if (sha !== revision) {
      const old = await gh('/compare/' + revision + '...' + sha);
      if (
        !attempt ||
        old.files?.length !== 1 ||
        old.files[0].filename !== path ||
        old.files[0].status !== 'added' ||
        old.files[0].sha !== row.previousBlob
      )
        throw Error('Unexpected branch content');
      previous = old.files[0].sha;
    }
    const update = await gh('/contents/' + path, 'PUT', {
      branch,
      message: 'Add regression cases for ' + row.file,
      content: Buffer.from(code).toString('base64'),
      sha: previous,
    });
    const final = await gh('/git/commits/' + update.commit.sha);
    if (final.tree.sha !== tree || final.parents.length !== 1 || final.parents[0].sha !== sha)
      throw Error('Published tree or parent differs from local review');
    return update.commit.sha;
  }

  async function pollGate(pr, sha) {
    const result = { pr: pr.html_url, ready: false, gate: 'pending' };
    for (let n = 0; n < polls; n++) {
      if (n) await sleep(15000);
      const gate = await readGate(gh, api, project, pr.number, sha);
      if (gate === null) continue;
      const fresh = await unchangedPull(gh, pr.number, sha, revision);
      if (gate === 'ERROR') return { ...result, gate, issues: await gateIssues(api, project, pr.number) };
      if (gate === 'OK') {
        if (fresh.draft) await markReady(gh, pr);
        return { ...result, gate, ready: true };
      }
    }
    return result;
  }

  return async function publish(row, log) {
    if (row.verdict?.reason !== null || !row.clean || row.passes !== 3 || !row.verdict.gains.length)
      throw Error('Cannot publish an unverified candidate');
    const existing = await lookup(row.branch);
    if (existing && !existing.draft) {
      const current = await gh('/git/commits/' + existing.head.sha);
      if (current.tree.sha !== row.tree) throw Error('An existing PR is already under review');
    }
    const sha = await ensureBranch(row);
    const pr =
      existing ??
      (await gh('/pulls', 'POST', {
        title: 'Test surviving mutations in ' + row.file,
        base,
        head: row.branch,
        draft: true,
        body: prBody(row),
      }));
    log('draft', { number: pr.number, sha });
    return pollGate(pr, sha);
  };
}

export function recheck({ repo, project, revision: expectedBase }, { github, api = sonar } = {}) {
  const gh = connect(repo, github);
  return async function check(number, tree, withIssues = false) {
    const pr = await gh('/pulls/' + number);
    if (pr.state !== 'open') return { gate: 'closed', ready: false };
    const sha = pr.head?.sha;
    const revision = pr.base?.sha;
    if (!sha || !revision) throw Error('Missing PR head or base revision');
    if (expectedBase && expectedBase !== revision) throw Error('PR base changed since review');
    const commit = await gh('/git/commits/' + sha);
    if (!tree || commit.tree?.sha !== tree) throw Error('PR tree differs from local review');
    const gate = (await readGate(gh, api, project, number, sha, { repo, pr })) ?? 'pending';
    if (gate === 'ERROR' && withIssues && pr.draft === true) {
      const issues = await gateIssues(api, project, number);
      const current = await unchangedPull(gh, number, sha, revision);
      if (current.draft === true) return { gate, ready: false, issues };
    }
    if (gate !== 'OK') return { gate, ready: false };
    const fresh = await unchangedPull(gh, number, sha, revision);
    if (fresh.draft && !pr.draft) return { gate: 'pending', ready: false };
    if (fresh.draft) await markReady(gh, pr);
    return { gate, ready: true };
  };
}
