const escapeHtml = (value) =>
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

const labels = {
  verified: 'Locally verified',
  review: 'Human review',
  blocked: 'Blocked',
  replay: 'Pending',
  revise: 'Pending',
  resume: 'Pending',
  retry: 'Pending',
  waiting: 'Pending',
  gate: 'Pending',
  complete: 'Complete',
};

const pending = new Set(['replay', 'revise', 'resume', 'retry', 'waiting', 'gate']);
const order = {
  replay: 0,
  revise: 0,
  resume: 0,
  retry: 0,
  waiting: 0,
  gate: 0,
  verified: 1,
  review: 2,
  blocked: 3,
  complete: 4,
};

function receiptLink(item) {
  if (!/^[a-f0-9]{12}$/.test(item?.key ?? '')) return '';
  if (item.status === 'review') return `<a href="../${item.key}/receipt.json">Inspect evidence</a>`;
  if (item.status !== 'verified' || !Number.isSafeInteger(item.attempts) || item.attempts < 0) return '';
  return `<a href="${item.key}/round-${item.attempts}/receipt.json">Inspect evidence</a>`;
}

export function queueView({ revision, counts, items }) {
  const rows = Array.isArray(items) ? items : [];
  const sorted = [...rows].sort((a, b) => (order[a?.status] ?? 5) - (order[b?.status] ?? 5));
  const refresh = rows.some((item) => pending.has(item?.status));
  const countEntries =
    counts && typeof counts === 'object'
      ? Object.entries(counts).filter(([key]) => Object.hasOwn(labels, key))
      : [];
  const summary = countEntries
    .map(
      ([key, value]) =>
        `<li><span class="count">${escapeHtml(value)}</span><span>${escapeHtml(labels[key])}${pending.has(key) ? ` · ${escapeHtml(key)}` : ''}</span></li>`,
    )
    .join('');
  const body = sorted
    .map((item) => {
      const status = Object.hasOwn(labels, item?.status) ? item.status : 'unknown';
      const finding =
        item?.finding && item.finding !== item.reason
          ? '<span class="finding">' + escapeHtml(item.finding) + '</span>'
          : '';
      const retry =
        item?.nextAt == null || item.nextAt === ''
          ? ''
          : `<span class="retry">Next check ${escapeHtml(new Date(item.nextAt).toLocaleString())}</span>`;
      return `<tr><td><span class="badge ${status === 'unknown' ? '' : status}">${escapeHtml(labels[status] ?? 'Unknown')}</span></td><td class="file">${escapeHtml(item?.file)}${receiptLink(item)}</td><td>${escapeHtml(item?.action)}</td><td class="reason">${finding}${escapeHtml(item?.reason)}${retry}</td></tr>`;
    })
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${refresh ? '<meta http-equiv="refresh" content="30">' : ''}
<title>Follow-up queue · Gremlin Crew</title>
<style>
:root{font-family:"Segoe UI",system-ui,sans-serif;color:#172c3b;background:#f5f8f8}
*{box-sizing:border-box}body{margin:0}main{max-width:1440px;margin:auto;padding:28px 36px 48px}
header{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:22px}
.eyebrow{margin:0 0 5px;color:#426f70;font-size:.76rem;font-weight:700;letter-spacing:.11em;text-transform:uppercase}
h1{margin:0;font-size:clamp(1.6rem,2.5vw,2.2rem);line-height:1.15}
.revision{margin:0;color:#586b75;font-size:.85rem}h2{font-size:1rem;margin:0 0 12px}
.summary{list-style:none;display:flex;flex-wrap:wrap;gap:8px;padding:0;margin:0 0 22px}
.summary li{display:flex;align-items:center;gap:10px;padding:9px 13px;border:1px solid #dce7e7;border-radius:8px;background:#fff;color:#526771;font-size:.82rem}
.count{color:#173b44;font-size:1.15rem;font-weight:750;font-variant-numeric:tabular-nums}
.panel{background:#fff;border:1px solid #dce7e7;border-radius:10px;overflow:auto;max-height:calc(100vh - 248px)}
.panel h2{padding:17px 18px;margin:0;border-bottom:1px solid #e5eded}
table{width:100%;border-collapse:collapse;text-align:left;font-size:.86rem}
th{position:sticky;top:0;background:#f7fafa;color:#526771;font-size:.72rem;letter-spacing:.06em;text-transform:uppercase}
th,td{padding:12px 16px;vertical-align:top;border-bottom:1px solid #eaf0f0}
tr:last-child td{border-bottom:0}tbody tr:hover{background:#f8fbfb}
th:first-child{width:145px}th:nth-child(2){width:22%}th:nth-child(3){width:13%}
.file{font-weight:650;overflow-wrap:anywhere}.reason{line-height:1.45;overflow-wrap:anywhere}
.badge{display:inline-block;padding:4px 8px;border-radius:5px;background:#e6efef;color:#285c60;font-size:.75rem;font-weight:700;white-space:nowrap}
.badge.verified,.badge.complete{background:#e5f2ed;color:#27604e}
.badge.review{background:#f8eedb;color:#765922}
.badge.blocked{background:#f9e9e7;color:#8a403b}
.finding{display:block;color:#526771;margin-bottom:3px}.file a{display:block;width:fit-content;margin-top:4px;color:#1c6866;font-size:.78rem;font-weight:500}.retry{display:block;margin-top:5px;color:#587078;font-size:.78rem}
.empty{padding:24px 18px;color:#526771}.note{margin:15px 0 0;color:#526771;font-size:.8rem}
@media(max-width:760px){main{padding:20px 14px}header{align-items:flex-start;flex-direction:column}
table,tbody,tr,td{display:block}thead{display:none}tr{padding:12px 14px;border-bottom:1px solid #eaf0f0}
tr:last-child{border:0}td{padding:4px 0;border:0}td:nth-child(3):before{content:"Action  ";color:#587078}
.reason{margin-top:3px}.summary li{flex:1 1 135px}.panel{max-height:none}}
</style>
</head>
<body>
<main>
<header><div><p class="eyebrow">Gremlin Crew · Local follow-up</p><h1>Follow-up queue</h1></div><p class="revision">Revision ${escapeHtml(String(revision).slice(0, 12))}</p></header>
${summary ? `<ul class="summary" aria-label="Status counts">${summary}</ul>` : ''}
<section class="panel" aria-labelledby="queue-heading"><h2 id="queue-heading">Actions and reasons</h2>
${body ? `<table><thead><tr><th scope="col">Status</th><th scope="col">File</th><th scope="col">Original action</th><th scope="col">Reason and next step</th></tr></thead><tbody>${body}</tbody></table>` : '<p class="empty">No follow-up items.</p>'}
</section>
<p class="note">Locally verified fixes still need human review. Nothing is merged automatically.</p>
</main>
</body>
</html>`;
}
