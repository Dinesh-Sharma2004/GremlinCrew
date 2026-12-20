import { git } from './process.mjs';
import { join } from 'node:path';
import { load, save } from './journal.mjs';
const workflow = 'overnight-gate.yml';
const path = 'actions/workflows/' + workflow;
export function scanTitle({ head, base, pull }) {
  return 'Crew ' + head + ' on ' + base + ' PR ' + pull;
}

export async function scanStatus(ctx, inputs) {
  const { api, dir, now, log } = ctx;
  const key = join(dir, 'scan-' + inputs.head + '-' + inputs.pull + '.json');
  const state = load(key, { launches: 0 });
  const title = scanTitle(inputs);
  const listing = await api(path + '/runs?event=workflow_dispatch&branch=main&per_page=100');
  const found = listing.workflow_runs.find(
    (r) =>
      r.display_title === title &&
      r.event === 'workflow_dispatch' &&
      r.head_branch === 'main' &&
      r.actor?.login === ctx.permit.repo.split('/')[0],
  );
  if (found) {
    const remote = await api('control/contents/.github/workflows/' + workflow + '?ref=' + found.head_sha);
    const local = ctx.workflowHash ?? git(process.cwd(), 'rev-parse', 'HEAD:.github/workflows/' + workflow);
    if (remote.sha !== local) throw Error('Verification workflow changed');
    const result = {
      ...inputs,
      status: found.status,
      conclusion: found.conclusion,
      url: found.html_url,
      id: found.id,
    };
    save(key, { ...state, ...result });
    if (found.status === 'completed' && found.conclusion !== 'success' && (state.reruns ?? 0) < 1) {
      save(key, { ...state, ...result, reruns: 1 });
      log('retry_scan', { id: found.id });
      await api('actions/runs/' + found.id + '/rerun', 'POST', {});
      return { ...result, status: 'queued', conclusion: null };
    }
    return result;
  }
  if (state.id) throw Error('Recorded scan is no longer visible');
  if (state.launches >= 2) throw Error('Scan launch limit reached');
  if (!state.launches || now() - state.sent > 5 * 60000) {
    save(key, { launches: state.launches + 1, sent: now() });
    log('scan_requested', { ...inputs });
    await api(path + '/dispatches', 'POST', { ref: 'main', inputs });
  }
  return { ...inputs, status: 'queued' };
}
