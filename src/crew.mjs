import { join, basename, extname } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { journal, load, save } from './journal.mjs';
import { conduct } from './workflow.mjs';
import { checkout, git, commit, suite, mutate } from './process.mjs';
import { design } from './designer.mjs';
import { compile } from './author.mjs';
import { describe, survived, inconclusiveReason } from './gremlin.mjs';
import { judge, guard } from './judge.mjs';
import { createProbe, explore, observeOriginal } from './probes.mjs';
import { replayTimeouts } from './replay.mjs';
import { eligible } from './night.mjs';
import { requiresCallback, returnsCallback } from './contract.mjs';
import { invalidProposal } from './retry.mjs';

export function memo(dir, key, log) {
  return async function once(step, task) {
    const dest = join(dir, step + '.json');
    const event = { step, key: key + ':' + step };
    if (existsSync(dest)) {
      log('reuse', event);
      return load(dest);
    }
    log('start', event);
    const result = await task();
    save(dest, result);
    log('done', event);
    return result;
  };
}
export function createCrew({
  target,
  revision,
  item,
  id,
  key,
  dir,
  example,
  publish,
  deep = false,
  characterize = false,
  now = Date.now,
  deadline = Infinity,
  author = design,
  afterStep,
  followUp,
}) {
  if (followUp && publish) throw Error('Follow-up verification requires a local checkout');
  const { file } = item;
  const work = join(dir, 'work');
  const branch = 'gremlin/' + id + '-' + key;
  const path = 'test/gremlin-' + basename(file, extname(file)) + '-' + key.slice(0, 6) + '.test.js';
  const { log, checkpoint, onEvent } = journal(dir);
  const once = memo(dir, file + '@' + revision, log);
  const read = (name) => load(join(dir, name + '.json'));
  const base = {
    ...item,
    key,
    revision,
    path,
    branch,
    characterize,
    passes: 0,
    clean: false,
    gate: 'unconfigured',
    pr: null,
    attempts: [],
    before: [],
    verdict: null,
  };
  const receipt = () => read('judge');
  const stop = (row, status, reason) => ({ ...row, status, reason });
  const measure = (step) =>
    once(step, () => {
      const { report, output } = mutate(work, file, join(dir, step));
      return describe(report, file, output);
    });
  async function scout() {
    checkout(target, work, revision, branch);
    if (existsSync(join(work, path))) throw Error('Generated test path is already occupied');
    if (!suite(work, join(dir, 'original.log'))) throw Error('The unchanged suite is failing');
    return item;
  }
  async function baseline() {
    if (!followUp?.before?.length) return measure('baseline');
    if (followUp.action === 'replay') {
      if (git(work, 'rev-parse', 'HEAD') !== revision) throw Error('Replay revision changed');
      const replay = await once('replay', () =>
        replayTimeouts({ work, file, before: followUp.before, once, log, deadline, now }),
      );
      if (replay.retryBaseline) return measure('baseline');
    }
    log('reuse_baseline', { file, mutations: followUp.before.length });
    return followUp.before;
  }
  async function gremlin() {
    const before = await baseline();
    log('mutants', { count: before.length, survivors: before.filter(survived).length });
    return before;
  }
  const inconclusive = (before) => before.some((m) => !survived(m) && m.status !== 'Killed');
  async function investigate(before) {
    const source = readFileSync(join(work, file), 'utf8');
    const probe = createProbe({ dir, work, file, source, characterize });
    const result = await explore({
      author,
      source,
      file,
      before: followUp ? followUp.focus(before) : before,
      once,
      log,
      deadline,
      probe,
      now,
      characterize,
      issues: item.issues,
    });
    log('investigation', { probed: result.probes.length, cases: result.cases.length });
    if (result.error) return result;
    return { ...result, code: compile(file, result.cases) };
  }
  async function request(attempt, feedback = []) {
    const before = read('gremlin');
    if (!eligible(before)) {
      log('author_skipped', { reason: inconclusive(before) ? 'inconclusive baseline' : 'no survivors' });
      return { skip: true };
    }
    const subjectSource = readFileSync(join(work, file), 'utf8');
    if (returnsCallback(subjectSource))
      return { error: 'Unsupported result. A returned function cannot be represented as JSON' };
    if (requiresCallback(subjectSource)) {
      return { error: 'Unsupported input. A required callback cannot be supplied as JSON' };
    }
    if (deep && attempt === 0) return once('proposal-0', () => investigate(before));

    return once('proposal-' + attempt, async () => {
      let cases;
      try {
        cases = await author({
          source: subjectSource,
          file,
          before,
          feedback,
          issues: item.issues,
          example,
          characterize,
          log,
        });
      } catch (e) {
        if (!invalidProposal(e)) throw e;
        return { error: e.message };
      }
      if (!cases.length)
        return { error: 'No concrete counterexample proposed. Check for equivalent behavior' };
      try {
        observeOriginal({ dir, work, file, source: subjectSource }, cases, {
          characterize,
        });
      } catch (error) {
        if (error.code) throw error;
        return { error: 'Original check failed. ' + error.message };
      }
      const code = compile(file, cases);
      log('test_design', { attempt, mode: example ? 'example' : 'tirion', cases: cases.length });
      return { code, cases };
    });
  }
  async function evaluate(attempt, code, before) {
    const stamp = 'try-' + attempt;
    await once(stamp + '-stage', () => {
      writeFileSync(join(work, path), code);
      git(work, 'add', '--', path);
      return { path };
    });
    const safe = () => guard(work, revision, path, code);
    let passes = 0,
      after = [];
    if (safe()) {
      for (let n = 1; n <= 3; n++) {
        const name = stamp + '-suite-' + n;
        if (!(await once(name, () => suite(work, join(dir, name + '.log'))))) break;
        passes++;
      }
      if (passes === 3 && safe()) {
        if (afterStep) await afterStep('before-retest', dir);
        after = await measure(stamp + '-mutation');
      }
    }
    const clean = safe();
    const verdict = judge(before, after, passes, clean);
    const result = { attempt, passes, clean, after, verdict, code };
    if (verdict.reason) return result;
    const revisionId = await once(stamp + '-commit', () => {
      if (git(work, 'diff', '--cached', '--name-only'))
        return commit(work, 'Exercise surviving mutations in ' + file);
      return git(work, 'rev-parse', 'HEAD');
    });
    if (!safe()) throw Error('Diff changed during commit');
    return { ...result, commit: revisionId, tree: git(work, 'rev-parse', 'HEAD^{tree}') };
  }
  function recordLateFailure(row, issues) {
    const attempt = row.attempt;
    if (!publish || !Number.isInteger(attempt) || attempt < 0 || attempt > 2)
      throw Error('Invalid gate retry');
    const prior = read('remote-' + attempt);
    const local = read('verdict-' + attempt);
    if (!local?.tree || row.tree !== local.tree || prior?.gate !== 'pending' || prior.pr !== row.pr)
      throw Error('Gate does not match a saved draft');
    save(join(dir, 'late-gate-' + attempt + '.json'), { ...prior, gate: 'ERROR', issues });
    return assess();
  }

  async function assess() {
    const before = read('gremlin');
    let row = { ...base, before, gate: publish ? 'pending' : 'unconfigured' };
    const initial = read('author');
    if (initial.probes) row.probes = initial.probes;
    if (followUp?.action === 'replay') row.replay = read('replay');
    const uncertainty = inconclusiveReason(before);
    if (uncertainty) return stop(row, 'rejected', uncertainty);
    if (!before.length) return stop(row, 'rejected', 'No mutations available to measure');
    if (!before.some(survived)) return stop(row, 'clean', 'Existing tests caught all mutations');
    if (deep && now() >= deadline) return stop(row, 'rejected', 'Time budget reached before verification');
    let feedback = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const proposal = attempt === 0 ? initial : await request(attempt, feedback);
      if (proposal.error) return stop(row, 'rejected', proposal.error);
      const local = await once('verdict-' + attempt, () => evaluate(attempt, proposal.code, before));
      const previousBlob = row.commit ? git(work, 'rev-parse', row.commit + ':' + path) : undefined;
      row = { ...row, ...local, previousBlob };
      if (local.verdict.reason) return stop(row, 'rejected', local.verdict.reason);
      if (!publish)
        return stop(row, 'held', 'Local checks passed. Publication is off and no PR gate was verified.');
      const result =
        read('late-gate-' + attempt) ?? (await once('remote-' + attempt, () => publish(row, log)));
      row = { ...row, gate: result.gate, pr: result.pr };
      if (result.ready && result.gate === 'OK') return stop(row, 'ready', null);
      if (result.gate !== 'ERROR')
        return stop(row, 'held', 'Awaiting a matching SonarQube gate on the draft head');
      feedback = result.issues ?? [];
      row.attempts.push({ attempt, reason: 'SonarQube failed', issues: feedback });
      log('sonar_reject', { attempt, issues: feedback.length });
    }
    return stop(row, 'rejected', 'SonarQube failed after two revisions');
  }
  const steps = { scout, gremlin, author: () => request(0), judge: assess, reporter: () => receipt() };
  const model = {
    id: 'gremlin-crew',
    supports: ['text'],
    async generate(req) {
      const role = req.agent.id;
      const order = Object.keys(steps);
      const index = order.indexOf(role);
      if (index < 0) throw Error('Unknown agent');
      if (index > 0) {
        const token = req.messages.filter((m) => m.role === 'user').at(-1).content;
        if (!token.includes(key + '/' + order[index - 1])) throw Error('Invalid Omega handoff for ' + role);
      }
      const result = await once(role, steps[role]);
      return {
        content:
          key +
          '/' +
          role +
          ' ' +
          JSON.stringify({ file, status: result.status, risk: result.risk, mutants: result.length }),
      };
    },
  };
  return { model, checkpoint, onEvent, log, read, recordLateFailure };
}

