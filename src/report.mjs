import { characterizationNotice } from './pr-body.mjs';
import { brief } from './reporter.mjs';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const ui = (file) => readFileSync(new URL('../ui/' + file, import.meta.url), 'utf8');

export function render(dir, report) {
  // Insert the JSON last. The less-than escape keeps even hostile closing tags inside the data block.
  const markdown = brief(report);
  writeFileSync(resolve(dir, 'brief.md'), markdown);
  const data = JSON.stringify({ ...report, markdown }).replaceAll('<', '\\u003c');
  const html = ui('index.html')
    .replace('</header>', () =>
      report.characterize
        ? '</header><p class="wrap" role="note">' + characterizationNotice + '</p>'
        : '</header>',
    )
    .replace('<!--FOLLOW_UP-->', report.followUp ? '<a href="follow-up/index.html">Follow-up queue</a>' : '')
    .replace('<!--STYLES-->', () => '<style>' + ui('brief.css') + '</style>')
    .replace('<!--APP-->', () => '<script>' + ui('app.js') + '</script>')
    .replace('<!--DATA-->', () => '<script id="evidence" type="application/json">' + data + '</script>');
  const file = resolve(dir, 'index.html');
  writeFileSync(file + '.tmp', html, { flush: true });
  renameSync(file + '.tmp', file);
  return file;
}
