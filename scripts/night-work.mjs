import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { main, readArgs } from '../src/cli.mjs';
import { inspectPermit, assertAllowed, project } from '../src/permit.mjs';
import { processFile } from '../src/crew.mjs';
import { git } from '../src/process.mjs';
import { reliabilitySnapshot } from '../src/remote.mjs';
import { runReliability } from '../src/reliability-workflow.mjs';
import { load, save } from '../src/journal.mjs';
import { existsSync } from 'node:fs';

export async function work(
  id,
  runs = resolve('runs'),
  {
    env = process.env,
    clock = Date.now,
    snapshot: readSnapshot = reliabilitySnapshot,
    repair = runReliability,
    run = main,
  } = {},
) {
  const permit = inspectPermit(runs, id);
  const dir = join(runs, permit.id);
  assertAllowed(runs, permit, 'local', clock());
  if (existsSync(join(dir, 'worker-done.json'))) return;
  const { target, revision, deadline } = permit;
  if (git(target, 'rev-parse', 'HEAD') !== revision) throw Error('Target revision changed');
  env.SONAR_PROJECT_KEY = project;
  delete env.GREMLIN_WEBHOOK_URL;
  delete env.GITHUB_TOKEN;
  const marker = join(dir, 'repairs.json');
  if (!existsSync(marker)) {
    const snapshot = await readSnapshot(project, revision);
    const result = snapshot.issues.length
      ? await repair({ target, revision, project, runs, snapshot })
      : { proposed: 0, held: [], files: [] };
    save(marker, result);
  }
  const workId = permit.id + '-work';
  const hours = (deadline - permit.started) / 3600000;
  const args = readArgs([
    '--config',
    'gremlin.config.json',
    '--target',
    target,
    '--id',
    workId,
    '--hours',
    String(hours),
    '--limit',
    '104',
    '--deep',
    '--no-publish',
    '--no-characterize',
  ]);
  if (args.demo || args.file || args.publish) throw Error('Unexpected overnight settings');
  const now = () => (existsSync(join(dir, 'STOP')) ? deadline : clock());
  assertAllowed(runs, permit, 'local', now());
  await run(args, { now, deadline, processItem: processFile, remote: () => import('../src/remote.mjs') });
  const report = load(join(runs, workId, 'report.json'));
  if (!report || report.revision !== revision) throw Error('Missing overnight results');
  save(join(dir, 'worker-done.json'), {
    completed: report.rows.length,
    planned: report.queued,
    at: clock(),
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await work(process.argv[2]);
