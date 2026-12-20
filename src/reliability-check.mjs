import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { invoke } from './process.mjs';

const binary = (path) => fileURLToPath(new URL('../node_modules/' + path, import.meta.url));
const biome = binary('@biomejs/biome/bin/biome');
const tsc = binary('typescript/bin/tsc');

export function formatChange(work, file, source) {
  return invoke(work, process.execPath, [biome, 'format', '--stdin-file-path=' + file], { input: source })
    .text;
}
export function passedCount(text) {
  const lines = text.split(/\r?\n/);
  const metric = (key) => {
    const matching = lines.filter((line) => line.startsWith('# ' + key + ' '));
    return matching.length === 1 ? Number(matching[0].split(' ')[2]) : Number.NaN;
  };
  const passed = metric('pass');
  if (
    !Number.isSafeInteger(passed) ||
    passed < 1 ||
    metric('tests') !== passed ||
    metric('fail') !== 0 ||
    metric('cancelled') !== 0
  )
    throw Error('Incomplete or failing test suite');
  return passed;
}
export function verifyRepair(work, dir, stage) {
  const run = (step, args) =>
    invoke(work, process.execPath, args, { log: join(dir, stage + '-' + step + '.log') });
  if (stage === 'baseline' || stage === 'after-1') {
    if (existsSync(join(work, 'tsconfig.json'))) {
      run('types', [tsc, '--skipLibCheck', '--noEmit']);
      run('esm', [tsc, '--noEmit', '--module', 'nodenext', '--moduleResolution', 'nodenext']);
    }
    if (existsSync(join(work, 'test/types.ts')))
      run('examples', ['--experimental-strip-types', 'test/types.ts']);
    run('lint', [biome, 'check', 'index.js', 'src', 'test']);
  }
  const suite = ['--test', '--test-reporter=tap', '--experimental-test-isolation=none', 'test/*.test.js'];
  const instrument = [
    binary('c8/bin/c8.js'),
    '--include',
    'src/*.js',
    '--exclude',
    'test/**',
    '--all',
    '--src',
    'src',
    '--temp-directory',
    join(dir, 'coverage', 'v8'),
    '--reports-dir',
    join(dir, 'coverage'),
    '--reporter=lcovonly',
    process.execPath,
  ];
  const result = run('suite', stage === 'after-3' ? [...instrument, ...suite] : suite);
  if (stage === 'after-3' && !existsSync(join(dir, 'coverage', 'lcov.info')))
    throw Error('Missing measured coverage');
  return passedCount(result.text);
}
