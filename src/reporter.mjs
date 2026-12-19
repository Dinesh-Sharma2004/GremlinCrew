import { characterizationNotice } from './pr-body.mjs';
function cell(text) {
  return String(text ?? '—')
    .replaceAll('|', '\\|')
    .replace(/[\r\n]/g, ' ')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
const pct = (x) => (x == null ? '—' : Number(x.toFixed(1)) + '%');
export function brief(report) {
  const lines = [
    '# Gremlin Crew · Morning brief',
    ...(report.characterize ? ['', characterizationNotice] : []),
    '',
    cell(report.project) +
      ' · ' +
      cell(report.revision) +
      ' · ' +
      cell(report.id) +
      ' · ' +
      cell(report.mode),
    '',
    '| File | Status | Kills before | Kills after | New kills | Tests | Diff | SonarQube |',
    '| --- | --- | ---: | ---: | ---: | --- | --- | --- |',
  ];
  const rejected = [];
  for (const r of report.rows) {
    const v = r.verdict;
    const cells = [
      r.file,
      r.status,
      pct(v?.oldScore),
      pct(v?.newScore),
      v?.gains.length,
      r.passes + '/3',
      r.clean ? 'Test only' : v ? 'Failed' : '—',
      r.gate,
    ];
    lines.push('| ' + cells.map(cell).join(' | ') + ' |');
    for (const event of r.attempts ?? [])
      rejected.push('- ' + cell(r.file) + ' · Attempt ' + (event.attempt + 1) + ' · ' + cell(event.reason));
    if (r.reason && r.status !== 'clean') rejected.push('- ' + cell(r.file) + ' · ' + cell(r.reason));
  }
  lines.push(
    '',
    '## Gremlin’s confession',
    '',
    ...(rejected.length ? rejected : ['No held or rejected attempts.']),
    '',
    '## Evidence',
  );
  for (const r of report.rows) {
    lines.push('', '### ' + cell(r.file));
    if (r.probes)
      lines.push(
        '',
        r.probes.length +
          ' survivors examined, ' +
          r.probes.filter((p) => p.entry).length +
          ' isolated differences. Only full verification counts toward gains.',
      );
    if (r.pr) lines.push('', cell(r.pr));
    if (r.commit) lines.push('', 'Branch ' + cell(r.branch) + ' · ' + cell(r.commit));
    for (const m of r.before.filter((x) => ['Survived', 'NoCoverage'].includes(x.status))) {
      lines.push(
        '- Line ' +
          m.line +
          ' · ' +
          cell(m.original) +
          ' → ' +
          cell(m.replacement) +
          ' · ' +
          (r.verdict?.gains.includes(m.key) ? 'newly caught' : 'unproven'),
      );
    }
  }
  return lines.join('\n') + '\n';
}
