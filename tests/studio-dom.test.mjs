import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import '../studio/view/inspector.js';

class Element {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tag = tag;
    this.children = [];
    this.events = {};
    this.dataset = {};
    this.attributes = {};
    this.value = '';
    this.text = '';
    this.className = '';
    this.scrollTop = 0;
    this.classList = {
      contains: (key) => this.className.split(' ').includes(key),
      add: (key) => {
        if (!this.classList.contains(key)) this.className += ' ' + key;
      },
      remove: (key) => {
        this.className = this.className
          .split(' ')
          .filter((x) => x !== key)
          .join(' ');
      },
      toggle: (key, force = !this.classList.contains(key)) => {
        this.classList[force ? 'add' : 'remove'](key);
        return force;
      },
    };
  }
  get firstChild() {
    return this.children[0];
  }
  get textContent() {
    return this.text + this.children.map((c) => c.textContent ?? c).join('');
  }
  set textContent(text) {
    this.text = String(text);
    this.children = [];
  }
  append(...children) {
    this.children.push(...children);
  }
  after(node) {
    this.nextElementSibling = node;
  }
  prepend(...children) {
    this.children.unshift(...children);
  }
  replaceChildren(...children) {
    this.text = '';
    this.children = children;
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }
  getAttribute(key) {
    return this.attributes[key] ?? null;
  }
  addEventListener(type, fn) {
    this.events[type] = fn;
  }
  dispatch(type, data = {}) {
    return (this.events[type] ?? this['on' + type])?.(data);
  }
  click() {
    if (!this.disabled) return this.dispatch('click');
  }
  change(value) {
    this.value = String(value);
    return this.dispatch('change');
  }
  focus() {
    this.ownerDocument.activeElement = this;
  }
  remove() {
    this.removed = true;
  }
  close() {
    this.dispatch('close');
  }
  showModal() {
    this.open = true;
  }
  attachShadow() {
    this.shadowRoot = new Element(this.ownerDocument, 'root');
    return this.shadowRoot;
  }
  scrollIntoView() {
    this.scrolled = true;
  }
  getBoundingClientRect() {
    return { top: 0, bottom: 50, height: 50 };
  }
  querySelectorAll(selector) {
    const matches = (n) => {
      if (selector.startsWith('.')) return n.classList.contains(selector.slice(1));
      if (selector.startsWith('[')) {
        const [key, value] = selector.slice(1, -1).replaceAll('"', '').split('=');
        return n.getAttribute(key) === value;
      }
      return n.tag === selector;
    };
    return this.children
      .filter((n) => n instanceof Element)
      .flatMap((n) => [...(matches(n) ? [n] : []), ...n.querySelectorAll(selector)]);
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0];
  }
}
function screen() {
  const doc = {
    createElement: (tag) => new Element(doc, tag),
    createElementNS: (_, tag) => new Element(doc, tag),
    createTextNode: (text) => text,
    createDocumentFragment: () => new Element(doc, 'fragment'),
    addEventListener: () => {},
  };
  doc.body = doc.createElement('body');
  return doc;
}
function context(t) {
  const doc = screen();
  const names = [
    'document',
    'requestAnimationFrame',
    'mountGremlinInspector',
    'mountComparison',
    'showGremlinComparison',
    'openGremlinComparison',
  ];
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  t.after(() => {
    for (const key of names) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  });
  globalThis.document = doc;
  globalThis.requestAnimationFrame = (fn) => fn();
  return doc;
}
const sample = () => ({
  id: 'example',
  kind: 'CLI',
  revision: 'abc',
  queued: 3,
  sources: { 'src/approx_equal.js': 'export default function equal(n){\nreturn n <= 0;\n}' },
  rows: [
    {
      file: 'src/approx_equal.js',
      status: 'held',
      source: 'return n <= 0;',
      passes: 3,
      gate: 'pending',
      steps: ['input', 'scout', 'gremlin', 'author', 'judge', 'reporter', 'final'],
      before: [
        { key: 'x', line: 1, original: 'n<=0', replacement: 'n<0', status: 'Survived' },
        { key: 'y', line: 10, original: 'return 0', replacement: '', status: 'Killed' },
      ],
      probes: [{ line: 1, trials: ['distinguished'] }],
      verdict: { oldScore: 50, newScore: 100, gains: ['x'] },
      code: 'assert.equal(equal(0), true);',
    },
    {
      file: 'src/reject.js',
      status: 'rejected',
      before: [],
      probes: [{ line: 2, trials: ['same result on both versions'] }],
      reason: 'inconclusive baseline',
    },
    { file: 'src/clean.js', status: 'clean', before: [], probes: [], notes: 'No survivors' },
  ],
});
const label = (name) => '[aria-label="' + name + '"]';

