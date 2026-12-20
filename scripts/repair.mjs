import { repairGate } from '../src/repair-gate.mjs';
import { save } from '../src/journal.mjs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareShift } from '../src/cli.mjs';
import { reliabilitySnapshot } from '../src/remote.mjs';
import { runReliability } from '../src/reliability-workflow.mjs';

export async function repairCurrent({
  project = process.env.SONAR_PROJECT_KEY,
  prepare = prepareShift,
  scan = reliabilitySnapshot,
  run = runReliability,
} = {}) {
  if (!project) return 'unconfigured';
  const shift = prepare({ night: true });
  if (shift.skip && !shift.completed) return 'busy';
  const revision = shift.revisionAtStart;
  const snapshot = await scan(project, revision);
  if (!snapshot.issues.length) return 'clear';
  const result = await run({ target: shift.target, revision, project, runs: resolve('runs'), snapshot });
  if (result.files?.length) {
    const folder = resolve('runs', result.id);
    const evidence = await repairGate(result, resolve(folder, 'work'));
    save(resolve(folder, 'publication.json'), evidence);
    Object.assign(result, evidence);
  }
  console.log('Reliability report', result);
  return result.id;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  console.log(await repairCurrent());
