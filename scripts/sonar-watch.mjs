// Inspect the project's own Sonar analysis. Any candidate stays in an ignored run directory.
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { git, invoke } from '../src/process.mjs';
import { askTirion } from '../src/tirion.mjs';
import { runReview } from './sonar-review.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const project = 'Dinesh-Sharma2004_GremlinCrew';
async function cloud(route, params) {
  const r = await fetch('https://sonarcloud.io/api/' + route + '?' + new URLSearchParams(params), {
    signal: AbortSignal.timeout(18000),
    redirect: 'error',
  });
  if (!r.ok) throw Error('SonarQube returned HTTP ' + r.status);
  return r.json();
}

export async function findings(revision, api = cloud) {
  const latest = async () => (await api('project_analyses/search', { project, ps: 1 })).analyses[0];
  const analysis = await latest();
  if (analysis?.revision !== revision || !analysis.key)
    throw Error('Wait for SonarQube to analyze this exact commit.');
  const gate = (await api('qualitygates/project_status', { analysisId: analysis.key })).projectStatus.status;
  const { issues, total } = await api('issues/search', {
    componentKeys: project,
    resolved: 'false',
    ps: 100,
  });
  if ((await latest())?.key !== analysis.key) throw Error('Analysis changed during review');
  return {
    revision,
    gate,
    total,
    issues: issues.map(({ key, component, line, rule, message }) => ({
      key,
      file: component.slice(project.length + 1),
      line,
      rule,
      message: message.slice(0, 200),
    })),
  };
}

// Only a redundant whitespace match immediately followed by a final trim is eligible.
// Other issue types require manual review and cannot select a command or change a path.
export function selectFinding(snapshot, sourceAt) {
  for (const issue of snapshot.issues) {
    if (
      issue.rule !== 'javascript:S8786' ||
      !/^src\/[\w-]+\.mjs$/.test(issue.file) ||
      !Number.isInteger(issue.line)
    )
      continue;
    const lines = sourceAt(issue.file).split('\n');
    const line = lines[issue.line - 1]?.trim() || '';
    const match = /^\.replace\(\/\\s\*([^\s\w/]{1,8})\$\/, ''\)$/.exec(line);
    if (!match || /[.*+?^$(){}|[\]\\]/.test(match[1]) || lines[issue.line]?.trim() !== '.trim();') continue;
    return {
      issue,
      original: line,
      marker: match[1],
      context: lines.slice(Math.max(0, issue.line - 5), issue.line + 1),
    };
  }
  return { skip: true, reason: 'No finding matched the automatic repair policy.' };
}

export async function propose(selected, request = askTirion) {
  if (selected.skip) return selected;
  const answer = await request(
    [
      'Fix the single JavaScript line flagged by SonarQube. Return a JSON array with ONE string containing only the new line, without indentation.',
      'Keep the exact literal suffix check anchored at the end and the final trim. Remove only the redundant whitespace matcher. Retain the single quotes.',
      JSON.stringify({
        rule: selected.issue.rule,
        message: selected.issue.message,
        line: selected.original,
        context: selected.context,
      }),
    ].join('\n'),
    process.env,
    'sonar',
  );
  const parsed = JSON.parse(answer);
  if (!Array.isArray(parsed) || parsed.length !== 1 || typeof parsed[0] !== 'string')
    throw Error('Invalid repair shape');
  return { ...selected, replacement: parsed[0].trim() };
}

export function checkRepair(proposal, source) {
  const { original, replacement, marker, issue } = proposal;
  if (replacement !== original.replace('\\s*', '') || original === replacement)
    throw Error('Repair exceeds policy');
  const lines = source.split('\n');
  const previous = lines[issue.line - 1];
  if (previous.trim() !== original || lines[issue.line]?.trim() !== '.trim();') throw Error('Stale finding');
  lines[issue.line - 1] = previous.replace(original, () => replacement);
  const samples = [
    '',
    'x',
    marker,
    'data ' + marker,
    'data\n\t' + marker,
    '\n\t' + marker,
    'data' + marker + 'x',
    'data ' + marker + marker,
  ];
  for (const sample of samples) {
    const start = sample.length - marker.length;
    const expected = sample.endsWith(marker) ? sample.slice(0, start).trimEnd().trim() : sample.trim();
    const suffix = sample.lastIndexOf(marker);
    const actual = (suffix === start && suffix >= 0 ? sample.slice(0, suffix) : sample).trim();
    if (actual !== expected) throw Error('Trim behavior changed');
  }
  return { updated: lines.join('\n'), checks: samples.length };
}

export async function review() {
  const revision = git(root, 'rev-parse', 'HEAD');
  const id = 'sonar-' + revision.slice(0, 12);
  const dir = join(root, 'runs', id);
  const sourceAt = (file) => git(root, 'show', revision + ':' + file);
  const result = await runReview({
    dir,
    id,
    scout: () => findings(revision),
    gremlin: (snapshot) => selectFinding(snapshot, sourceAt),
    author: (selection) => propose(selection),
    judge: (proposal) => {
      if (proposal.skip) return proposal;
      const { updated, checks } = checkRepair(proposal, sourceAt(proposal.issue.file));
      const candidate = join(dir, 'candidate.mjs');
      writeFileSync(candidate, updated + '\n');
      invoke(dir, process.execPath, ['--check', candidate]);
      return {
        issue: proposal.issue.key,
        file: proposal.issue.file,
        line: proposal.issue.line,
        original: proposal.original,
        replacement: proposal.replacement,
        checks,
      };
    },
    reporter: (data) => ({ ...data, status: data.skip ? 'reviewed' : 'held', revision }),
  });
  console.log(JSON.stringify(result));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await review();
