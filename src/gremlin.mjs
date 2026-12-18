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
export function describe(report, file) {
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
export const survived = (m) => ['Survived', 'NoCoverage'].includes(m.status);
