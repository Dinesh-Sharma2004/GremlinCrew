// The generated HTML is private, local and independent of the running Omega worker.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectReport, benchmarkSources } from './viewer.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const ids = process.argv.slice(2);
if (!ids.length) throw Error('Pass one or more completed run IDs.');
const read = (path) => readFileSync(path, 'utf8');
const sources = benchmarkSources(
  resolve(process.env.GREMLIN_STUDIO_TARGET || join(root, '../GremlinTarget')),
);
const snapshots = ids.map((id) => {
  if (!/^[a-zA-Z0-9_-]{1,48}$/.test(id)) throw Error('Invalid shift ID');
  const dir = join(root, 'runs', id);
  if (existsSync(join(dir, 'running.pid')))
    throw Error('Choose a completed shift, or open its latest report in Studio.');
  const data = JSON.parse(read(join(dir, 'report.json')));
  if (data.id !== id || !data.rows?.length) throw Error('No matching receipts');
  return inspectReport(data, sources);
});
const packed = JSON.stringify(snapshots).replaceAll('<', '\\u003c');
const ui = (name) => read(join(root, 'studio/view', name));
const comparison = JSON.stringify(JSON.parse(read(join(root, 'studio/scenarios.json')))).replaceAll(
  '<',
  '\\u003c',
);
const head = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Gremlin Crew · `;
const casesHtml = `${head}Edge cases</title>
<style>body{margin:0}</style></head>
<body><div id="root"></div><script type="application/json" id="comparison">${comparison}</script>
<script>${ui('comparison.js')}
mountComparison(document.getElementById('root'),JSON.parse(document.getElementById('comparison').textContent),()=>{location.href='./inspection.html'},'');
</script></body></html>`;
const html = `${head}File inspector</title>
<style>html,body{margin:0;height:100%}${ui('inspector.css')}</style></head>
<body><div id="root"></div><script type="application/json" id="snapshots">${packed}</script>
<script type="application/json" id="comparison">${comparison}</script>
<script>${ui('inspector.js')}
${ui('comparison.js')}
globalThis.openGremlinComparison=()=>globalThis.showGremlinComparison(JSON.parse(document.getElementById('comparison').textContent),'');
mountGremlinInspector(document.getElementById('root'),JSON.parse(document.getElementById('snapshots').textContent),()=>{location.href='http://127.0.0.1:4192/'});
if(location.hash==='#cases')globalThis.openGremlinComparison();
</script></body></html>`;
const dest = join(root, '.omega', 'gremlin');
mkdirSync(dest, { recursive: true });
writeFileSync(join(dest, 'inspection.html'), html);
writeFileSync(join(dest, 'edge-cases.html'), casesHtml);
console.log(
  'Saved .omega/gremlin/inspection.html with ' +
    snapshots.reduce((n, s) => n + s.rows.length, 0) +
    ' file results. Keep this copy local.',
);