test('Inspector follows a file from source through its assertions, probes and final disposition', (t) => {
  const root = context(t).body;
  let closed = false;
  globalThis.mountGremlinInspector(root, [sample(), { id: 'empty', rows: [] }], () => {
    closed = true;
  });
  assert.equal(root.querySelectorAll('.gi-step').length, 7);
  assert.match(root.querySelector('.gi-diff').textContent, /n<0/);
  root.querySelector(label('Next mutation')).click();
  assert.match(root.querySelector('.gi-diff').textContent, /Line removed/);
  root.querySelector(label('Previous mutation')).click();
  root.querySelector(label('Select mutation')).change(0);
  const steps = root.querySelectorAll('.gi-step');
  for (const [index, step] of steps.entries()) {
    step.click();
    if (index === 3) assert.match(root.querySelector('.gi-viewer').textContent, /assert.equal/);
    if (index === 4) assert.match(root.querySelector('.gi-viewer').textContent, /distinguished/);
  }
  root.querySelector(label('Filter by outcome')).change('rejected');
  assert.equal(root.querySelectorAll('.gi-file').length, 1);
  root.querySelector('.gi-file').click();
  assert.match(root.querySelector('.gi-main').textContent, /inconclusive baseline/);
  root.querySelector(label('Select probed line')).change(0);
  const search = root.querySelector('input');
  search.value = 'absent';
  search.dispatch('input');
  assert.match(root.textContent, /No matching files/);
  root.querySelector(label('Choose file')).change(2);
  assert.match(root.querySelector('.gi-detail').textContent, /No survivors/);
  root.querySelector('select').change(1);
  assert.match(root.textContent, /No completed files/);
  root.querySelector('button').click();
  assert.equal(closed, true);
});

test('Comparison filters real scenarios and keeps the expected, old and corrected behavior distinct', async (t) => {
  const doc = context(t);
  await import('../studio/view/comparison.js');
  const data = JSON.parse(readFileSync(new URL('../studio/scenarios.json', import.meta.url)));
  globalThis.showGremlinComparison(data, 'test');
  const dialog = doc.body.querySelector('dialog');
  assert.ok(dialog.open);
  const content = dialog.querySelector('div').shadowRoot;
  const select = content.querySelector('select');
  for (const [i, item] of data.results.entries()) {
    select.change(i);
    assert.ok(content.querySelectorAll('h2').some((n) => n.textContent === item.name));
  }
  const field = content.querySelector('input');
  field.value = 'xyzmissing';
  field.dispatch('input');
  assert.match(content.textContent, /No matching cases/);
  assert.ok(select.disabled);
  field.value = '';
  field.dispatch('input');
  for (const label of ['Fixed', 'Unchanged', 'Failing', 'All']) {
    const control = content.querySelectorAll('button').find((n) => n.textContent === label);
    control.click();
    assert.equal(control.getAttribute('aria-pressed'), 'true');
  }
  dialog.close();
  assert.ok(dialog.removed);
});

