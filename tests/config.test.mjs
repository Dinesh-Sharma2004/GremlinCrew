import test from 'node:test';
import { prepareShift, readArgs, main, sweep } from '../src/cli.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  realpathSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function workspace(t) {
  const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'gremlin-config-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function childEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(GREMLIN_|SONAR_|GITHUB_|GIT_|OPENAI_|TIRION_|NODE_OPTIONS$)/i.test(key)) delete env[key];
  }
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' };
}

function invoke(cwd, ...args) {
  const options = args.map((value, i) => (args[i - 1] === '--config' ? join(cwd, value) : value));
  try {
    prepareShift(readArgs(options, cwd), Date.now, cwd);
  } catch (e) {
    return { status: 1, stderr: String(e.code) + ' ' + String(e), stdout: '' };
  }
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env: childEnv(),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function configured(cwd, config, ...args) {
  writeFileSync(join(cwd, 'config.json'), JSON.stringify(config));
  return invoke(cwd, '--config', 'config.json', ...args);
}

function rejected(result, message) {
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, message);
}

function fixture(cwd) {
  const target = join(cwd, 'target');
  mkdirSync(join(target, 'src'), { recursive: true });
  writeFileSync(join(target, 'src', 'one.js'), 'export const one = 1;\n');
  writeFileSync(join(target, 'src', 'two.js'), 'export const two = 2;\n');
  const env = { ...childEnv(), GIT_CONFIG_GLOBAL: join(cwd, 'empty-git-config') };
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  const git = (...args) => execFileSync('git', args, { cwd: target, env, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', 'src');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  return { target, revision: git('rev-parse', 'HEAD') };
}

function readPlan(cwd, id) {
  return JSON.parse(readFileSync(join(cwd, 'runs', id, 'plan.json'), 'utf8'));
}

test('config supplies settings without admitting unknown keys or starting file work', (t) => {
  const cwd = workspace(t);
  const { target, revision } = fixture(cwd);
  const config = {
    id: 'configured',
    target: 'target',
    file: 'src/one.js',
    limit: 1,
    hours: 1e-20,
    deep: true,
    publish: false,
    start: 123,
    started: 123,
    night: true,
    pilot: true,
    demo: true,
    project: 'not-a-project',
    base: 'not-a-branch',
    config: 'missing.json',
  };
  const result = configured(cwd, config);
  assert.equal(result.status, 0, result.stderr);
  const plan = readPlan(cwd, config.id);
  const expected = {
    deep: true,
    target,
    revision,
    project: '',
    repo: '',
    example: false,
    file: 'src/one.js',
    hours: 1e-20,
    limit: 1,
    base: 'main',
  };
  assert.equal(JSON.stringify(plan.settings), JSON.stringify(expected));
  assert.ok(plan.started > 123);
  assert.deepEqual(
    plan.queue.map((item) => item.file),
    ['src/one.js'],
  );
  const dir = join(cwd, 'runs', config.id);
  assert.equal(existsSync(join(dir, 'running.pid')), false);
  const expired = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
  assert.deepEqual(expired.rows, []);
  assert.equal(expired.events.at(-1).reason, 'budget');
  assert.equal(expired.events.at(-1).remaining, 1);
  assert.ok(existsSync(join(dir, 'index.html')));
  const eventPath = join(dir, 'events.jsonl');
  const withTail =
    readFileSync(eventPath, 'utf8') + JSON.stringify({ kind: 'note', at: '2026-12-20T01:00:00Z' }) + '\n';
  writeFileSync(eventPath, withTail);
  const resumed = configured(cwd, config);
  assert.equal(readFileSync(eventPath, 'utf8'), withTail);
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.deepEqual(readPlan(cwd, config.id), plan);
  const events = join(dir, 'events.jsonl');
  const start = JSON.parse(readFileSync(events, 'utf8').split('\n')[0]);
  assert.equal(start.model, 'unspecified');
  writeFileSync(events, JSON.stringify(start) + '\n');
  assert.equal(configured(cwd, config).status, 0);
  const resumedEvent = JSON.parse(readFileSync(events, 'utf8').split('\n')[1]);
  assert.equal(resumedEvent.kind, 'shift_resumed');
  assert.equal(resumedEvent.revision, revision);
  assert.equal(resumedEvent.queued, 1);
  assert.ok(resumedEvent.sinceStartMs >= 0);
  rejected(configured(cwd, { ...config, limit: 2 }), /settings changed/);
});

test('explicit CLI options override JSON settings', (t) => {
  const cwd = workspace(t);
  const { target } = fixture(cwd);
  const result = configured(
    cwd,
    {
      id: 'from-config',
      target: 'missing',
      file: 'src/one.js',
      limit: 2,
      hours: 2e-20,
      deep: false,
      publish: false,
    },
    '--id',
    'from-cli',
    '--target',
    'target',
    '--file',
    'src/two.js',
    '--limit',
    '1',
    '--hours',
    '1e-20',
    '--deep',
  );
  assert.equal(result.status, 0, result.stderr);
  const plan = readPlan(cwd, 'from-cli');
  assert.equal(plan.settings.target, target);
  assert.equal(plan.settings.file, 'src/two.js');
  assert.equal(plan.settings.limit, 1);
  assert.equal(plan.settings.hours, 1e-20);
  assert.equal(plan.settings.deep, true);
  assert.deepEqual(
    plan.queue.map((item) => item.file),
    ['src/two.js'],
  );
  assert.equal(existsSync(join(cwd, 'runs', 'from-config')), false);
});

test('false JSON booleans stay disabled', (t) => {
  const cwd = workspace(t);
  fixture(cwd);
  const result = configured(cwd, {
    id: 'disabled',
    target: 'target',
    hours: 1e-20,
    deep: false,
    publish: false,
  });
  assert.equal(result.status, 0, result.stderr);
  const { settings } = readPlan(cwd, 'disabled');
  assert.equal(Object.hasOwn(settings, 'deep'), false);
  assert.equal(settings.repo, '');
  assert.equal(settings.limit, 200);
});

test('config rejects incorrect field types before creating a run', (t) => {
  const cwd = workspace(t);
  const invalid = [
    ['id', 42],
    ['target', true],
    ['file', []],
    ['limit', '2'],
    ['hours', '0.5'],
    ['deep', 'false'],
    ['deep', 0],
    ['publish', 'false'],
    ['publish', 'true'],
    ['publish', null],
  ];
  for (const [key, value] of invalid) {
    const result = configured(cwd, { [key]: value });
    rejected(result, new RegExp(`Invalid config ${key}: expected`));
  }
  assert.equal(existsSync(join(cwd, 'runs')), false);
});

test('config requires a JSON object and readable valid JSON', (t) => {
  const cwd = workspace(t);
  for (const value of [null, [], 'settings', false])
    rejected(configured(cwd, value), /Config must be a JSON object/);
  writeFileSync(join(cwd, 'broken.json'), '{');
  rejected(invoke(cwd, '--config', 'broken.json'), /SyntaxError/);
  rejected(invoke(cwd, '--config', 'missing.json'), /existing regular JSON file/);
  rejected(invoke(cwd, '--config'), /ERR_PARSE_ARGS_INVALID_OPTION_VALUE/);
});

test('config budgets use the existing run budget checks', (t) => {
  const cwd = workspace(t);
  for (const budget of [{ limit: 0 }, { limit: 1.5 }, { hours: 0 }, { hours: 169 }])
    rejected(configured(cwd, { target: 'missing', ...budget }), /Invalid run budget/);
  assert.equal(existsSync(join(cwd, 'runs')), false);
});

test('config preserves mode, ID, automatic shift and publication guards', (t) => {
  const cwd = workspace(t);
  const deepGuard = /Deep investigation requires a real target/;
  rejected(configured(cwd, { deep: true }, '--demo'), deepGuard);
  rejected(configured(cwd, { target: 'missing' }, '--demo'), /Example and target modes are exclusive/);
  rejected(configured(cwd, { id: '../escape', target: 'missing' }), /Use a short alphanumeric run ID/);
  for (const flag of ['--night', '--pilot'])
    rejected(
      configured(cwd, { target: 'missing' }, flag),
      /Automatic shifts use trusted local settings only/,
    );
  rejected(configured(cwd, { start: 123, demo: true }), /Specify --target PATH/);
  assert.equal(existsSync(join(cwd, 'runs')), false);
});

test('CLI without config retains strict flag parsing and validation', (t) => {
  const cwd = workspace(t);
  rejected(invoke(cwd, '--unknown'), /ERR_PARSE_ARGS_UNKNOWN_OPTION/);
  rejected(invoke(cwd, '--target', 'missing', '--limit', '0'), /Invalid run budget/);
  rejected(invoke(cwd), /Specify --target PATH/);
});

test('Scout records real counts from its injected SonarQube reader', async (t) => {
  const cwd = workspace(t),
    { target } = fixture(cwd),
    id = 'metrics-' + Date.now();
  const dir = join(process.cwd(), 'runs', id);
  const original = process.env.SONAR_PROJECT_KEY;
  process.env.SONAR_PROJECT_KEY = 'fixture';
  t.after(() => {
    if (original === undefined) delete process.env.SONAR_PROJECT_KEY;
    else process.env.SONAR_PROJECT_KEY = original;
    rmSync(dir, { recursive: true, force: true });
  });
  let start = 0;
  await main(
    { target, id, hours: 0.001 },
    {
      root: cwd,
      now: () => (start += 3600000),
      remote: async () => ({ scoutMetrics: async () => ({ coverage: { 'src/one.js': 85 }, issues: [] }) }),
    },
  );
  const first = JSON.parse(readFileSync(join(dir, 'events.jsonl'), 'utf8').split('\n')[0]);
  assert.equal(first.kind, 'sonar_read');
  assert.equal(first.coverage, 1);
  assert.equal(first.issues, 0);
  assert.ok(existsSync(join(dir, 'index.html')));
});

test('Notification sees the rendered report and a delivery error leaves the journal finished', async (t) => {
  const cwd = workspace(t),
    { target } = fixture(cwd),
    id = 'notify-' + Date.now(),
    dir = join(process.cwd(), 'runs', id);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let notified;
  const services = {
    root: cwd,
    now: () => 100,
    processItem: async ({ item, key, dir: folder }) => {
      mkdirSync(folder, { recursive: true });
      return { ...item, key, status: 'clean', passes: 0, before: [] };
    },
    notify: async (report, path) => {
      notified = [report.events.at(-1).kind, existsSync(join(path, 'index.html'))];
      throw Error('offline');
    },
  };
  const env = process.env.SONAR_PROJECT_KEY;
  delete process.env.SONAR_PROJECT_KEY;
  t.after(() => {
    if (env !== undefined) process.env.SONAR_PROJECT_KEY = env;
  });
  await main({ id, target, limit: 1 }, services);
  assert.deepEqual(notified, ['shift_finished', true]);
  assert.equal(
    JSON.parse(readFileSync(join(dir, 'events.jsonl'), 'utf8').trimEnd().split('\n').at(-1)).kind,
    'shift_finished',
  );
});

test('Final sweep promotes only confirmed trees and isolates recheck errors', async (t) => {
  const dir = workspace(t),
    logs = [];
  const rows = ['held', 'held', 'held', 'clean'].map((status, i) => ({
    file: 'src/x' + i + '.js',
    status,
    pr: 'https://github.com/owner/project/pull/' + (i + 1),
    key: 'file' + i,
    tree: 'tree' + i,
    reason: 'held',
  }));
  mkdirSync(join(dir, rows[0].key));
  const seen = [];
  await sweep(
    {
      dir,
      settings: { repo: 'owner/project' },
      report: { rows },
      log: (kind, data) => logs.push([kind, data]),
    },
    async () => ({
      recheck: () => async (number, tree) => {
        seen.push([number, tree]);
        if (number === 2) throw Error('offline');
        return { gate: number === 1 ? 'OK' : 'pending', ready: number === 1 };
      },
    }),
  );
  assert.deepEqual(seen, [
    [1, 'tree0'],
    [2, 'tree1'],
    [3, 'tree2'],
  ]);
  assert.equal(rows[0].reason, null);
  assert.equal(JSON.parse(readFileSync(join(dir, rows[0].key, 'receipt.json'))).status, 'ready');
  assert.equal(rows[2].status, 'held');
  assert.deepEqual(
    logs.map((x) => x[0]),
    ['gate_recheck', 'gate_recheck_error', 'gate_recheck'],
  );
});

test('Characterization is opt-in, saved in the plan and cannot be switched on resume', async (t) => {
  const cwd = workspace(t),
    { target } = fixture(cwd),
    id = 'character-' + Date.now(),
    dir = join(process.cwd(), 'runs', id);
  const env = process.env.SONAR_PROJECT_KEY;
  delete process.env.SONAR_PROJECT_KEY;
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
    if (env !== undefined) process.env.SONAR_PROJECT_KEY = env;
  });
  const path = join(cwd, 'options.json');
  writeFileSync(path, JSON.stringify({ id, target, limit: 1, characterize: true, publish: true }));
  const args = readArgs(['--config', path, '--no-publish'], cwd);
  assert.equal(args.characterize, true);
  assert.equal(args.publish, false);
  assert.equal(readArgs(['--config', path, '--no-characterize'], cwd).characterize, false);
  assert.equal(readArgs(['--characterize']).characterize, true);
  let calls = 0;
  const services = {
    root: cwd,
    now: () => 100,
    processItem: async ({ dir: folder, item, key, characterize }) => {
      assert.equal(characterize, true);
      calls++;
      mkdirSync(folder, { recursive: true });
      return { ...item, key, characterize, status: 'clean', passes: 0, before: [] };
    },
    notify: async () => {},
  };
  await main(args, services);
  await main(args, services);
  assert.equal(calls, 1);
  assert.equal(readPlan(process.cwd(), id).settings.characterize, true);
  await assert.rejects(main({ ...args, characterize: false }, services), /settings changed/);
  const notice =
    "characterization: expected values are the original's current outputs, review for correctness";
  for (const name of ['brief.md', 'index.html'])
    assert.ok(readFileSync(join(dir, name), 'utf8').includes(notice));
});

