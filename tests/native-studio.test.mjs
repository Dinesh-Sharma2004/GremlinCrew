import assert from 'node:assert/strict';
import test from 'node:test';

const roles = ['Input', 'Scout', 'Gremlin', 'Author', 'Judge', 'Reporter', 'Final'];

class Element extends EventTarget {
  children = [];
  parentElement = null;
  attributes = new Map();
  classes = new Set();
  clientWidth = 960;
  clientHeight = 600;
  offsetWidth = 960;
  offsetHeight = 600;
  clicks = 0;
  textContent = '';

  classList = {
    add: (...names) => names.forEach((name) => this.classes.add(name)),
    remove: (...names) => names.forEach((name) => this.classes.delete(name)),
    contains: (name) => this.classes.has(name),
    toggle: (name, enabled) => (enabled ? this.classes.add(name) : this.classes.delete(name)),
  };

  set className(value) {
    this.classes = new Set(value.split(/\s+/));
  }
  set rows(value) {
    this.setAttribute('rows', value);
  }
  get rows() {
    return Number(this.getAttribute('rows'));
  }
  get isConnected() {
    return this.parentElement?.isConnected ?? this.root === true;
  }
  get nextElementSibling() {
    return this.sibling(1);
  }
  get previousElementSibling() {
    return this.sibling(-1);
  }

