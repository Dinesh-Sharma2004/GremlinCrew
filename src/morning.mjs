export function renderMorning(view) {
  const v = view ?? {};
  const escape = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (char) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[char],
    );
  const number = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0);
  const date = (value) =>
    Number.isFinite(Number(value))
      ? new Date(Number(value)).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
      : 'Unknown';
  const row = (label, value) => `<tr><th scope="row">${escape(label)}</th><td>${value}</td></tr>`;
  const textRow = (label, value) => row(label, escape(value ?? 'Not recorded'));
  const mapRows = (map) =>
    Object.entries(map ?? {})
      .map(([status, count]) => row(status, escape(number(count))))
      .join('');
  const link = (url, label, pattern) =>
    typeof url === 'string' && pattern.test(url)
      ? `<a href="${escape(url)}" rel="noopener noreferrer">${escape(label)}</a>`
      : 'No verified link';
  const pull = /^https:\/\/github\.com\/Dinesh-Sharma2004\/simple-statistics\/pull\/[1-9]\d*$/;
  const run = /^https:\/\/github\.com\/Dinesh-Sharma2004\/GremlinCrew\/actions\/runs\/[1-9]\d*$/;
  const work = /^[A-Za-z0-9_-]+$/.test(String(v.id ?? ''))
    ? `<a href="../${escape(v.id)}-work/index.html">Work record</a>`
    : 'No work record link';
  const candidate = v.candidate;
  const evidence = (item) =>
    item
      ? `${link(item.url, 'Pull request', pull)}${item.head ? ` · Head ${escape(item.head)}` : ''}`
      : 'Not recorded';
  const eventRows = (Array.isArray(v.events) ? v.events.slice(-12) : [])
    .map(
      (event) =>
        `<tr><td>${escape(date(event?.at))}</td><td>${escape(event?.kind)}</td><td>${escape(event?.message)}</td></tr>`,
    )
    .join('');
  const refresh =
    number(v.now) < number(v.deadline) && v.phase !== 'stopped'
      ? '<meta http-equiv="refresh" content="90">'
      : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${refresh}
<title>GremlinCrew morning report</title>
<style>
:root{color-scheme:light;font:16px/1.5 system-ui,sans-serif;color:#20252b;background:#f7f8f9}
body{max-width:1140px;margin:0 auto;padding:1rem}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:1rem}header{display:flex;justify-content:space-between;align-items:center;border-top:4px solid #13715d!important}main>section:first-child{grid-row:span 2}main>section:last-child{grid-column:1/-1}section:nth-child(4){grid-column:1/-1}header,section{background:#fff;border:1px solid #d8dde2;padding:1rem;margin:0 0 1rem}
h1{font-size:1.4rem;margin:0}h2{font-size:1.1rem;margin:0 0 .6rem}
p{margin:.4rem 0}table{width:100%;border-collapse:collapse;text-align:left}
th,td{padding:.45rem .35rem;border-top:1px solid #e1e4e8;vertical-align:top;overflow-wrap:anywhere}
th{font-weight:600;width:34%}a{color:#174c75;text-decoration:underline}
.scroll{overflow-x:auto}.scroll th{width:auto}
@media(max-width:720px){main{display:block}body{padding:.5rem}header,section{padding:.75rem}th,td{padding:.4rem .25rem}}
</style>
</head>
<body>
<header><h1>GremlinCrew morning report</h1><p>${work}</p></header>
<main>
<section><h2>Run</h2><table>
${textRow('ID', v.id)}${textRow('Mode', v.mode)}
${row('Started', escape(date(v.started)))}${row('Cutoff', escape(date(v.deadline)))}
${row('As of', escape(date(v.now)))}${textRow('PR decision', v.phase)}
${textRow('Reason', v.reason || 'No reason recorded')}
${row('Files processed', escape(number(v.processed)))}${row('Queued', escape(number(v.queued)))}
${row('Merges', `${v.merged ? 1 : 0} of ${v.mode === 'merge' ? 1 : 0}`)}
</table></section>
<section><h2>Progress</h2><table>
${mapRows(v.counts)}${row('Sonar fixes proposed', escape(number(v.proposed)))}
</table></section>
<section><h2>Follow-up</h2><table>${mapRows(v.followUp) || textRow('Status', 'Waiting for the initial pass')}</table></section>
<section><h2>Fix and evidence</h2><table>
${textRow('File', candidate?.file)}
${textRow('Tests before', candidate?.before)}
${row('Tests after', candidate ? escape(number(candidate.count)) : 'Not recorded')}
${textRow('Kind', candidate?.kind)}
${row('Old score', escape(candidate?.verdict?.oldScore ?? 'Not recorded'))}
${row('New score', escape(candidate?.verdict?.newScore ?? 'Not recorded'))}
${row('Gains', escape(candidate?.verdict?.gains?.length ?? 'Not recorded'))}
${row('Published', evidence(v.published))}
${row('Merged', evidence(v.merged))}
${row('Confirmed', `${evidence(v.confirmed)}${v.confirmed?.gate != null ? ` · Gate ${escape(v.confirmed.gate)}` : ''}`)}
${row('Scan', v.scan ? link(v.scan.url, 'Workflow run', run) : 'Not recorded')}
</table></section>
<section><h2>Recent events</h2><div class="scroll"><table>
<thead><tr><th scope="col">Time (local)</th><th scope="col">Kind</th><th scope="col">Message</th></tr></thead>
<tbody>${eventRows || '<tr><td colspan="3">No events recorded</td></tr>'}</tbody>
</table></div></section>
</main>
</body>
</html>`;
}
