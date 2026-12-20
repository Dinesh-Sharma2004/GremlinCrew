import { numericAssertion, tolerance } from './precision.mjs';
import { types } from 'node:util';

const maxBytes = 65536;

export function validException(value) {
  return (
    typeof value?.name === 'string' &&
    typeof value.message === 'string' &&
    value.name.length <= 256 &&
    value.message.length <= 4096
  );
}

function invalidData() {
  throw Error('Invalid JSON test data');
}

function checkContainer(value, seen) {
  if (types.isProxy(value) || seen.has(value)) invalidData();
  seen.add(value);
  const array = Array.isArray(value);
  const prototype = array ? Array.prototype : Object.prototype;
  if (Object.getPrototypeOf(value) !== prototype) invalidData();
  const keys = Reflect.ownKeys(value);
  if (keys.length > maxBytes || (array && keys.length !== value.length + 1)) invalidData();
  for (const key of keys) {
    if (array && key === 'length') continue;
    if (typeof key !== 'string' || ['__proto__', 'prototype', 'constructor'].includes(key)) invalidData();
    if (array && !/^(0|[1-9]\d*)$/.test(key)) invalidData();
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalidData();
    checkValue(descriptor.value, seen);
  }
}

function checkValue(value, seen) {
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string' && value.length <= maxBytes) return;
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    !Object.is(value, -0) &&
    (!Number.isInteger(value) || Number.isSafeInteger(value))
  )
    return;
  if (typeof value !== 'object') invalidData();
  checkContainer(value, seen);
}

export function checkedJSON(value) {
  checkValue(value, new WeakSet());
  const text = JSON.stringify(value);
  if (Buffer.byteLength(text) > maxBytes) invalidData();
  return text;
}

function compileCase(file, entry, index) {
  if (!Array.isArray(entry?.args)) throw Error('Invalid test case');
  const title = JSON.stringify(file + ' · regression ' + (index + 1));
  const args = checkedJSON(entry.args);
  const start = 'test(' + title + ', () => {\n  ';
  if (Object.hasOwn(entry, 'throws')) {
    if (!validException(entry.throws) || Object.hasOwn(entry, 'expected')) throw Error('Invalid test case');
    const { name, message } = entry.throws;
    const expected = JSON.stringify({ name, message });
    return start + 'assert.throws(() => subject(...' + args + '), ' + expected + ');\n});';
  }
  if (entry.expected === undefined) throw Error('Invalid test case');
  const expected = checkedJSON(entry.expected);
  if (entry.observeFirst) {
    return (
      start +
      'const args = ' +
      args +
      ';\n  subject(...args);\n  assert.deepStrictEqual(args[0], ' +
      expected +
      ');\n});'
    );
  }
  if (tolerance(entry.expected) > 0) {
    const assertion = numericAssertion(entry.expected).replaceAll('\n', '\n  ');
    return start + 'const actual = subject(...' + args + ');\n  ' + assertion + '\n});';
  }
  return start + 'assert.deepStrictEqual(subject(...' + args + '), ' + expected + ');\n});';
}

export function compile(file, cases) {
  if (!/^src\/[a-zA-Z0-9_-]+\.(js|ts)$/.test(file)) throw new Error('Invalid file path');
  if (!Array.isArray(cases) || cases.length < 1 || cases.length > 5)
    throw new Error('Invalid cases array length');
  const testCases = cases.map((entry, index) => compileCase(file, entry, index));
  return (
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport subject from '../" +
    file +
    "';\n\n" +
    testCases.join('\n\n') +
    '\n'
  );
}
