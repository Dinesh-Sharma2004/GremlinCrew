import { matches } from './precision.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { isDeepStrictEqual, types } from 'node:util';
import { checkedJSON, validException } from './author.mjs';

const [modulePath, casePath, outputPath] = process.argv.slice(2);

function stringProperty(error, key) {
  for (let value = error; value !== null; value = Object.getPrototypeOf(value)) {
    if (types.isProxy(value)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor) return descriptor.value;
  }
  return undefined;
}

function exception(error) {
  if (!error || typeof error !== 'object' || types.isProxy(error)) return null;
  const name = stringProperty(error, 'name');
  const message = stringProperty(error, 'message');
  return validException({ name, message }) ? { name, message } : null;
}

function thrownResult(error, entry, observe) {
  if (!observe && !entry.throws) return { status: 12 };
  const actual = exception(error);
  if (!actual) return { status: 13 };
  if (observe) return { status: 0, throws: actual };
  return { status: isDeepStrictEqual(actual, entry.throws) ? 0 : 12 };
}

function returnedResult(result, entry, observe) {
  if (types.isPromise(result)) return { status: 13 };
  if (entry.throws && !observe) return { status: 11 };
  const actual = entry.observeFirst ? entry.args[0] : result;
  if (!observe) {
    const equal = entry.observeFirst ? isDeepStrictEqual : matches;
    return { status: equal(actual, entry.expected) ? 0 : 11 };
  }
  if (entry.throws) return { status: 11 };
  const expected = JSON.parse(checkedJSON(actual));
  if (!isDeepStrictEqual(actual, expected)) return { status: 13 };
  return { status: 0, expected };
}

export function check(subject, entry, observe) {
  let result;
  try {
    result = subject(...entry.args);
  } catch (error) {
    return thrownResult(error, entry, observe);
  }
  return returnedResult(result, entry, observe);
}

function run(subject) {
  if (
    typeof subject !== 'function' ||
    types.isAsyncFunction(subject) ||
    types.isGeneratorFunction(subject) ||
    /^class\s/.test(Function.prototype.toString.call(subject))
  )
    return { status: 10 };
  if (!casePath) return { status: 0 };
  const input = JSON.parse(readFileSync(casePath, 'utf8'));
  const entry = outputPath ? input.entry : input;
  try {
    return check(subject, entry, Boolean(outputPath && input.observe));
  } catch {
    return { status: 13 };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { default: subject } = await import(pathToFileURL(modulePath).href);
  const outcome = run(subject);
  if (outputPath) writeFileSync(outputPath, JSON.stringify(outcome), { flag: 'wx' });
  process.exitCode = outcome.status;
}