test('A provider outage stops the queue without discarding progress or reporting success', async (t) => {
  const cwd = workspace(t);
  const { target } = fixture(cwd);
  const id = 'blocked-' + Date.now(),
    dir = join(process.cwd(), 'runs', id);
  const old = process.env.SONAR_PROJECT_KEY;
  delete process.env.SONAR_PROJECT_KEY;
  t.after(() => {
    if (old !== undefined) process.env.SONAR_PROJECT_KEY = old;
    rmSync(dir, { recursive: true, force: true });
  });
  let calls = 0,
    pauses = 0;
  const services = {
    root: cwd,
    now: () => 100,
    notify: async () => {},
    sleep: async () => {
      pauses++;
    },
    processItem: async ({ dir: folder, item, key }) => {
      mkdirSync(folder, { recursive: true });
      calls++;
      if (calls === 1) throw Error('Tirion provider quota exhausted.');
      return { ...item, key, before: [], passes: 0, status: 'clean' };
    },
  };
  await assert.rejects(main({ id, target }, services), /quota exhausted/);
  assert.equal(calls, 1);
  assert.equal(pauses, 0);
  assert.equal(existsSync(join(dir, 'running.pid')), false);
  const events = () => JSON.parse(readFileSync(join(dir, 'report.json'))).events;
  assert.equal(events().at(-1).kind, 'shift_blocked');
  assert.equal(
    events().some((e) => e.kind === 'shift_finished'),
    false,
  );
  await main({ id, target }, services);
  assert.equal(calls, 3);
  assert.equal(events().at(-1).files, 2);
});
