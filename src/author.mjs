export function compile(file, cases) {
  if (!/^src\/[a-zA-Z0-9_-]+\.(js|ts)$/.test(file)) throw new Error('Invalid file path');
  if (!Array.isArray(cases) || cases.length < 1 || cases.length > 5)
    throw new Error('Invalid cases array length');
  const testTitles = cases.map((_, i) => file + ' · regression ' + (i + 1));
  const testCases = cases.map(({ args, expected, observeFirst }, i) => {
    if (!Array.isArray(args) || expected === undefined) throw Error('Invalid test case');
    const argStr = JSON.stringify(args);
    const expectedStr = JSON.stringify(expected);
    if (observeFirst) {
      return (
        'test(' +
        JSON.stringify(testTitles[i]) +
        ', () => {\n  const args = ' +
        argStr +
        ';\n  subject(...args);\n  assert.deepStrictEqual(args[0], ' +
        expectedStr +
        ');\n});'
      );
    }
    return (
      'test(' +
      JSON.stringify(testTitles[i]) +
      ', () => {\n  assert.deepStrictEqual(subject(...' +
      argStr +
      '), ' +
      expectedStr +
      ');\n});'
    );
  });
  return (
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport subject from '../" +
    file +
    "';\n\n" +
    testCases.join('\n\n') +
    '\n'
  );
}
