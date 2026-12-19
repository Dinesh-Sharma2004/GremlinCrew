// This run replays bounded inputs through the real comparison functions without any external service.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { conduct } from '../src/workflow.mjs';
import { journal, save } from '../src/journal.mjs';
import { cases, observe, compare } from './cases.mjs';
import { design } from '../src/designer.mjs';
import { verifiedGate } from '../src/remote.mjs';

const revision = 'fdadc10bd0b57ea97470fde2f95b66ce0210f3c6';
const id = 'edge-' + Date.now();
const dir = resolve('runs', id);
if (existsSync(dir)) throw Error('Use a new run ID.');
const base = join(dir, 'original');
mkdirSync(base, { recursive: true });
const { onEvent, log } = journal(dir);
const local = { design, verifiedGate };
const observations = {};
const runAll = (impl, original) => Promise.all(cases.map((row) => observe(row, impl, original)));
const digest = () => {
  const h = createHash('sha256');
  for (const f of ['src/designer.mjs', 'src/remote.mjs', 'scenarios/cases.mjs', 'scenarios/job-stream.mjs'])
    h.update(readFileSync(f));
  return h.digest('hex');
};
const build = digest();
const roles = {
  async scout() {
    // Resolve only known files from the reviewed historical commit. The user's checkout stays intact.
    for (const name of ['designer', 'remote', 'tirion', 'gremlin', 'retry']) {
      const source = execFileSync('git', ['show', revision + ':src/' + name + '.mjs'], { windowsHide: true });
      writeFileSync(join(base, name + '.mjs'), source);
    }
    save(join(dir, 'cases.json'), cases);
    return { cases: cases.length };
  },
  async gremlin() {
    const original = {};
    for (const name of ['designer', 'remote'])
      Object.assign(original, await import(pathToFileURL(join(base, name + '.mjs')).href));
    observations.before = await runAll(original, true);
    save(join(dir, 'before.json'), observations.before);
    return { baseline: revision.slice(0, 7) };
  },
  async author() {
    // This is a deterministic replay of Tirion's previously authored fixes, not a fresh model request.
    observations.after = await runAll(local, false);
    save(join(dir, 'after.json'), observations.after);
    return { candidate: build.slice(0, 12) };
  },
  async judge() {
    if (build !== digest()) throw Error('Inputs changed during comparison.');
    observations.results = cases.map((item, i) =>
      compare(item, observations.before[i], observations.after[i]),
    );
    save(join(dir, 'decisions.json'), observations.results);
    return { correct: observations.results.filter((row) => row.correct).length };
  },
  async reporter() {
    const report = {
      at: new Date().toISOString(),
      revision: revision.slice(0, 7),
      build,
      results: observations.results,
    };
    save(join(dir, 'comparison.json'), report);
    return { cases: report.results.length };
  },
};
const model = {
  id: 'edge-comparison',
  supports: ['text'],
  async generate(req) {
    const role = req.agent.id;
    if (!Object.hasOwn(roles, role)) throw Error('Unknown workflow role');
    log('start', { step: role });
    const result = await roles[role]();
    log('done', { step: role, ...result });
    return { content: JSON.stringify(result) };
  },
};
const run = await conduct({ id, model, onEvent, journalFile: join(dir, 'omega-journal.json') });
const checkpoint = JSON.parse(readFileSync(join(dir, 'checkpoint.json'), 'utf8'));
if (run.status !== 'succeeded' || checkpoint.phase !== 'finished') throw Error('Incomplete comparison');
const report = JSON.parse(readFileSync(join(dir, 'comparison.json'), 'utf8'));
report.steps = checkpoint.completedNodeIds;
save(join(dir, 'comparison.json'), report);
save(resolve('studio/scenarios.json'), report);
for (const group of new Set(report.results.map((row) => row.group))) {
  const selected = report.results.filter((r) => r.group === group);
  console.log(
    group,
    selected.filter((r) => r.wasCorrect).length,
    '→',
    selected.filter((r) => r.correct).length,
    'of',
    selected.length,
  );
}
console.log('Saved', id, report.steps.join(' > '));
if (report.results.some((r) => !r.correct)) process.exitCode = 1;