export async function processFile(options) {
  const {
    dir,
    key,
    item: { file },
  } = options;
  const { model, checkpoint, onEvent, log, read } = createCrew(options);
  const last = checkpoint();
  const cp = last?.phase === 'failed' ? null : last;
  if (last?.phase === 'failed') log('retry', { file, completed: last.completedNodeIds });
  if (cp?.phase !== 'finished') {
    log(cp ? 'resume' : 'begin', { file, next: cp?.nextNodeIds ?? [] });
    const run = await conduct({
      model,
      checkpoint: cp,
      id: key,
      onEvent: (e) => {
        if (e.kind === 'workflow.checkpointed' && e.checkpoint.phase === 'failed') {
          save(join(dir, 'failure.json'), e.checkpoint);
          log('workflow_failure', { file });
          return;
        }
        onEvent(e);
      },
      journalFile: join(dir, 'omega-journal.json'),
    });
    if (run.status !== 'succeeded') {
      const failed = Object.values(load(join(dir, 'failure.json'))?.state?.steps ?? {}).find(
        (node) => node.status === 'failed',
      );
      throw Error(failed?.error ?? run.error?.message ?? 'Omega workflow failed');
    }
    log('complete', { file });
  }
  if (!read('reporter')) throw Error('Missing final receipt');
  return read('reporter');
}
