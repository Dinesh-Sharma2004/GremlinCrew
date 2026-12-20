import { queueView } from './queue-view.mjs';
import { mkdirSync, existsSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { design, repairAdvice } from './designer.mjs';
import { processFile } from './crew.mjs';
import { journal, load, save } from './journal.mjs';
import { due, nextState, reviewVersion } from './pending-state.mjs';
import { providerBlocked } from './provider.mjs';
import { isTransient } from './retry.mjs';
import { triage, fragileCase } from './triage.mjs';
import { survived } from './gremlin.mjs';
import { git } from './process.mjs';
import { acceptsArguments } from './contract.mjs';

export function planFollowUp(row, source, cases) {
  const decision = triage(row, source, cases);
  const prior = new Set(row.verdict?.gains ?? []);
  const valid = cases.filter((test) => acceptsArguments(source, test.args) && !fragileCase(test));
  return {
    ...decision,
    before: row.before,
    focus(before) {
      const survivors = before.filter((m) => survived(m) && m.mutator !== 'StringLiteral');
      const preferred = survivors.filter((m) => prior.has(m.key));
      return (preferred.length ? preferred : survivors).slice(0, 3);
    },
    valid: decision.action === 'revise' && valid.length < cases.length ? valid : [],
  };
}

export function guidedAuthor(plan, prior, ask = design) {
  return async (req) => {
    const feedback = [plan.feedback, prior?.reason, ...req.feedback].filter(Boolean);
    if (plan.valid.length && !req.feedback.length && !prior?.attempts) return structuredClone(plan.valid);
    req.log('automatic_revision', { line: req.before[0]?.line, round: (prior?.attempts ?? 0) + 1 });
    const cases = await ask({ ...req, feedback });
    return cases.filter((entry) => !fragileCase(entry));
  };
}

function classify(row) {
  if (
    row.status === 'held' &&
    row.passes === 3 &&
    row.clean &&
    row.verdict?.gains?.length &&
    !row.verdict.reason
  )
    return { kind: 'verified', reason: 'Three suite passes and a strict mutation gain. Local review only.' };
  if (row.status === 'clean' && row.before.length)
    return { kind: 'verified', reason: 'Baseline now conclusive. All mutants detected.' };
  const hard = [
    'inconclusive',
    'unsupported',
    'not a callable',
    'No mutations',
    'Unexpected diff',
    'Lost a previously',
    'sets differ',
  ];
  const blocked = hard.some((s) => row.reason?.toLowerCase().includes(s.toLowerCase()));
  return { kind: blocked ? 'blocked' : 'retry', reason: row.reason || 'No verified patch' };
}

function contextFor(shift, row) {
  const { dir, settings } = shift;
  if (!/^[a-f0-9]{12}$/.test(row.key) || !/^src\/[\w-]+\.(?:js|ts)$/.test(row.file))
    throw Error('Invalid follow-up receipt path');
  if (row.status !== 'error' && row.revision !== settings.revision) throw Error('Receipt revision changed');
  const folder = join(dir, row.key);
  const cases = load(join(folder, 'proposal-0.json'))?.cases ?? [];
  const source = git(settings.target, 'show', settings.revision + ':' + row.file);
  const plan = planFollowUp(row, source, cases);
  if (
    ['revise', 'replay'].includes(plan.action) &&
    !isDeepStrictEqual(load(join(folder, 'baseline.json')), row.before)
  )
    throw Error('Original baseline does not match receipt');
  return { ...plan, source };
}

function outcomeOfError(error) {
  if (providerBlocked(error) || isTransient(error))
    return { kind: 'provider', reason: 'Temporary service failure. Retry from saved checkpoint.' };
  if (error.message === 'Follow-up budget reached') throw error;
  if (error.message === 'The unchanged suite is failing') return { kind: 'blocked', reason: error.message };
  return { kind: 'blocked', reason: 'Verification failed. Inspect the isolated checkout and event log.' };
}

function planForRound(task, root, attempt) {
  const { plan, row } = task;
  if (attempt === 0 || plan.action !== 'replay') return plan;
  const previous = load(join(root, row.key, 'round-0', 'receipt.json'));
  if (
    previous?.revision !== row.revision ||
    previous.file !== row.file ||
    !previous.replay?.retryBaseline ||
    !previous.before?.length
  )
    throw Error('Missing remeasured baseline');
  return { ...plan, action: 'revise', before: previous.before };
}

async function repairOne(task, state, ctx) {
  const { row, plan } = task;
  const { settings, root, deadline, now, processItem, ask } = ctx;
  const attempt = state?.attempts ?? 0;
  const key = row.key;
  const dir = join(root, key, 'round-' + attempt);
  const dest = join(dir, 'receipt.json');
  mkdirSync(dir, { recursive: true });
  const saved = load(dest);
  if (saved) return classify(saved);
  const result = await processItem({
    id: 'followup-' + attempt,
    dir,
    key,
    target: settings.target,
    revision: settings.revision,
    item: { file: row.file, issues: row.issues ?? [] },
    now,
    deadline,
    deep: true,
    author: guidedAuthor(plan, state, ask),
    followUp: planForRound(task, root, attempt),
  });
  save(dest, result);
  return classify(result);
}

// Older prompts could make a valid reply impossible. Allow one corrected attempt
// only if the final round never reached an executable probe.
function retryFormat(folder, state) {
  if (state?.status !== 'blocked' || state.attempts !== 2 || state.version !== undefined) return state;
  const last = load(join(folder, 'round-1', 'receipt.json'));
  const trials = last?.probes?.flatMap((p) => p.trials) ?? [];
  if (
    last?.status !== 'rejected' ||
    last.passes ||
    !trials.length ||
    !trials.every(
      (reason) =>
        typeof reason === 'string' &&
        reason.startsWith('Tirion returned invalid test data:') &&
        repairAdvice(reason),
    )
  )
    return state;
  const updated = { ...state, status: 'retry', reason: repairAdvice(trials[0]), version: reviewVersion };
  save(join(folder, 'state.json'), updated);
  return updated;
}

function reviewSaved(root, row, plan) {
  const folder = join(root, row.key);
  const state = load(join(folder, 'state.json'));
  if (state?.status !== 'verified') return retryFormat(folder, state);
  const previous = join(folder, 'round-' + state.attempts);
  const receipt = load(join(previous, 'receipt.json'));
  if (receipt?.status === 'clean') return state;
  const cases = load(join(previous, 'proposal-0.json'))?.cases ?? [];
  if (
    receipt?.status === 'held' &&
    cases.length &&
    cases.every((entry) => acceptsArguments(plan.source, entry.args) && !fragileCase(entry))
  )
    return state;
  const updated = nextState(
    state,
    {
      kind: 'retry',
      reason:
        'Previous inputs no longer pass validation. Use nonnegative whole numbers for counts and check documented types.',
    },
    0,
  );
  save(join(folder, 'state.json'), updated);
  return updated;
}

function scan(shift, root) {
  const tasks = [];
  const overview = [];
  for (const row of shift.report.rows) {
    const plan = contextFor(shift, row);
    const entry = {
      file: row.file,
      key: row.key,
      action: plan.action,
      reason: plan.reason,
      finding: plan.reason,
    };
    overview.push(entry);
    if (['revise', 'replay', 'resume'].includes(plan.action)) {
      const state = reviewSaved(root, row, plan);
      tasks.push({ row, plan, state, entry });
    }
  }
  tasks.sort((a, b) => Number(a.plan.action === 'replay') - Number(b.plan.action === 'replay'));
  return { tasks, overview };
}

function snapshot(ctx) {
  const { root, overview, tasks } = ctx;
  const byKey = new Map(tasks.map((t) => [t.row.key, t.state]));
  const items = overview.map((e) => ({ ...e, status: e.action, ...byKey.get(e.key) }));
  const counts = {};
  for (const { status } of items) counts[status] = (counts[status] ?? 0) + 1;
  const summary = { revision: ctx.settings.revision, counts, items };
  save(join(root, 'summary.json'), summary);
  writeFileSync(join(root, 'index.tmp'), queueView(summary));
  renameSync(join(root, 'index.tmp'), join(root, 'index.html'));
  return summary;
}

async function advance(task, ctx) {
  const { row, plan } = task;
  ctx.log('followup_decision', {
    file: row.file,
    action: plan.action,
    reason: task.state?.reason || plan.reason,
  });
  let outcome;
  try {
    outcome = await repairOne(task, task.state, ctx);
  } catch (error) {
    outcome = outcomeOfError(error);
  }
  const next = { ...nextState(task.state, outcome, ctx.now()), version: reviewVersion };
  save(join(ctx.root, row.key, 'state.json'), next);
  task.state = next;
  ctx.log('followup_outcome', { file: row.file, ...next });
  snapshot(ctx);
  return next;
}

export async function drain(ctx) {
  for (;;) {
    const now = ctx.now();
    if (now >= ctx.deadline) break;
    const task = ctx.tasks.find((t) => due(t.state, now));
    if (task) {
      const state = await advance(task, ctx);
      if (state.status === 'waiting') {
        if (state.nextAt >= ctx.deadline) break;
        await ctx.sleep(Math.max(0, state.nextAt - ctx.now()));
      }
      continue;
    }
    const wake = Math.min(
      ...ctx.tasks.filter((t) => t.state?.status === 'waiting').map((t) => t.state.nextAt),
    );
    if (wake >= ctx.deadline) break;
    await ctx.sleep(wake - now);
  }
  return snapshot(ctx);
}

// The CLI already owns the same target lock for both the initial pass and repair.
export async function followUp(
  shift,
  { now = Date.now, sleep = pause, processItem = processFile, ask } = {},
) {
  const { settings, deadline, dir } = shift;
  if (settings.example || settings.characterize || shift.publish || !settings.deep) return;
  const root = join(dir, 'follow-up');
  const summary = join(root, 'summary.json');
  if (load(join(root, 'finished.json'))?.version === reviewVersion && existsSync(summary))
    return load(summary);
  if (git(settings.target, 'rev-parse', 'HEAD') !== settings.revision)
    throw Error('Target revision changed before follow-up');
  const { log } = journal(root);
  const ctx = { root, log, settings, now, deadline, processItem, ask, sleep, ...scan(shift, root) };
  snapshot(ctx);
  const report = await drain(ctx);
  if (ctx.tasks.every((t) => ['blocked', 'verified'].includes(t.state?.status)))
    save(join(root, 'finished.json'), { version: reviewVersion, counts: report.counts });
  log('followup_summary', report.counts);
  return report;
}
