import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { existsSync, readFileSync } from 'node:fs';
import { askTirion } from '../src/tirion.mjs';

function transport(reply) {
  return (binary, args, options) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    child.kill = (signal) => assert.equal(signal, 'SIGKILL');
    child.stdin.on('data', (data) => reply({ child, binary, args, options, prompt: data.toString() }));
    return child;
  };
}
test('Tirion Build receives a prompt over stdin, no tool access or delivery credentials', async () => {
  const env = {
    TIRION_BIN: 'local-tirion',
    GREMLIN_WEBHOOK_URL: 'private',
    SONAR_TOKEN: 'private',
    GH_TOKEN: 'private',
    GITHUB_TOKEN: 'private',
    TIRION_BUILD_PROVIDER_PROFILE: 'chatgpt',
  };
  let cwd;
  const launch = transport(({ child, binary, args, options, prompt }) => {
    cwd = options.cwd;
    assert.equal(binary, env.TIRION_BIN);
    assert.equal(options.shell, false);
    assert.equal(prompt, 'untrusted input');
    assert.equal(args[args.indexOf('--deny-tool') + 1], '*');
    assert.equal(args[args.indexOf('--mode') + 1], 'build');
    assert.equal(args[args.indexOf('--prompt') + 1], '-');
    assert.equal(args.includes(prompt), false);
    assert.equal(Object.values(options.env).includes('private'), false);
    assert.equal(options.env.TIRION_BUILD_PROVIDER_PROFILE, 'chatgpt');
    assert.match(readFileSync(args[args.indexOf('--instructions-file') + 1], 'utf8'), /No tools/);
    child.stdout.write(' [1,');
    child.stdout.write('2] ');
    child.emit('close', 0);
  });
  assert.equal(await askTirion('untrusted input', env, 'test', launch), '[1,2]');
  assert.ok(!existsSync(cwd));
  assert.equal(env.GITHUB_TOKEN, 'private');
});
test('Tirion response caps, unavailable processes and empty output fail without exposing provider diagnostics', async () => {
  for (const [reply, pattern] of [
    [({ child }) => child.emit('error', Error('private')), /Could not start/],
    [({ child }) => child.stdin.emit('error', Error('private')), /input closed/],
    [({ child }) => child.emit('close', 0), /empty output/],
    [({ child }) => child.stdout.write('x'.repeat(65537)), /too large/],
    [
      ({ child }) => {
        child.stderr.write('output-cap violation private');
        child.emit('close', 1);
      },
      /response budget/,
    ],
    [
      ({ child }) => {
        child.stderr.write('max_tokens private');
        child.emit('close', 1);
      },
      /response budget/,
    ],
  ]) {
    await assert.rejects(
      askTirion('x', {}, 'sonar', transport(reply)),
      (e) => pattern.test(e.message) && !e.message.includes('private'),
    );
  }
});

test('Quota and bad credentials stop promptly while temporary limits get bounded retries', async () => {
  const { isTransient } = await import('../src/retry.mjs');
  const { providerBlocked } = await import('../src/provider.mjs');
  for (const [diagnostic, temporary] of [
    ['status=429 quota exhausted; resets in 8d', false],
    ['The usage limit has been reached', false],
    ['insufficient_quota', false],
    ['unauthorized HTTP 401', false],
    ['HTTP 403', false],
    ['model not found', false],
    ['unrecognized failure', false],
    ['model foo HTTP 429', true],
    ['rate limited', true],
    ['HTTP 502', true],
    ['ECONNRESET', true],
  ]) {
    const launch = transport(({ child }) => {
      child.stderr.write('private ' + diagnostic);
      child.emit('close', 1);
    });
    await assert.rejects(askTirion('x', {}, 'test', launch), (e) => {
      assert.equal(e.message.includes('private'), false);
      assert.equal(isTransient(e), temporary);
      assert.equal(providerBlocked(Error(e.message)), !temporary);
      return true;
    });
  }
});
