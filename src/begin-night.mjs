import { resolve, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { git } from './process.mjs';
import { makePermit, approvalText, authorize } from './permit.mjs';
import { github, preflight } from './night-access.mjs';
import { targetFolder } from './local-paths.mjs';
import { checkRunningTarget } from './night.mjs';
import { verifiedTarget } from './verified-target.mjs';
import { save } from './journal.mjs';

async function confirm(prompt) {
  const question = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await question.question(prompt);
  } finally {
    question.close();
  }
}
export async function begin({
  runs = resolve('runs'),
  mode = 'local',
  hours = 8,
  ask = confirm,
  clock = Date.now,
  check = preflight,
  connect = github,
  target = targetFolder(process.env.GREMLIN_TARGET),
} = {}) {
  const revision = git(target, 'rev-parse', 'HEAD');
  const permit = makePermit({ now: clock(), target, revision, hours, mode });
  mkdirSync(runs, { recursive: true });
  checkRunningTarget(runs, target);
  const api = mode === 'local' ? null : connect({ runs, permit });
  if (api) {
    const head = (await api('git/ref/heads/main')).object.sha;
    permit.target = verifiedTarget(runs, target, head);
    permit.revision = head;
    if (target !== permit.target) checkRunningTarget(runs, permit.target);
  }
  const snapshot = await check(permit, api);
  console.log('Target', permit.repo, permit.base, permit.revision);
  console.log('Time limit', hours, 'hours. Open reliability findings', snapshot.issues.length);
  console.log('Local Omega and Tirion review, mutation testing and a morning report.');
  if (mode !== 'local')
    console.log(
      'One new crew branch and PR. Hosted tests and SonarQube on the fork. Safe conflict retries only.',
    );
  if (mode === 'merge')
    console.log('One verified merge is allowed. Ambiguous conflicts and failures stay unmerged.');
  console.log('To authorize this session, enter the exact sentence below.');
  const answer = await ask(approvalText(permit) + '\n> ');
  permit.started = clock();
  permit.deadline = permit.started + hours * 3600000;
  authorize(runs, permit, answer);
  save(join(runs, permit.id, 'preflight.json'), {
    revision: permit.revision,
    analysis: snapshot.analysis,
    issues: snapshot.issues.length,
  });
  console.log('Authorized shift', permit.id, 'until', new Date(permit.deadline).toLocaleString());
  return permit;
}