test('Studio bridge handles live progress, draft receipts, report import and bad files without real network', async () => {
  const doc = screen(),
    slot = doc.createElement('div'),
    empty = doc.createElement('article'),
    answer = doc.createElement('p');
  const key = '123456789abc';
  const meta = { file: 'src/approx_equal.js', status: 'held' };
  const result = {
    evidence: 'runs/studio-' + key,
    passes: 3,
    newKills: 1,
    before: 80,
    after: 100,
    generatedTest: 'assert.ok(true);',
    reason: 'local',
  };
  answer.textContent = key + '/reporter ' + JSON.stringify(meta) + ' ' + JSON.stringify(result);
  doc.querySelectorAll = (s) => (s.includes('answer-text') ? [answer] : []);
  doc.querySelector = (s) => (s.includes('composer') ? slot : s.includes('story-empty') ? empty : null);
  let refresh, observe, opened;
  const filename = fileURLToPath(new URL('../studio/view/bridge.js', import.meta.url));
  const ctx = {
    document: doc,
    AbortSignal,
    setInterval: (fn) => {
      refresh = fn;
    },
    MutationObserver: class {
      constructor(fn) {
        observe = fn;
      }
      observe() {}
    },
    mountGremlinInspector: (_root, runs) => {
      opened = runs[0];
    },
  };
  runInNewContext(readFileSync(filename, 'utf8'), ctx, { filename });
  ctx.connectInspector(sample(), '', 'test');
  assert.match(slot.textContent, /No benchmark running/);
  slot.querySelector('button').click();
  assert.match(slot.textContent, /Close demo/);
  observe();
  const receipt = answer.nextElementSibling;
  assert.match(receipt.textContent, /80% → 100%/);
  receipt
    .querySelectorAll('button')
    .find((b) => b.textContent === 'Show raw output')
    .click();
  assert.equal(answer.classList.contains('gc-raw-hidden'), false);
  receipt
    .querySelectorAll('button')
    .find((b) => b.textContent.startsWith('Inspect file'))
    .click();
  assert.equal(opened.kind, 'Studio');
  const dialog = doc.body.querySelector('dialog');
  const upload = dialog.querySelector('input');
  const load = async (report) => {
    upload.files = [{ size: 123, text: async () => JSON.stringify(report) }];
    await upload.change('test');
  };
  await load({ rows: [] });
  assert.match(dialog.textContent, /Could not open/);
  await load({
    ...sample(),
    events: [{ kind: 'checkpoint', phase: 'finished', completed: ['final'], file: meta.file }],
  });
  assert.equal(opened.kind, 'CLI');
  assert.equal(opened.rows[0].steps[0], 'final');
  assert.ok(opened.rows[0].source.includes('equal'));
  await load({ ...sample(), revision: 'changed' });
  assert.equal(opened.rows[0].source, '');
  dialog.close();
  assert.ok(dialog.removed);
  const data = encodeURIComponent(
    JSON.stringify({ state: 'Running', done: 2, queued: 4, role: 'Judge', file: meta.file }),
  );
  ctx.fetch = async () => ({
    ok: true,
    text: async () => '<meta name="gc-progress" content="' + data + '">',
  });
  await refresh();
  assert.match(slot.textContent, /Judge/);
  ctx.fetch = async () => ({ ok: false });
  await refresh();
  assert.match(slot.textContent, /Status unavailable/);
  answer.textContent = 'invalid';
  observe();
  assert.ok(receipt.removed);
});

test('Highlighting preserves escaped strings, comments, numbers and long unfinished input', (t) => {
  const root = context(t).body,
    run = sample();
  const lines = [
    'const x = 12.75; // comment',
    'return "a\\"b";',
    "let y = 'can\\'t';",
    '"' + '\\"'.repeat(50000) + '\\',
    'return true;',
  ];
  run.rows[0].source = lines.join('\n');
  globalThis.mountGremlinInspector(root, [run], () => {});
  const blocks = root.querySelector('.gi-code').querySelectorAll('code');
  assert.deepEqual(
    blocks.map((n) => n.textContent),
    lines,
  );
  assert.equal(blocks[0].querySelector('.gi-number').textContent, '12.75');
  assert.equal(blocks[0].querySelector('.gi-comment').textContent, '// comment');
  assert.equal(blocks[1].querySelector('.gi-string').textContent, '"a\\"b"');
  assert.equal(blocks[4].querySelector('.gi-keyword').textContent, 'return');
});
