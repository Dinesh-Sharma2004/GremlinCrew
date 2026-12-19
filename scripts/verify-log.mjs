import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verify } from '../src/verify.mjs';

function parseArgs(argv) {
  const [id, ...args] = argv;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(id)) {
    throw new Error('Invalid or missing shift id');
  }

  const options = {};
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === '--recovery') {
      options.recovery = true;
      continue;
    }
    if (flag !== '--min-hours') throw new Error('Unknown option');

    const value = args[++i];
    const hours = Number(value);
    if (!value?.trim() || !Number.isFinite(hours) || hours < 0) {
      throw new Error('Invalid --min-hours value');
    }
    options.minHours = hours;
  }

  return { id, options };
}

function summary(result, recovery) {
  const label = recovery ? 'RECOVERY OK' : 'UNATTENDED OK';
  const hours = result.hours.toFixed(1);
  const gap = result.longestGapMin.toFixed(1);
  return (
    `${label}: ${hours}h, longest silence ${gap} min, ` +
    `${result.repeats} repeated steps, ${result.reused} reused`
  );
}

export function main(argv = process.argv.slice(2), root = process.cwd(), print = console.log) {
  try {
    const { id, options } = parseArgs(argv);
    const path = join(root, 'runs', id, 'report.json');
    const report = JSON.parse(readFileSync(path, 'utf8'));
    const result = verify(report?.events, options);

    if (!result.ok) {
      print(`FAILED: ${result.problems.join('; ')}`);
      return 1;
    }

    print(summary(result, options.recovery));
    return 0;
  } catch (error) {
    print(
      'FAILED: ' +
        (error.code || error instanceof SyntaxError ? 'Missing or unreadable report' : error.message),
    );
    return 1;
  }
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) process.exitCode = main();
