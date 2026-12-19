(() => {
  'use strict';

  const nonce = document.currentScript.nonce;
  const canvasSelector = '.canvas.map-canvas[data-testid="canvas"]';
  const nodeSelector = '.react-flow__node[data-id]';
  const fitSelector = 'button[data-testid="map-fit"]';
  const inputSelector = [
    'form.input-form[data-testid="input-editor"] textarea#run-input[data-testid="run-input"]',
    '.composer textarea.json-field',
    '.composer-box textarea.json-field',
    '.composer textarea.composer-message',
    '.composer-box textarea.composer-message',
  ].join(',');
  const roles = ['Input', 'Scout', 'Gremlin', 'Author', 'Judge', 'Reporter', 'Final'];
  const prefix = 'gc-omega';
  const inputs = new Map();
  let workspace = null;
  let frame = 0;
  let stopped = false;

  const style = document.createElement('style');
  style.nonce = nonce;
  style.textContent = `
    .gc-omega-bar,
    .gc-omega-bar *,
    .gc-omega-toggle {
      box-sizing: border-box;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }

    .gc-omega-bar {
      --gc-omega-accent: var(--brand, var(--accent, #7c5cdb));
      display: flex;
      flex: 0 0 40px;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
      min-width: 0;
      height: 40px;
      padding: 5px 10px;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      color: inherit;
      isolation: isolate;
    }

    .gc-omega-actions,
    .gc-omega-roles {
      display: flex;
      align-items: center;
      min-width: 0;
    }

    .gc-omega-actions {
      flex: 0 0 auto;
      gap: 6px;
    }

    .gc-omega-roles {
      justify-content: flex-end;
      gap: 2px;
    }

    .gc-omega-mark {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 26px;
      margin-right: 3px;
      color: var(--gc-omega-accent);
      font-size: 22px;
      line-height: 1;
      font-weight: 750;
    }

    .gc-omega-bar .gc-omega-button,
    .gc-omega-toggle {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      min-width: 0;
      height: 28px;
      margin: 0;
      padding: 0 9px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: var(--surface);
      color: inherit;
      font-size: 12px;
      font-weight: 550;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      touch-action: manipulation;
      transition: background-color 120ms ease, border-color 120ms ease;
    }

    .gc-omega-bar .gc-omega-primary {
      background: var(--gc-omega-accent);
      border-color: var(--gc-omega-accent);
      color: var(--on-brand, #fff);
      font-weight: 600;
    }

    .gc-omega-bar .gc-omega-role {
      height: 26px;
      padding: 0 7px;
      border-color: transparent;
      background: transparent;
      color: var(--muted);
      font-size: 11.5px;
    }

    .gc-omega-bar .gc-omega-role[aria-pressed="true"] {
      background: var(--bg);
      border-color: var(--border);
      color: inherit;
      font-weight: 650;
    }

    .gc-omega-bar .gc-omega-button:not(:disabled):hover,
    .gc-omega-toggle:hover {
      background: var(--bg);
      border-color: var(--gc-omega-accent, var(--accent, #7c5cdb));
      color: inherit;
    }

    .gc-omega-bar .gc-omega-primary:not(:disabled):hover {
      background: var(--gc-omega-accent);
      color: var(--on-brand, #fff);
      filter: brightness(1.09);
    }

    .gc-omega-bar .gc-omega-button:focus-visible,
    .gc-omega-toggle:focus-visible {
      outline: 2px solid var(--gc-omega-accent, var(--accent, #7c5cdb));
      outline-offset: 2px;
    }

    .gc-omega-bar .gc-omega-button:disabled {
      opacity: .45;
      cursor: default;
    }

    .gc-omega-icon {
      display: inline-block;
      flex: none;
      width: 14px;
      height: 14px;
      position: relative;
      color: inherit;
      pointer-events: none;
    }

    .gc-omega-file::before {
      content: "";
      position: absolute;
      inset: 0 2px;
      border: 1.4px solid currentColor;
      border-radius: 2px;
    }

    .gc-omega-file::after {
      content: "";
      position: absolute;
      left: 5px;
      top: 5px;
      width: 4px;
      height: 1px;
      background: currentColor;
      box-shadow: 0 3px currentColor;
    }

    .gc-omega-fit {
      background:
        linear-gradient(currentColor, currentColor) left top / 5px 1.5px,
        linear-gradient(currentColor, currentColor) left top / 1.5px 5px,
        linear-gradient(currentColor, currentColor) right top / 5px 1.5px,
        linear-gradient(currentColor, currentColor) right top / 1.5px 5px,
        linear-gradient(currentColor, currentColor) left bottom / 5px 1.5px,
        linear-gradient(currentColor, currentColor) left bottom / 1.5px 5px,
        linear-gradient(currentColor, currentColor) right bottom / 5px 1.5px,
        linear-gradient(currentColor, currentColor) right bottom / 1.5px 5px;
      background-repeat: no-repeat;
    }

    .gc-omega-bar.gc-omega-narrow {
      flex-direction: column-reverse;
      flex-basis: auto;
      height: auto;
      min-height: 70px;
      gap: 5px;
      padding: 5px 8px;
    }

    .gc-omega-narrow .gc-omega-roles {
      width: 100%;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 2px;
    }

    .gc-omega-narrow .gc-omega-role {
      flex: 1 0 auto;
      padding: 0 4px;
      font-size: 11px;
    }

    .gc-omega-narrow .gc-omega-actions {
      width: 100%;
    }

    .gc-omega-narrow .gc-omega-actions .gc-omega-button:last-child {
      margin-left: auto;
    }

    .gc-omega-bar.gc-omega-fallback {
      width: 100%;
      grid-column: 1 / -1;
    }

    textarea.gc-omega-input {
      box-sizing: border-box !important;
      min-height: calc(2lh + 16px) !important;
      height: auto !important;
      max-height: none !important;
      resize: vertical !important;
      overflow-y: auto !important;
      flex: 0 1 auto;
    }

    textarea.gc-omega-input:not(.gc-omega-expanded):focus {
      min-height: calc(2lh + 12px) !important;
    }

    textarea.gc-omega-input.gc-omega-expanded {
      min-height: min(36vh, calc(10lh + 20px)) !important;
    }

    .gc-omega-toggle {
      --gc-omega-accent: var(--brand, var(--accent, #7c5cdb));
      align-self: flex-end;
      justify-self: end;
      flex: 0 0 auto;
      height: 24px;
      padding: 0 7px;
      margin: 3px 0;
      color: var(--muted);
      background: var(--surface);
      font-size: 11px;
      font-weight: 500;
    }

    .gc-omega-toggle::before {
      content: "";
      width: 6px;
      height: 6px;
      margin: 2px 2px 0 1px;
      border-top: 1.5px solid currentColor;
      border-left: 1.5px solid currentColor;
      transform: rotate(45deg);
    }

    .gc-omega-toggle[aria-expanded="true"]::before {
      margin-top: -2px;
      transform: rotate(225deg);
    }

    @media (prefers-reduced-motion: reduce) {
      .gc-omega-bar .gc-omega-button,
      .gc-omega-toggle {
        transition: none;
      }
    }
  `;

  function element(tag, className, text) {
    const el = document.createElement(tag);
    el.className = `${prefix}-${className}`;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function button(label, className, action, icon) {
    const el = element('button', 'button');
    el.type = 'button';
    if (className) el.classList.add(`${prefix}-${className}`);
    if (icon) {
      const glyph = element('span', 'icon');
      glyph.classList.add(`${prefix}-${icon}`);
      glyph.setAttribute('aria-hidden', 'true');
      el.append(glyph);
    }
    el.append(document.createTextNode(label));
    el.addEventListener('click', action);
    return el;
  }

  function normalized(text) {
    return (text || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  }

  function roleNodes(canvas) {
    const nodes = Array.from(canvas.querySelectorAll(nodeSelector));
    const matches = new Map();
    const unused = new Set(nodes);

    for (const role of roles) {
      const key = normalized(role);
      const node = nodes.find((item) => {
        if (!unused.has(item)) return false;
        const id = normalized(item.getAttribute('data-id'));
        return id === key || id === `node${key}` || id === `${key}node`;
      });
      if (node) {
        matches.set(role, node);
        unused.delete(node);
      }
    }

    for (const node of unused) {
      const labels = new Set();
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode.textContent.trim().toLowerCase();
        if (text) labels.add(text);
      }
      const role = roles.find((name) => !matches.has(name) && labels.has(name.toLowerCase()));
      if (role) matches.set(role, node);
    }
    return matches;
  }

  function visible(el) {
    if (!el || !el.isConnected || document.hidden) return false;
    if (!el.getClientRects().length || !el.offsetWidth || !el.offsetHeight) return false;
    const css = getComputedStyle(el);
    return css.visibility !== 'hidden' && css.visibility !== 'collapse';
  }

  function fitControl(state) {
    return (
      state.canvas.querySelector(fitSelector) ||
      state.column?.querySelector(fitSelector) ||
      (document.querySelectorAll(canvasSelector).length === 1 ? document.querySelector(fitSelector) : null)
    );
  }

  function fit(state, manual = false) {
    if (workspace !== state || !visible(state.canvas)) return false;
    const control = fitControl(state);
    if (!control || control.disabled || control.getAttribute('aria-disabled') === 'true') {
      return false;
    }

    if (!manual) {
      const nodes = roleNodes(state.canvas);
      if (nodes.size !== roles.length) return false;
      for (const node of nodes.values()) {
        if (!visible(node)) return false;
      }
    }

    clearTimeout(state.timer);
    state.timer = 0;
    state.initialized = true;
    state.pending = false;
    state.retries = 0;
    state.fittedSize = state.size;
    control.click();
    return true;
  }

  function scheduleFit(state, delay = 180) {
    if (workspace !== state || !state.pending || document.hidden) return;
    clearTimeout(state.timer);
    state.timer = window.setTimeout(() => {
      state.timer = 0;
      if (workspace !== state || !state.pending || !visible(state.canvas)) return;
      if (state.initialized && state.size === state.fittedSize) {
        state.pending = false;
        return;
      }
      if (!fit(state) && state.retries < 12) {
        state.retries += 1;
        scheduleFit(state, Math.min(100 + state.retries * 40, 500));
      }
    }, delay);
  }

  function updateSize(state) {
    if (workspace !== state) return;
    const width = state.canvas.clientWidth;
    const height = state.canvas.clientHeight;
    const toolbarWidth = state.bar.clientWidth;
    if (toolbarWidth) {
      state.bar.classList.toggle(`${prefix}-narrow`, toolbarWidth < 852);
    }
    if (!width || !height) {
      clearTimeout(state.timer);
      state.timer = 0;
      return;
    }
    const size = `${width}:${height}`;
    if (state.size === size) return;
    state.size = size;
    state.pending = !state.initialized || size !== state.fittedSize;
    state.retries = 0;
    clearTimeout(state.timer);
    state.timer = 0;
    if (state.pending) scheduleFit(state, state.initialized ? 220 : 110);
  }

  function updateRoles(state) {
    const nodes = roleNodes(state.canvas);
    const selected = Array.from(nodes.entries()).find(
      ([, node]) => node.classList.contains('selected') || node.getAttribute('aria-selected') === 'true',
    );
    for (const [role, control] of state.buttons) {
      control.disabled = !nodes.has(role);
      control.setAttribute('aria-pressed', String(selected?.[0] === role));
    }
    state.fitButton.disabled = !fitControl(state);
    if (state.pending && !state.timer && visible(state.canvas)) {
      scheduleFit(state, 110);
    }
  }

  // Studio switches from two columns to Story and Map tabs on small screens.
  function onMap(state, action) {
    if (visible(state.canvas)) return action();
    const map = document.querySelector('[data-testid="view-toggle"] [data-choice="map"]');
    if (map) map.click();
    requestAnimationFrame(() => {
      if (workspace === state && visible(state.canvas)) action();
    });
  }

  function toolbar(state) {
    const bar = element('div', 'bar');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Omega workflow tools');

    const actions = element('div', 'actions');
    const mark = element('span', 'mark', 'Ω');
    mark.setAttribute('aria-hidden', 'true');

    const inspector = button(
      'File inspector',
      'primary',
      () => {
        if (typeof globalThis.openGremlinInspector === 'function') {
          globalThis.openGremlinInspector();
        }
      },
      'file',
    );

    state.fitButton = button('Fit all', '', () => onMap(state, () => fit(state, true)), 'fit');
    const compare = button('Edge cases', 'compare', () => globalThis.openGremlinComparison());
    actions.append(mark, inspector, compare, state.fitButton);

    const group = element('div', 'roles');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Inspect workflow node');

    for (const role of roles) {
      const control = button(role, 'role', () =>
        onMap(state, () => {
          const node = roleNodes(state.canvas).get(role);
          if (!node) return;
          node.click();
          for (const [name, item] of state.buttons) {
            item.setAttribute('aria-pressed', String(name === role));
          }
        }),
      );
      control.setAttribute('aria-label', `Inspect ${role}`);
      control.setAttribute('aria-pressed', 'false');
      state.buttons.set(role, control);
      group.append(control);
    }

    bar.append(actions, group);
    return bar;
  }

  function placement(canvas) {
    const column = canvas.closest('.workspace-column');
    const main = canvas.closest('.workspace-main');
    if (main)
      return {
        column: main,
        parent: main,
        anchor: main.querySelector(':scope > .story-pane') || main.querySelector(':scope > .map-pane'),
      };
    if (column && column !== canvas) {
      let anchor = canvas;
      while (anchor.parentElement !== column) anchor = anchor.parentElement;
      return { column, parent: column, anchor };
    }

    let anchor = canvas;
    let parent = canvas.parentElement;
    while (parent && parent !== document.body) {
      const css = getComputedStyle(parent);
      if (!css.display.includes('flex') || css.flexDirection.startsWith('column')) {
        break;
      }
      anchor = parent;
      parent = parent.parentElement;
    }
    return { column: null, parent, anchor };
  }

  function placeToolbar(state) {
    const { column, parent, anchor } = placement(state.canvas);
    if (!parent) return;
    state.column = column;
    state.bar.classList.toggle(`${prefix}-fallback`, !column);
    if (state.bar.parentElement !== parent || state.bar.nextElementSibling !== anchor) {
      parent.insertBefore(state.bar, anchor);
    }
  }

  function mount(canvas) {
    const state = {
      canvas,
      column: null,
      buttons: new Map(),
      initialized: false,
      pending: true,
      retries: 0,
      timer: 0,
      size: '',
      fittedSize: '',
      observer: null,
    };
    workspace = state;
    state.bar = toolbar(state);
    placeToolbar(state);

    state.onCanvasClick = () => {
      requestAnimationFrame(() => {
        if (workspace === state) updateRoles(state);
      });
    };
    canvas.addEventListener('click', state.onCanvasClick, true);

    state.observer = new ResizeObserver(() => updateSize(state));
    state.observer.observe(canvas);
    state.observer.observe(state.bar);
    updateSize(state);
    updateRoles(state);
  }

  function unmount() {
    if (!workspace) return;
    const state = workspace;
    workspace = null;
    clearTimeout(state.timer);
    state.observer.disconnect();
    state.canvas.removeEventListener('click', state.onCanvasClick, true);
    state.bar.remove();
    for (const [input, record] of inputs) restoreInput(input, record);
    inputs.clear();
  }

  function restoreInput(input, record) {
    record.toggle.remove();
    input.classList.remove(`${prefix}-input`, `${prefix}-expanded`);
    if (record.rows === null) input.removeAttribute('rows');
    else input.setAttribute('rows', record.rows);
  }

  function addInput(input) {
    const record = {
      rows: input.getAttribute('rows'),
      expanded: false,
      toggle: element('button', 'toggle', 'Expand'),
    };
    const toggle = record.toggle;
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Expand workflow input');
    if (input.id) toggle.setAttribute('aria-controls', input.id);

    input.classList.add(`${prefix}-input`);
    input.rows = 2;

    toggle.addEventListener('click', () => {
      record.expanded = !record.expanded;
      input.classList.toggle(`${prefix}-expanded`, record.expanded);
      input.rows = record.expanded ? 10 : 2;
      toggle.setAttribute('aria-expanded', String(record.expanded));
      const label = record.expanded ? 'Collapse' : 'Expand';
      toggle.textContent = label;
      toggle.setAttribute('aria-label', `${label} workflow input`);
    });

    input.after(toggle);
    inputs.set(input, record);
  }

  function updateInputs() {
    const found = new Set(
      Array.from(document.querySelectorAll(inputSelector)).filter(
        (input) => !input.closest('.CodeMirror, .cm-editor, [data-codemirror]'),
      ),
    );

    for (const [input, record] of inputs) {
      if (!found.has(input)) {
        restoreInput(input, record);
        inputs.delete(input);
      }
    }

    for (const input of found) {
      const record = inputs.get(input);
      if (!record) {
        addInput(input);
      } else {
        if (record.toggle.previousElementSibling !== input) input.after(record.toggle);
        input.classList.add(`${prefix}-input`);
        input.classList.toggle(`${prefix}-expanded`, record.expanded);
        const rows = record.expanded ? 10 : 2;
        if (input.rows !== rows) input.rows = rows;
      }
    }
  }

  function reconcile() {
    frame = 0;
    if (stopped) return;
    const canvases = Array.from(document.querySelectorAll(canvasSelector));
    const canvas =
      canvases.find(visible) ||
      (workspace && canvases.includes(workspace.canvas) ? workspace.canvas : canvases[0]);

    if (workspace && workspace.canvas !== canvas) unmount();
    if (!canvas) {
      style.remove();
      return;
    }

    if (!style.isConnected) (document.head || document.documentElement).append(style);
    if (!workspace) {
      mount(canvas);
    } else {
      placeToolbar(workspace);
      updateRoles(workspace);
    }
    updateInputs();
  }

  function queueReconcile() {
    if (!frame && !stopped) frame = requestAnimationFrame(reconcile);
  }

  const mutations = new MutationObserver(queueReconcile);

  function onVisibilityChange() {
    if (document.hidden) {
      if (workspace) {
        clearTimeout(workspace.timer);
        workspace.timer = 0;
      }
      return;
    }
    queueReconcile();
    if (workspace) {
      updateSize(workspace);
      if (workspace.pending) scheduleFit(workspace);
    }
  }

  function start() {
    stopped = false;
    mutations.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    queueReconcile();
  }

  function stop() {
    stopped = true;
    mutations.disconnect();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    cancelAnimationFrame(frame);
    frame = 0;
    unmount();
    style.remove();
  }

  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && stopped) start();
  });
  start();
})();
