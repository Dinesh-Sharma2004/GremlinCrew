import { stripVTControlCharacters } from 'node:util';

// Match mutants by their full location and replacement, never the display snippet or Stryker's numeric id.
function generateStableKey(location, mutatorName, replacement) {
  return JSON.stringify([
    location.start.line,
    location.start.column,
    location.end.line,
    location.end.column,
    mutatorName,
    replacement,
  ]);
}
function extractOriginalExpression(source, { start, end }) {
  const lines = source.split(/\r?\n/).slice(start.line - 1, end.line);
  if (!lines.length) throw Error('Mutant location falls outside source');
  lines[lines.length - 1] = lines.at(-1).slice(0, end.column - 1);
  lines[0] = lines[0].slice(start.column - 1);
  return lines.join('\n');
}
export function describe(report, file, output = '') {
  output = stripVTControlCharacters(output);
  // Stryker 10 omits even the selected file when instrumentation yields zero mutants.
  if (
    report.files &&
    !Array.isArray(report.files) &&
    typeof report.files === 'object' &&
    Object.keys(report.files).length === 0 &&
    report.config?.mutate?.length === 1 &&
    report.config.mutate[0] === file &&
    /INFO ProjectReader Found 1 of \d+ file\(s\) to be mutated\./.test(output) &&
    /INFO Instrumenter Instrumented 1 source file\(s\) with 0 mutant\(s\)/.test(output) &&
    output.includes('INFO DryRunExecutor Initial test run succeeded.')
  )
    return [];
  const path = Object.keys(report.files).find((key) => key.replaceAll('\\', '/') === file);
  if (!path) throw Error('No Stryker result for ' + file);
  const { source, mutants } = report.files[path];
  return mutants.map(({ location, mutatorName, replacement, status }) => ({
    key: generateStableKey(location, mutatorName, replacement),
    line: location.start.line,
    original: extractOriginalExpression(source, location).slice(0, 140),
    replacement: replacement.slice(0, 140),
    status,
    mutator: mutatorName,
  }));
}
export function inconclusiveReason(mutations) {
  const uncertain = mutations.filter((m) => !['Survived', 'NoCoverage', 'Killed'].includes(m.status));
  if (!uncertain.length) return null;
  const summary = [...new Set(uncertain.map((m) => m.status))].map((status) => {
    const rows = uncertain.filter((m) => m.status === status);
    const lines = [...new Set(rows.map((m) => m.line))].slice(0, 12);
    return rows.length + ' ' + status + ' (lines ' + lines.join(', ') + ')';
  });
  return (
    'Baseline contains inconclusive mutations. ' +
    summary.join('. ') +
    '. Review isolated timeouts or build failures before proposing changes.'
  );
}

export const survived = (m) => ['Survived', 'NoCoverage'].includes(m.status);
