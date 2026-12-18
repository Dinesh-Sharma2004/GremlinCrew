const data = JSON.parse(document.querySelector('#evidence').textContent);
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const text = (id, t) => ($(id).textContent = t);
const score = (s) => (s == null ? '—' : Number(s.toFixed(1)) + '%');
const rows = data.rows;
const verified = rows.filter((r) => r.verdict && !r.verdict.reason);
const total = verified.reduce((s, r) => s + r.before.length, 0);
const kills = (field) => verified.flatMap((r) => r[field]).filter((m) => m.status === 'Killed').length;
const before = kills('before'),
  after = kills('after');
const ready = rows.filter((r) => r.status === 'ready').length;
const delta = after - before;
const label = { held: 'Held', ready: 'Ready', clean: 'Covered', rejected: 'Rejected', error: 'Error' };
const statusLabel = (r) => (r.status === 'clean' && !r.before.length ? 'No mutations' : label[r.status]);
const summary = (r) =>
  r.verdict ? score(r.verdict.oldScore) + ' → ' + score(r.verdict.newScore) : r.reason;
text('title', 'Morning brief');
text('mode', data.mode === 'example' ? 'Example run' : 'Tirion × Omega');
if (data.mode !== 'example') $('mode').classList.add('live');
text('project', data.project + '  /  ' + data.revision.slice(0, 8));
text(
  'stamp',
  new Date(data.started).toLocaleString() +
    '\n' +
    rows.length +
    ' of ' +
    data.queued +
    (data.queued === 1 ? ' file reviewed' : ' files reviewed'),
);
text('run', data.id);
text('decision', ready + ' ready for review');
if (ready) decision.classList.add('clear');
text(
  'priority',
  verified.length +
    ' locally verified · ' +
    rows.filter((r) => r.status === 'held').length +
    ' held · ' +
    rows.filter((r) => ['error', 'rejected'].includes(r.status)).length +
    ' unsuccessful',
);
text(
  'score',
  total ? score((before * 100) / total) + '  →  ' + score((after * 100) / total) : 'No verified change',
);
for (const [title, n] of [
  ['Before', before],
  ['After', after],
]) {
  const lane = el('div', null, 'lane'),
    track = el('div'),
    bar = el('i');
  bar.style.width = (total ? (n * 100) / total : 0) + '%';
  track.append(bar);
  lane.append(el('span', title), track, el('strong', n + ' / ' + total));
  $('bars').append(lane);
}
$('bars').append(el('p', delta + ' newly caught across locally verified files only'));
const unready = rows.filter((r) => r.reason && r.status !== 'clean');
if (!unready.length) text('reasons', 'No held or rejected attempts.');
for (const r of rows) {
  const reasons = (r.attempts || []).map((a) => 'Attempt ' + (a.attempt + 1) + ' · ' + a.reason);
  if (unready.includes(r)) reasons.push(r.reason);
  reasons.forEach((s) => $('reasons').append(el('p', r.file + ' · ' + s)));
}
let active = rows[0];
function inspect(r) {
  const box = $('detail');
  box.replaceChildren();
  if (!r) {
    box.append(el('p', 'No files match. Try another search.'));
    return;
  }
  box.append(
    el('div', 'Trust receipt   /   ' + statusLabel(r), 'eyebrow'),
    el('h2', r.file),
    el('p', r.reason || 'Ready for human review.'),
  );
  const grid = el('div', null, 'metrics');
  for (const [title, value] of [
    ['Repeat tests', r.passes + ' / 3'],
    ['Diff guard', r.clean ? 'Tests only' : r.verdict ? 'Failed' : '—'],
    ['SonarQube', r.gate],
    ['Changes', r.churn + (r.churn === 1 ? ' commit' : ' commits')],
    ['Coverage', score(r.coverage)],
    ['Risk', r.risk + ' / 100'],
  ]) {
    const cell = el('div');
    cell.append(el('small', title), el('strong', value));
    grid.append(cell);
  }
  box.append(grid);
  if (r.pr && r.pr.startsWith('https://github.com/')) {
    const link = el('a', 'Open pull request ↗');
    link.href = r.pr;
    box.append(link);
  }
  const survivors = r.before.filter((m) => ['Survived', 'NoCoverage'].includes(m.status));
  if (r.probes) {
    box.append(
      el(
        'p',
        r.probes.length +
          ' survivors examined · ' +
          r.probes.filter((p) => p.entry).length +
          ' differences in isolation. Only verified gains count.',
      ),
    );
  }
  for (const [index, m] of survivors.entries()) {
    const killed = r.verdict?.gains.includes(m.key);
    box.append(
      el('h3', 'Line ' + m.line + ' · ' + (killed ? 'Newly caught' : 'Still unproven')),
      el('pre', '− ' + m.original, 'old'),
      el('pre', '+ ' + m.replacement, 'new'),
    );
    const probe = r.probes?.[index];
    if (probe) box.append(el('p', probe.trials.join(' → ')));
    if (probe?.entry) box.append(el('pre', JSON.stringify(probe.entry)));
  }
  if (r.code) {
    const copy = el('button', 'Copy test', 'copy');
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(r.code);
        copy.textContent = 'Copied';
      } catch {
        copy.textContent = 'Select the code to copy';
      }
    };
    box.append(el('h3', 'Proposed test'), el('pre', r.code), copy);
  }
  if (r.commit) box.append(el('p', r.branch + ' · ' + r.commit.slice(0, 8), 'commit'));
}
function filter() {
  const result = rows.filter(
    (r) =>
      r.file.toLowerCase().includes($('search').value.trim().toLowerCase()) &&
      (!$('view').value || r.status === $('view').value),
  );
  if (!result.includes(active)) active = result[0];
  $('list').replaceChildren();
  text('count', result.length + (result.length === 1 ? ' file' : ' files'));
  for (const r of result) {
    const btn = el('button', null, 'file');
    btn.setAttribute('aria-pressed', String(active === r));
    btn.append(
      el('strong', r.file),
      el('span', statusLabel(r), 'state ' + r.status),
      el('small', summary(r)),
    );
    btn.onclick = () => {
      active = r;
      filter();
      $('list').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    };
    $('list').append(btn);
  }
  inspect(active);
}
$('search').oninput = filter;
$('view').onchange = filter;
filter();
for (const e of data.events) {
  const row = el('div', null, 'event');
  row.append(
    el('time', e.at.slice(11, 19) + ' UTC'),
    el('strong', e.kind),
    el(
      'span',
      [
        e.file,
        e.step,
        e.phase,
        e.next?.length ? 'Next → ' + e.next.join(', ') : null,
        e.status,
        e.error,
        e.outcome,
      ]
        .filter(Boolean)
        .join(' · '),
    ),
  );
  $('events').append(row);
}
for (const tab of ['brief', 'log'])
  $(tab + '-tab').onclick = () => {
    $('brief').hidden = tab !== 'brief';
    $('timeline').hidden = tab === 'brief';
    for (const name of ['brief', 'log'])
      $(name + '-tab').setAttribute('aria-pressed', String(tab === name));
  };
function download(ext, body) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
  a.download = data.id + '.' + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
}
$('json').onclick = () => download('json', JSON.stringify(data, null, 2));
$('md').onclick = () => download('md', data.markdown);
$('print').onclick = () => window.print();
