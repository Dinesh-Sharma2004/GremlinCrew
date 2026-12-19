import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attemptFile } from '../src/recover.mjs';
import { isTransient } from '../src/retry.mjs';
test('Transient provider and network failures are distinct from permanent validation failures', () => {
  for (const code of ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'])
    assert.ok(isTransient(new Error('transport', { cause: { code } })));
  for (const msg of [
    'fetch failed',
    'HTTP 429',
    'test returned HTTP 503',
    'Tirion failed or returned empty output. Check provider settings. Exit 1',
    'provider offline',
  ])
    assert.ok(isTransient(new Error(msg)));
  for (const msg of [
    'Tirion exceeded its response budget',
    'Tirion returned invalid test data',
    'Cannot load module',
    'HTTP 409',
    'Could not start Tirion. Check TIRION_BIN.',
  ])
    assert.equal(isTransient(new Error(msg)), false);
  assert.equal(isTransient({ status: 502 }), true);
});
test('File resumes with bounded backoff and preserves key and failure count', async () => {
  let time = 0,
    n = 0;
  const logs = [],
    waits = [];
  const opts = {
    key: 'abc',
    isTransient,
    now: () => time,
    deadline: 1000000,
    sleep: async (ms) => {
      time += ms;
      waits.push(ms);
    },
    log: (event, data) => logs.push({ event, ...data }),
  };
  const run = async () => {
    if (++n < 3) throw Error('HTTP 503');
    return 7;
  };
  assert.equal(await attemptFile(run, opts), 7);
  assert.deepEqual(waits, [300000, 600000]);
  assert.deepEqual(
    logs.map((l) => l.event),
    ['file_error', 'shift_paused', 'file_error', 'shift_paused'],
  );
  assert.equal(logs[2].tries, 2);
  assert.equal(logs[2].key, 'abc');
  n = 0;
  await assert.rejects(attemptFile(run, opts), /HTTP/);
  assert.equal(n, 1);
  n = 0;
  time = 0;
  await assert.rejects(attemptFile(run, { ...opts, tries: 2 }), /HTTP/);
  assert.equal(n, 2);
  await assert.rejects(
    attemptFile(() => {
      throw Error('bad input');
    }, opts),
    /bad input/,
  );
  await assert.rejects(attemptFile(run, { ...opts, tries: 0 }), /attempt count/);
  n = 0;
  time = 0;
  await assert.rejects(
    attemptFile(run, {
      ...opts,
      sleep: async () => {
        time = Infinity;
      },
    }),
    /503/,
  );
  assert.equal(n, 1);
});
