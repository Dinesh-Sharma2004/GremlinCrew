// Run in a short-lived child process. Only trusted target code is imported.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const [modulePath, casePath] = process.argv.slice(2);
const { default: subject } = await import(pathToFileURL(modulePath).href);
if (typeof subject !== 'function' || /^class\s/.test(Function.prototype.toString.call(subject))) {
  process.exitCode = 10;
} else if (casePath) {
  const { args, expected, observeFirst } = JSON.parse(readFileSync(casePath, 'utf8'));
  try {
    const result = subject(...args);
    const actual = observeFirst ? args[0] : result;
    process.exitCode = isDeepStrictEqual(actual, expected) ? 0 : 11;
  } catch {
    process.exitCode = 12;
  }
}
