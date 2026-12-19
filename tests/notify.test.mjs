import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brief, send } from '../src/notify.mjs';
const report = {
  id: 'night-123',
  queued: 10,
  events: [{ kind: 'shift_finished', elapsedMs: 27000000 }],
  rows: [
    {
      status: 'ready',
      file: 'src/out.js',
      gate: 'OK',
      verdict: { gains: [1, 2] },
      pr: 'https://github.com/team/repo/pull/15',
    },
    { status: 'held', file: 'src/wait.js', gate: 'pending' },
    { status: 'error', file: 'src/fail.js', reason: 'private exception' },
    { status: 'clean' },
    ...['equivalent', 'equivalent', 'equivalent', 'constant', 'constant', 'bounds'].map((reason) => ({
      status: 'rejected',
      reason,
    })),
  ],
};
test('Morning brief includes outcomes, work for review, and a local report link', () => {
  const body = brief(report);
  for (const section of [
    'night-123',
    '10 of 10',
    '7.5h',
    'ready: 1',
    'held: 1',
    'clean: 1',
    'error: 1',
    'rejected: 6',
    '3 × equivalent',
    '2 × constant',
    '1 × bounds',
    'Needs you',
    'src/out.js +2 kills OK ' + report.rows[0].pr,
    'src/wait.js',
    'Failed',
    'src/fail.js',
    'Full report: runs/night-123/index.html',
  ])
    assert.ok(body.includes(section), section);
  assert.ok(!body.includes('private exception'));
  assert.ok(brief({ ...report, rows: [], events: [] }).includes('error: 0'));
});
test('Large briefs preserve the counts, each section and footer within 1900 characters', () => {
  const rows = Array.from({ length: 80 }, () => report.rows).flat();
  rows.push({ status: 'rejected', reason: 'https://private.example/path' });
  const body = brief({ ...report, rows });
  assert.ok(body.length <= 1900);
  for (const text of ['rejected: 481', 'error: 80', 'Needs you', 'Failed', 'Full report:'])
    assert.ok(body.includes(text));
  assert.ok(!body.includes('private.example'));
});
function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gremlin-brief-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('Discord and generic hooks send one payload only after successful delivery', async (t) => {
  for (const [host, key] of [
    ['canary.discord.com', 'content'],
    ['discord.com.invalid', 'text'],
  ]) {
    const dir = directory(t),
      calls = [];
    const env = { GREMLIN_WEBHOOK_URL: 'https://' + host + '/webhook' };
    const fetch = async (url, options) => {
      calls.push({ url, options });
      return { status: 204 };
    };
    await send(report, dir, { env: {}, fetch });
    assert.equal(calls.length, 0);
    await send(report, dir, { env, fetch });
    await send(report, dir, { env, fetch });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, env.GREMLIN_WEBHOOK_URL);
    assert.equal(calls[0].options.method, 'POST');
    assert.deepEqual(JSON.parse(calls[0].options.body), { [key]: brief(report) });
    assert.ok(existsSync(join(dir, 'report.sent')));
  }
});
test('Transport failures leave the report eligible for retry and never expose webhook secrets', async (t) => {
  const dir = directory(t);
  for (const value of ['invalid', 'http://example.org', 'https://a:b@example.org', 'https://example.org']) {
    const env = { GREMLIN_WEBHOOK_URL: value + '/private' };
    await assert.rejects(
      send(report, dir, { env, fetch: async () => ({ status: 503 }) }),
      (e) => !e.message.includes('private'),
    );
  }
  await assert.rejects(
    send(report, dir, {
      env: { GREMLIN_WEBHOOK_URL: 'https://example.org' },
      fetch: async () => {
        throw Error('secret');
      },
    }),
    /delivery failed/,
  );
  assert.equal(existsSync(join(dir, 'report.sent')), false);
});

test('A characterization morning brief carries the review warning', () => {
  assert.ok(
    brief({ ...report, characterize: true }).includes(
      "characterization: expected values are the original's current outputs, review for correctness",
    ),
  );
});
