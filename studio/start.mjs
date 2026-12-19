// Prepare a private local copy of the pinned Studio distribution. Never edit npm's copy.
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, delimiter, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { monitor } from './pulse.mjs';
import { prepareViewer, benchmarkSources } from './viewer.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
function omegaDirectory() {
  const candidates = [process.env.GREMLIN_OMEGA_DIR, join(root, 'node_modules/@future-agi/omega')];
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (dir.endsWith('.bin')) candidates.push(resolve(dir, '../@future-agi/omega'));
  }
  return candidates.find((dir) => dir && existsSync(join(dir, 'omega.mjs')));
}
const installed = omegaDirectory();
if (!installed || require(join(resolve(installed), 'package.json')).version !== '1.5.0')
  throw Error('Use npm exec --package=@future-agi/omega@1.5.0 -- node studio/start.mjs');
const local = join(root, '.omega', 'gremlin');
mkdirSync(local, { recursive: true });
const runtime = mkdtempSync(join(local, 'ui-'));
cpSync(installed, runtime, { recursive: true });
const ui = join(runtime, 'studio-ui-app');
const index = join(ui, 'index.html');
const head = readFileSync(index, 'utf8');
if (!head.includes('__OMEGA_STUDIO_CSP_NONCE__') || !head.includes('</head>'))
  throw Error('Unsupported Studio template');
const view = prepareViewer(root);
writeFileSync(
  index,
  head.replace('</head>', () => view + '</head>'),
);
// Preserve the native server, auth, origin checks and controls. Use a separate port and store.
const child = spawn(
  process.execPath,
  [
    join(runtime, 'omega.mjs'),
    'dev',
    '--workflow',
    'omega.workflow.mjs',
    '--host',
    '127.0.0.1',
    '--port',
    '4192',
    '--store',
    join(local, 'studio.sqlite'),
    '--reload',
    'off',
    '--max-concurrent-runs',
    '1',
    ...(process.argv.includes('--no-open') ? ['--no-open'] : []),
  ],
  {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, OMEGA_FI_TRACING: 'off' },
  },
);
const stopMonitor = monitor(
  root,
  ui,
  new Set(
    Object.keys(
      benchmarkSources(resolve(process.env.GREMLIN_STUDIO_TARGET || join(root, '../GremlinTarget'))),
    ),
  ),
);
child.once('close', stopMonitor);
child.on('error', (e) => {
  console.error(e.message);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
