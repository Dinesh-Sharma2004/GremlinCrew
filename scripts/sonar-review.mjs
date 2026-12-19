import { join } from 'node:path';

import { conduct } from '../src/workflow.mjs';
import { journal, load } from '../src/journal.mjs';
import { memo } from '../src/crew.mjs';

export async function runReview({ dir, id, scout, gremlin, author, judge, reporter }) {
  const { log, checkpoint, onEvent } = journal(dir);
  const task = memo(dir, id, log);
  const roles = ['scout', 'gremlin', 'author', 'judge', 'reporter'];
  const operations = { scout, gremlin, author, judge, reporter };
  const outputFile = (role) => join(dir, `${role}.json`);

  let state = checkpoint();

  if (state?.phase === 'finished') {
    return load(outputFile('reporter'));
  }

  if (state?.phase === 'failed') {
    state = undefined;
  }

  const model = {
    id: 'sonar-review',
    supports: ['text'],

    async generate(req) {
      const role = req.agent.id;
      const index = roles.indexOf(role);

      if (index === -1) {
        throw new Error('Unknown review agent');
      }

      const prior = index > 0 ? roles[index - 1] : null;

      if (prior) {
        const message = req.messages.findLast((message) => message.role === 'user');
        const expected = `${id}/${prior}`;

        if (typeof message?.content !== 'string' || !message.content.includes(expected)) {
          throw new Error(`Missing handoff: ${expected}`);
        }
      }

      await task(role, async () => {
        const input = prior ? load(outputFile(prior)) : null;
        const output = await operations[role](input);

        if (output === null || typeof output !== 'object') {
          throw new TypeError(`Invalid output: ${id}/${role}`);
        }

        return output;
      });

      return { content: `${id}/${role}` };
    },
  };

  const result = await conduct({
    id,
    model,
    checkpoint: state,
    onEvent,
    journalFile: join(dir, 'omega-journal.json'),
  });

  if (result.status !== 'succeeded' || checkpoint()?.phase !== 'finished') {
    throw new Error(`Review failed: ${id}`);
  }

  return load(outputFile('reporter'));
}
