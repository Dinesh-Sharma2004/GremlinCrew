import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { createOmega } from '@future-agi/omega-core';
import { createCrew } from '../src/crew.mjs';
import { defineCrew } from '../src/workflow.mjs';
import { git } from '../src/process.mjs';
import { rank } from '../src/scout.mjs';

// Only operate on this reviewed benchmark revision. Studio input cannot select a checkout or command.
const file = 'src/approx_equal.js';
const target = resolve(
  process.env.GREMLIN_STUDIO_TARGET ?? fileURLToPath(new URL('../../GremlinTarget/', import.meta.url)),
);
const revision = 'cc130a5adac67d13fe775d98739b6692aaee379a';
const root = fileURLToPath(new URL('../runs/', import.meta.url));
const provider = {
  id: 'gremlin-crew',
  supports: ['text'],
  async generate(req) {
    const role = req.agent.id;
    const previous = req.messages.filter((m) => m.role === 'user').at(-1)?.content;
    const key =
      role === 'scout'
        ? randomBytes(6).toString('hex')
        : /([a-f0-9]{12})\/(?:scout|gremlin|author|judge)\b/.exec(previous)?.[1];
    if (!key) throw Error('Missing Gremlin Crew handoff');
    const id = 'studio-' + key;
    const dir = join(root, id);
    if (git(target, 'rev-parse', 'HEAD') !== revision)
      throw Error('Check out the pinned simple-statistics revision first.');
    const history = git(target, 'log', '-80', '--format=', '--name-only', revision, '--', file);
    const [item] = rank([file], history);
    const { model, read } = createCrew({ target, revision, item, id, key, dir, deep: true });
    const result = await model.generate(req);
    const data = read(role);
    const details = {
      gremlin: () => ({
        survivors: data.filter((m) => m.status === 'Survived' || m.status === 'NoCoverage').length,
      }),
      author: () => ({ cases: data.cases, error: data.error }),
      judge: () => ({ passes: data.passes, testOnly: data.clean, reason: data.reason }),
      reporter: () => ({
        passes: data.passes,
        before: data.verdict?.oldScore,
        after: data.verdict?.newScore,
        newKills: data.verdict?.gains.length,
        reason: data.reason,
        generatedTest: data.code,
        evidence: 'runs/' + id,
      }),
    };
    if (details[role]) return { content: result.content + '\n' + JSON.stringify(details[role]()) };
    return result;
  },
};
export const app = createOmega({ providers: [provider] });
export const workflow = await defineCrew(provider, 'Gremlin Crew');
export default workflow;