  sibling(delta) {
    const list = this.parentElement?.children ?? [];
    return list[list.indexOf(this) + delta] ?? null;
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  getClientRects() {
    return [this];
  }
  closest() {
    return null;
  }
  querySelector() {
    return null;
  }

  append(...items) {
    for (const item of items) {
      if (typeof item === 'string') this.textContent += item;
      else this.insertBefore(item, null);
    }
  }

  insertBefore(item, anchor) {
    item.remove();
    const index = anchor ? this.children.indexOf(anchor) : this.children.length;
    this.children.splice(index, 0, item);
    item.parentElement = this;
  }

  after(item) {
    this.parentElement.insertBefore(item, this.nextElementSibling);
  }

  remove() {
    if (!this.parentElement) return;
    const list = this.parentElement.children;
    list.splice(list.indexOf(this), 1);
    this.parentElement = null;
  }

  click() {
    if (this.disabled) return;
    this.clicks++;
    this.dispatchEvent(new Event('click'));
  }
}

function queue() {
  const pending = new Map();
  let id = 0;
  return {
    add(callback) {
      pending.set(++id, callback);
      return id;
    },
    cancel: (key) => pending.delete(key),
    get size() {
      return pending.size;
    },
    flush() {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback();
    },
  };
}

class Observer {
  targets = new Set();
  constructor(callback) {
    this.notify = callback;
  }
  observe(target) {
    this.targets.add(target);
  }
  disconnect() {
    this.targets.clear();
  }
}

function installGlobals(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
}

function fixture(t) {
  const frames = queue();
  const timers = queue();
  const observers = {};
  const window = new EventTarget();
  const document = new EventTarget();
  const root = new Element();
  const head = new Element();
  const body = new Element();
  const canvas = new Element();
  const fit = new Element();
  const input = new Element();
  const map = new Element();
  const calls = [];

  root.root = true;
  root.append(head, body);
  body.append(canvas, input);
  input.id = 'run-input';
  input.rows = 6;
  const nodes = roles.map((role) => {
    const node = new Element();
    node.setAttribute('data-id', `node-${role.toLowerCase()}`);
    return node;
  });
  canvas.append(fit, ...nodes);
  canvas.querySelector = (selector) => (selector === 'button[data-testid="map-fit"]' ? fit : null);
  canvas.querySelectorAll = (selector) => {
    assert.equal(selector, '.react-flow__node[data-id]');
    return nodes.filter((node) => node.isConnected);
  };
  map.addEventListener('click', () => {
    canvas.offsetWidth = 960;
  });

  Object.assign(document, {
    documentElement: root,
    head,
    body,
    hidden: false,
    currentScript: { nonce: 'test-nonce' },
    createElement: () => new Element(),
    createTextNode: (text) => text,
    querySelector: (selector) => (selector.includes('[data-choice="map"]') ? map : null),
    querySelectorAll(selector) {
      if (selector === '.canvas.map-canvas[data-testid="canvas"]') {
        return canvas.isConnected ? [canvas] : [];
      }
      assert.ok(selector.includes('textarea#run-input[data-testid="run-input"]'));
      return input.isConnected ? [input] : [];
    },
  });
  window.setTimeout = timers.add;
  installGlobals(t, {
    document,
    window,
    requestAnimationFrame: frames.add,
    cancelAnimationFrame: frames.cancel,
    clearTimeout: timers.cancel,
    getComputedStyle: () => ({ visibility: 'visible', display: 'block' }),
    MutationObserver: class extends Observer {
      constructor(callback) {
        super(callback);
        observers.mutations = this;
      }
    },
    ResizeObserver: class extends Observer {
      constructor(callback) {
        super(callback);
        observers.resize = this;
      }
    },
    openGremlinInspector: () => calls.push('inspector'),
    openGremlinComparison: () => calls.push('comparison'),
  });
  return { document, window, frames, timers, observers, canvas, fit, nodes, input, map, calls };
}

function checkGraph({ canvas, fit, nodes, map, calls, frames, timers, observers }) {
  const bar = canvas.previousElementSibling;
  assert.ok(bar.classList.contains('gc-omega-bar'));
  assert.deepEqual([...observers.resize.targets], [canvas, bar]);
  const [actions, group] = bar.children;
  const [, inspector, compare, fitAll] = actions.children;
  assert.deepEqual(
    actions.children.map((item) => item.textContent),
    ['Ω', 'File inspector', 'Edge cases', 'Fit all'],
  );
  assert.deepEqual(
    group.children.map((item) => item.textContent),
    roles,
  );
  inspector.click();
  compare.click();
  assert.deepEqual(calls, ['inspector', 'comparison']);

  timers.flush();
  assert.equal(fit.clicks, 1);
  fitAll.click();
  assert.equal(fit.clicks, 2);

  const [first, scout, gremlin] = group.children;
  scout.click();
  assert.equal(nodes[1].clicks, 1);
  assert.equal(scout.getAttribute('aria-pressed'), 'true');
  nodes[0].classList.add('selected');
  nodes[2].remove();
  observers.mutations.notify();
  observers.mutations.notify();
  assert.equal(frames.size, 1);
  frames.flush();
  assert.equal(first.getAttribute('aria-pressed'), 'true');
  assert.equal(scout.getAttribute('aria-pressed'), 'false');
  assert.equal(gremlin.disabled, true);
  canvas.append(nodes[2]);
  observers.mutations.notify();
  frames.flush();
  assert.equal(gremlin.disabled, false);

  canvas.offsetWidth = 0;
  gremlin.click();
  assert.equal(map.clicks, 1);
  assert.equal(nodes[2].clicks, 0);
  frames.flush();
  assert.equal(nodes[2].clicks, 1);
  bar.clientWidth = 700;
  observers.resize.notify();
  assert.ok(bar.classList.contains('gc-omega-narrow'));
}

function checkInput({ input, observers, frames, document }) {
  const toggle = input.nextElementSibling;
  assert.ok(input.classList.contains('gc-omega-input'));
  assert.equal(toggle.getAttribute('aria-controls'), input.id);
  assert.equal(toggle.textContent, 'Expand');
  assert.equal(input.rows, 2);
  toggle.click();
  assert.equal(input.rows, 10);
  assert.equal(toggle.textContent, 'Collapse');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.ok(input.classList.contains('gc-omega-expanded'));
  toggle.click();
  assert.equal(input.rows, 2);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(input.classList.contains('gc-omega-expanded'), false);

  input.remove();
  observers.mutations.notify();
  frames.flush();
  assert.equal(input.rows, 6);
  assert.equal(toggle.isConnected, false);
  assert.equal(input.classList.contains('gc-omega-input'), false);

  input.removeAttribute('rows');
  document.body.append(input);
  observers.mutations.notify();
  frames.flush();
  assert.equal(input.rows, 2);
  input.nextElementSibling.click();
}

function checkVisibility({ document, canvas, observers, timers, frames, fit }) {
  canvas.clientWidth = 800;
  observers.resize.notify();
  assert.equal(timers.size, 1);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(timers.size, 0);
  timers.flush();
  assert.equal(fit.clicks, 2);
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  frames.flush();
  timers.flush();
  assert.equal(fit.clicks, 3);
}

function checkPagehide({ document, window, observers, frames, timers, canvas, input }) {
  const bar = canvas.previousElementSibling;
  const toggle = input.nextElementSibling;
  canvas.clientWidth = 720;
  observers.resize.notify();
  observers.mutations.notify();
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(frames.size, 0);
  assert.equal(timers.size, 0);
  assert.equal(observers.mutations.targets.size, 0);
  assert.equal(observers.resize.targets.size, 0);
  assert.equal(bar.isConnected, false);
  assert.equal(toggle.isConnected, false);
  assert.equal(input.getAttribute('rows'), null);
  assert.equal(input.classList.contains('gc-omega-input'), false);
  assert.equal(input.classList.contains('gc-omega-expanded'), false);
  assert.equal(document.head.children.length, 0);
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(frames.size, 0);

  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  frames.flush();
  assert.ok(canvas.previousElementSibling.classList.contains('gc-omega-bar'));
  assert.equal(input.rows, 2);
  window.dispatchEvent(new Event('pagehide'));
}

test('native studio graph controls, compact input and page lifecycle', async (t) => {
  const studio = fixture(t);
  await import('../studio/view/native.js');
  assert.equal(studio.frames.size, 1);
  studio.frames.flush();
  assert.equal(studio.document.head.children[0].nonce, 'test-nonce');
  checkGraph(studio);
  checkInput(studio);
  checkVisibility(studio);
  checkPagehide(studio);
});
