export function rank(files, history, coverage = {}, issues = []) {
  const counts = new Map();
  for (const path of history.split(/\r?\n/)) counts.set(path, (counts.get(path) ?? 0) + 1);
  return files
    .map((file) => {
      const churn = counts.get(file) ?? 0;
      const observed = coverage[file] ?? null;
      const findings = issues.filter((i) => i.file === file);
      const risk = Math.round(
        (100 - (observed ?? 50)) * 0.6 + Math.min(churn, 10) * 2 + Math.min(findings.length, 5) * 4,
      );
      return { file, churn, coverage: observed, issues: findings, risk };
    })
    .sort((a, b) => b.risk - a.risk || a.file.localeCompare(b.file));
}
