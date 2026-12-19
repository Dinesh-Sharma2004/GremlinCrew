import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benchmarkSources } from '../studio/viewer.mjs';

const file = 'src/example.js';
const source = 'export default () => "é";\n';
const blob = Buffer.from(source);
const record = Buffer.concat([
  Buffer.from('a'.repeat(40) + ' blob ' + blob.length + '\n'),
  blob,
  Buffer.from('\n'),
]);

test('Windows Git lookup uses the machine installation and a restricted environment', () => {
  const calls = [];
  const runner = (exe, args, options) => {
    calls.push({ exe, args, options });
    if (exe.endsWith('reg.exe')) return '    InstallPath    REG_SZ    D:\\Git\n';
    if (args[2] === 'ls-tree') return file + '\n../secret\n';
    assert.equal(args[2], 'cat-file');
    assert.equal(options.input, 'cc130a5adac67d13fe775d98739b6692aaee379a:' + file + '\n');
    return record;
  };
  const result = benchmarkSources('checkout', [file], {
    windows: true,
    runner,
    available: (p) => p === 'D:\\Git\\cmd\\git.exe',
  });
  assert.deepEqual(result, { [file]: source });
  assert.equal(calls.length, 3);
  for (const { exe, options } of calls) {
    assert.ok(/^(?:C:\\Windows\\System32\\reg\.exe|D:\\Git\\cmd\\git\.exe)$/.test(exe));
    assert.equal(options.shell, false);
    assert.equal('PATH' in options.env, false);
    assert.equal('Path' in options.env, false);
    assert.equal(options.env.GIT_CONFIG_GLOBAL, 'NUL');
    assert.equal('GITHUB_TOKEN' in options.env, false);
  }
});

test('Invalid installation records, malformed blobs and missing Git fail closed', () => {
  for (const record of ['InstallPath REG_SZ relative', 'InstallPath REG_SZ D:\\..\\bad', 'missing']) {
    assert.deepEqual(
      benchmarkSources('checkout', [file], { windows: true, available: () => false, runner: () => record }),
      {},
    );
  }
  for (const data of [Buffer.from('bad'), Buffer.from('a'.repeat(40) + ' blob 100\nx\n')]) {
    const runner = (_, args) => (args[2] === 'ls-tree' ? file + '\n' : data);
    assert.deepEqual(
      benchmarkSources('checkout', [file], { windows: false, available: () => true, runner }),
      {},
    );
  }
  assert.deepEqual(benchmarkSources('checkout', ['../secret'], { runner: () => assert.fail() }), {});
  assert.deepEqual(
    benchmarkSources('checkout', [file], {
      windows: true,
      available: () => false,
      runner: () => {
        throw Error('offline');
      },
    }),
    {},
  );
});
