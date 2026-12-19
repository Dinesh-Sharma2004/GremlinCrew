import { characterizationNotice } from './pr-body.mjs';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LIMIT = 1900;
const STATUSES = ['ready', 'held', 'rejected', 'clean', 'error'];

function statusOf(row) {
  return row.status;
}

function oneLine(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(text, limit) {
  if (limit <= 0) return '';
  if (text.length <= limit) return text;
  const prefix = text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, '');
  return `${prefix}…`;
}

function elapsedHours(events) {
  const last = events.findLast((event) => event.kind === 'shift_finished');
  const elapsed = Number(last?.elapsedMs);
  return Number.isFinite(elapsed) ? (elapsed / 3600000).toFixed(1) : '0.0';
}

function rejectionReasons(row) {
  const reasons = row.verdict?.reasons ?? row.reasons ?? row.verdict?.reason ?? row.reason ?? 'unspecified';
  const list = Array.isArray(reasons) ? reasons : [reasons];
  return list.length ? list : ['unspecified'];
}

function topReasons(rows) {
  const counts = new Map();
  for (const row of rows) {
    if (statusOf(row) !== 'rejected') continue;
    for (const reason of rejectionReasons(row)) {
      const raw = oneLine(reason?.reason ?? reason?.message ?? reason);
      const name = /[\\/@]|token|secret|bearer|password/i.test(raw)
        ? 'See local report'
        : raw || 'unspecified';
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }

  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([reason, count]) => `${count} × ${clip(reason, 160)}`);
}

function attentionLine(row) {
  const kills = row.verdict?.gains?.length ?? 0;
  const gate = oneLine(row.gate ?? row.verdict?.gate ?? statusOf(row));
  const pr = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(row.pr) ? row.pr : '';
  const link = pr ? ` ${pr}` : '';
  return `- ${oneLine(row.file)} +${kills} kills ${gate}${link}`;
}

function failureLine(row) {
  return `- ${oneLine(row.file)} (see local report)`;
}

function sections(rows) {
  const reasons = topReasons(rows);
  const attention = rows.filter((row) => ['ready', 'held'].includes(statusOf(row)));
  const failed = rows.filter((row) => statusOf(row) === 'error');
  const parts = [];

  if (reasons.length) parts.push(`Top rejection reasons:\n${reasons.join('\n')}`);
  if (attention.length) parts.push(`Needs you:\n${attention.map(attentionLine).join('\n')}`);
  if (failed.length) parts.push(`Failed:\n${failed.map(failureLine).join('\n')}`);
  return parts;
}

export function brief(report) {
  const rows = report.rows;
  const id = clip(oneLine(report.id), 48);
  const queued = Array.isArray(report.queued) ? report.queued.length : report.queued;
  const hours = elapsedHours(report.events ?? []);
  const counts = STATUSES.map((status) => {
    const count = rows.filter((row) => statusOf(row) === status).length;
    return `${status}: ${count}`;
  });

  const header = `${id} — ${rows.length} of ${queued} files — ${hours}h`;
  const title = [header, counts.join(' · '), ...(report.characterize ? [characterizationNotice] : [])].join(
    '\n',
  );
  const footer = `Full report: runs/${id}/index.html`;

  const parts = sections(rows);
  const budget = Math.floor((LIMIT - title.length - footer.length - 1) / Math.max(parts.length, 1)) - 1;
  return [title, ...parts.map((text) => clip(text, budget)), footer].join('\n');
}

function webhookUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid webhook URL');
  }
  if (url.protocol !== 'https:') throw new Error('Webhook requires HTTPS');
  if (url.username || url.password) throw new Error('Invalid webhook credentials');
  return url;
}

function discordHost(hostname) {
  return /(^|\.)discord(?:app)?\.com$/i.test(hostname);
}

export async function send(report, dir, { fetch = globalThis.fetch, env = process.env } = {}) {
  const target = env.GREMLIN_WEBHOOK_URL;
  if (!target) return;

  const marker = join(dir, 'report.sent');
  if (existsSync(marker)) return;

  const url = webhookUrl(target);
  const message = brief(report);
  const payload = discordHost(url.hostname) ? { content: message } : { text: message };

  let response;
  try {
    response = await fetch(url.href, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('Webhook delivery failed');
  }

  const status = response?.status;
  const accepted =
    status === undefined ? response?.ok === true : Number.isInteger(status) && status >= 200 && status < 300;
  if (!accepted || response?.ok === false) throw new Error('Webhook returned an unsuccessful response');

  writeFileSync(marker, 'sent\n', 'utf8');
}
