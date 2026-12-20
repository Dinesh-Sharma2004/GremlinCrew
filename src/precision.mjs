import { isDeepStrictEqual } from 'node:util';

export function tolerance(expected) {
  return typeof expected === 'number' && Number.isFinite(expected) && !Number.isInteger(expected)
    ? Math.min(1e-12, Math.abs(expected) * 1e-10)
    : 0;
}

export function matches(actual, expected) {
  if (isDeepStrictEqual(actual, expected)) return true;
  const epsilon = tolerance(expected);
  return (
    epsilon > 0 &&
    typeof actual === 'number' &&
    Number.isFinite(actual) &&
    Math.sign(actual) === Math.sign(expected) &&
    Math.abs(actual - expected) <= epsilon
  );
}

export function numericAssertion(expected) {
  if (typeof expected !== 'number' || !Number.isFinite(expected)) {
    throw new TypeError('Expected a finite number');
  }
  const value = JSON.stringify(expected);
  const epsilon = tolerance(expected);
  if (epsilon === 0) return `assert.deepStrictEqual(actual, ${value});`;
  return [
    `const expected = ${value};`,
    `const epsilon = ${epsilon};`,
    'assert.ok(',
    '  Object.is(actual, expected) ||',
    '  (typeof actual === "number" &&',
    '    Number.isFinite(actual) &&',
    '    Math.sign(actual) === Math.sign(expected) &&',
    '    Math.abs(actual - expected) <= epsilon)',
    ');',
  ].join('\n');
}
