import { parseArgs } from 'node:util';
import { resolve, join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { begin } from '../src/begin-night.mjs';
import { inspectPermit } from '../src/permit.mjs';
import { superviseNight } from '../src/night-supervisor.mjs';

const { values } = parseArgs({
  options: {
    hours: { type: 'string' },
    mode: { type: 'string' },
    resume: { type: 'string' },
    stop: { type: 'string' },
  },
});
const runs = resolve('runs');
if (values.stop) {
  const permit = inspectPermit(runs, values.stop);
  writeFileSync(join(runs, permit.id, 'STOP'), 'Stopped by operator\n');
  console.log('Authorization revoked', permit.id);
} else {
  const id =
    values.resume ??
    (await begin({ runs, hours: Number(values.hours ?? 8), mode: values.mode ?? 'local' })).id;
  inspectPermit(runs, id);
  console.log('Morning report', join(runs, id, 'morning.html'));
  await superviseNight(id, { runs });
}
