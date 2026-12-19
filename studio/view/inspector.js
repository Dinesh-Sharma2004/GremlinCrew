globalThis.mountGremlinInspector = function mountGremlinInspector(root, runs, onClose) {
  'use strict';
  const doc = root.ownerDocument;
  const list = Array.isArray(runs) ? runs : [];
  const roles = ['Input', 'Scout', 'Gremlin', 'Author', 'Judge', 'Reporter', 'Final'];
  const outcomes = ['held', 'rejected', 'clean', 'ready', 'error'];
  const paths = {
    back: 'M19 12H5m6-6-6 6 6 6',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    check: 'm5 12 4 4L19 6',
    file: 'M6 3h8l5 5v13H6zM14 3v6h5M9 13h7m-7 4h5',
    down: 'm6 9 6 6 6-6',
    next: 'm9 6 6 6-6 6',
    prev: 'm15 6-6 6 6 6',
    code: 'm8 6-6 6 6 6m8-12 6 6-6 6M14 4l-4 16',
    target: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 2v5m0 10v5M2 12h5m10 0h5',
    logo: 'M4 9 2 4l7 3a12 12 0 0 1 6 0l7-3-2 5v5l-4 5H8l-4-5ZM8 11l2 2m6-2-2 2m-4 3h4',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1',
    info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5',
  };
  function el(tag, cls, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = String(text);
    return n;
  }
  function icon(name, size = 16) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    const p = doc.createElementNS(ns, 'path');
    Object.entries({
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    }).forEach(([k, v]) => svg.setAttribute(k, v));
    p.setAttribute('d', paths[name]);
    svg.append(p);
    return svg;
  }
  function button(cls, label, action, glyph) {
    const b = el('button', cls);
    b.type = 'button';
    if (glyph) b.append(icon(glyph));
    if (label) b.append(el('span', '', label));
    b.addEventListener('click', action);
    return b;
  }
  function select(label, cls, change) {
    const wrap = el('div', 'gi-select ' + cls);
    const s = el('select');
    s.setAttribute('aria-label', label);
    s.addEventListener('change', () => change(s.value));
    wrap.append(s, icon('down', 14));
    return [wrap, s];
  }
  function option(s, value, text) {
    const o = el('option', '', text);
    o.value = value;
    s.append(o);
  }
  const rowsOf = (r) => (Array.isArray(r?.rows) ? r.rows : []);
  const gains = (r) => r?.verdict?.gains || [];
  const hasEvidence = (r) => gains(r).length || r.status === 'held';
  const gained = (m) => !!m && gains(row).includes(m.key);
  const status = (r) => (outcomes.includes(r?.status) ? r.status : 'unknown');
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  let runIndex = 0;
  let run, rows, row, fileIndex, mutationIndex, step, tab;
  const formatScore = (v) => (Number.isFinite(v) ? Number(v.toFixed(1)) + '%' : '—');
  const strict = (v) => formatScore(v.oldScore) + ' → ' + formatScore(v.newScore);
  const attempts = (r) => (r?.probes || []).reduce((n, p) => n + p.trials.length, 0);
  const app = el('div', 'gi');
  root.replaceChildren(app);
  const top = el('header', 'gi-top');
  const back = button('gi-back', 'Omega Studio', () => onClose?.(), 'back');
  const brand = el('div', 'gi-brand');
  const mark = el('span', 'gi-mark');
  mark.append(icon('logo', 24));
  brand.append(
    mark,
    el('strong', '', 'Gremlin Crew'),
    el('span', 'gi-slash', '/'),
    el('h1', '', 'File inspector'),
  );
  const [runWrap, runSelect] = select('Inspection run', 'gi-run', (v) => loadRun(Number(v)));
  list.forEach((r, i) =>
    option(
      runSelect,
      i,
      `${r.kind}  ·  ${r.id}  ·  ${rowsOf(r).length}${r.queued > rowsOf(r).length ? '/' + r.queued : ''} files completed`,
    ),
  );
  if (!list.length) {
    option(runSelect, '', 'No runs available');
    runSelect.disabled = true;
  }
  const compare = button('gi-edge', 'Edge cases', () => globalThis.openGremlinComparison());
  top.append(back, brand, compare, runWrap);
  const tracker = el('nav', 'gi-track');
  tracker.setAttribute('aria-label', 'Inspection workflow');
  const stepButtons = roles.map((name, i) => {
    const b = button('gi-step', '', () => {
      step = i;
      tab = i === 3 ? 'Generated test' : i === 4 && row?.probes?.length ? 'Probes' : 'Source';
      renderTracker();
      renderDetail();
    });
    tracker.append(b);
    return b;
  });
  const body = el('div', 'gi-body');
  const rail = el('aside', 'gi-rail');
  rail.setAttribute('aria-label', 'Files');
  const railHead = el('div', 'gi-railhead');
  const railTitle = el('div', 'gi-railtitle');
  const total = el('span', 'gi-total');
  total.setAttribute('aria-live', 'polite');
  railTitle.append(el('h2', '', 'Files'), total);
  const searchWrap = el('label', 'gi-search');
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Search';
  search.setAttribute('aria-label', 'Search files');
  search.addEventListener('input', () => renderFiles(false));
  searchWrap.append(icon('search'), search);
  const [filterWrap, filter] = select('Filter by outcome', 'gi-filter', () => renderFiles(true));
  option(filter, '', 'All outcomes');
  outcomes.forEach((s) => option(filter, s, cap(s)));
  railHead.append(railTitle, searchWrap, filterWrap);
  const files = el('div', 'gi-files');
  rail.append(railHead, files);
  const main = el('main', 'gi-main');
  const [pickerWrap, picker] = select('Choose file', 'gi-picker', (v) => chooseFile(Number(v)));
  const detail = el('div', 'gi-detail');
  main.append(pickerWrap, detail);
  body.append(rail, main);
  app.append(top, tracker, body);
  function loadRun(index) {
    runIndex = index;
    run = list[index];
    rows = rowsOf(run);
    if (run) runSelect.value = String(index);
    runSelect.title = run ? `${run.kind} · ${run.id} · Revision ${run.revision}` : '';
    search.value = '';
    filter.value = '';
    picker.replaceChildren();
    rows.forEach((r, i) => option(picker, i, `${r.file} · ${cap(status(r))}`));
    if (!rows.length) option(picker, '', 'No completed files');
    picker.disabled = !rows.length;
    chooseFile(Math.max(0, rows.findIndex(hasEvidence)));
  }
  function chooseFile(index) {
    fileIndex = index;
    row = rows[index];
    if (row) picker.value = String(index);
    const mutations = row?.before || [];
    mutationIndex = mutations.findIndex(gained);
    if (mutationIndex < 0)
      mutationIndex = Math.max(
        0,
        mutations.findIndex((m) => /surviv/i.test(m.status)),
      );
    step = row?.partial && row.code ? 3 : 2;
    tab = step === 3 ? 'Generated test' : 'Source';
    renderFiles(true);
    renderTracker();
    renderDetail();
    main.scrollTop = 0;
  }
  function badge(r) {
    return el('span', 'gi-badge gi-' + status(r), cap(status(r)));
  }
  function reveal(container, item, center = false) {
    if (!item || !container.clientHeight) return;
    const a = container.getBoundingClientRect(),
      b = item.getBoundingClientRect();
    if (center) container.scrollTop += b.top - a.top - (a.height - b.height) / 2;
    else if (b.top < a.top) container.scrollTop += b.top - a.top;
    else if (b.bottom > a.bottom) container.scrollTop += b.bottom - a.bottom;
  }
  function renderFiles(keep) {
    const q = search.value.trim().toLowerCase();
    let n = 0,
      active;
    const frag = doc.createDocumentFragment();
    rows.forEach((r, i) => {
      if ((filter.value && r.status !== filter.value) || !r.file.toLowerCase().includes(q)) return;
      n++;
      const b = button('gi-file', '', () => {
        chooseFile(i);
        files.querySelector('[aria-current=true]')?.focus({ preventScroll: true });
      });
      const slash = Math.max(r.file.lastIndexOf('/'), r.file.lastIndexOf('\\'));
      const name = el('span', 'gi-filename');
      name.append(el('strong', '', r.file.slice(slash + 1)));
      if (slash >= 0) name.title = r.file;
      b.append(icon('file', 16), name, badge(r));
      b.title = r.file;
      if (i === fileIndex) {
        b.setAttribute('aria-current', 'true');
        active = b;
      }
      frag.append(b);
    });
    total.textContent = n === rows.length ? String(n) : `${n} / ${rows.length}`;
    if (!n) frag.append(el('p', 'gi-empty', rows.length ? 'No matching files.' : 'No completed files.'));
    files.replaceChildren(frag);
    if (keep) requestAnimationFrame(() => reveal(files, active));
    else files.scrollTop = 0;
  }
  function renderTracker() {
    const m = row?.mutationCount ?? row?.before?.length ?? 0;
    const subtitles = [
      row ? 'File selected' : 'No file',
      row?.source ? 'Source available' : 'Source check',
      row?.partial ? 'Run summary' : count(m, 'mutation'),
      row?.code ? 'Test available' : 'Test authoring',
      row?.verdict ? count(row.reportedGains ?? gains(row).length, 'gain') : 'Suite review',
      row?.notes ? 'Notes available' : 'File outcome',
      row?.steps?.includes('final') ? 'Completed' : 'Not recorded',
    ];
    stepButtons.forEach((b, i) => {
      const done = !!row?.steps?.includes(roles[i].toLowerCase());
      b.classList.toggle('gi-done', done);
      b.setAttribute('aria-pressed', String(step === i));
      b.setAttribute(
        'aria-label',
        `${roles[i]}: ${subtitles[i]}, ${done ? 'completed' : 'completion not recorded'}`,
      );
      const dot = el('span', 'gi-stepdot');
      if (done) dot.append(icon('check', 14));
      else dot.textContent = i + 1;
      const text = el('span', 'gi-steptext');
      text.append(el('strong', '', roles[i]), el('small', '', subtitles[i]));
      b.replaceChildren(dot, text);
      b.disabled = !row;
    });
  }
  function explanation() {
    const v = row.verdict,
      m = row.before || [];
    return [
      `${run.kind} run ${run.id}${run.revision ? ' · Revision ' + run.revision : ''} · ${count(run.queued, 'file')} queued.`,
      row.source
        ? `Source snapshot: ${count(row.source.split('\n').length, 'line')}. ${row.clean ? 'Verified test-only changes.' : 'Review the source at the pinned revision.'}`
        : 'No source snapshot was recorded for this file.',
      row.notes ||
        (m.length
          ? `Inspect ${count(m.length, 'mutation')} against the original source.${v ? ' ' + count(gains(row).length, 'mutation') + ' newly caught.' : ''}`
          : 'No mutation candidates were recorded for this file.'),
      row.code
        ? 'The generated test is available in the Generated test tab.'
        : 'No generated test was recorded for this file.',
      `Suite passes: ${row.passes ?? 'Unavailable'} · Gate: ${row.gate || 'Not recorded'}. ${v ? `Strict score: ${strict(v)}.` : 'No strict score was measured.'}`,
      row.notes || row.reason || `Recorded outcome: ${cap(status(row))}. No additional notes.`,
      row.steps?.includes('final')
        ? `Final step completed. File outcome: ${cap(status(row))}.`
        : 'Final step completion was not recorded.',
    ][step];
  }
  function metric(label, value) {
    const block = el('div', 'gi-metric');
    block.append(el('dt', '', label), el('dd', '', value));
    return block;
  }
  function renderDetail() {
    detail.replaceChildren();
    if (!row) {
      const blank = el('div', 'gi-blank');
      blank.append(
        icon('file', 32),
        el('h2', '', run ? 'No completed files' : 'No inspection runs'),
        el('p', '', run ? 'This run has no file results to inspect.' : 'Run data is not available.'),
      );
      detail.append(blank);
      return;
    }
    const summary = el('header', 'gi-summary');
    const title = el('div', 'gi-title');
    const line = el('div', 'gi-titleline');
    line.append(el('h2', '', row.file), badge(row));
    title.append(line);
    if (row.reason) title.append(el('p', 'gi-reason', row.reason));
    const metrics = el('dl', 'gi-metrics');
    if (row.verdict) metrics.append(metric('Strict score', strict(row.verdict)));
    metrics.append(metric('Suite passes', row.passes ?? '—'), metric('Gate', row.gate || 'Not recorded'));
    summary.append(title, metrics);
    const context = el('section', 'gi-context');
    context.append(icon('info'), el('h3', '', roles[step]), el('span', '', explanation()));
    const mutations = row.before || [];
    const change = el('section', 'gi-change');
    const bar = el('div', 'gi-changebar');
    bar.append(el('h3', '', 'Mutation'));
    const diff = el('div', 'gi-diff');
    diff.setAttribute('aria-label', 'Mutation diff');
    const viewer = el('section', 'gi-viewer');
    detail.append(summary, context, change, viewer);
    if (mutations.length) {
      const [wrap, sel] = select('Select mutation', 'gi-mutations', (v) => update(Number(v)));
      mutations.forEach((m, i) =>
        option(
          sel,
          i,
          `${i + 1} of ${mutations.length}  ·  Line ${m.line}  ·  ${m.status}${gained(m) ? '  ·  Newly caught' : ''}`,
        ),
      );
      const prev = button('gi-arrow', '', () => update(mutationIndex - 1), 'prev');
      const next = button('gi-arrow', '', () => update(mutationIndex + 1), 'next');
      prev.setAttribute('aria-label', 'Previous mutation');
      next.setAttribute('aria-label', 'Next mutation');
      bar.append(wrap, prev, next);
      change.append(bar, diff);
      function update(i) {
        if (!mutations[i]) return;
        mutationIndex = i;
        sel.value = String(i);
        prev.disabled = i === 0;
        next.disabled = i === mutations.length - 1;
        const m = mutations[i];
        diff.replaceChildren();
        for (const [sign, value, cls] of [
          ['−', m.original, 'minus'],
          ['+', m.replacement, 'plus'],
        ]) {
          const line = el('div', 'gi-diffline gi-' + cls);
          line.append(
            el('span', 'gi-lineno', m.line),
            el('span', 'gi-sign', sign),
            el(
              'code',
              value === '' ? 'gi-removed' : '',
              value === '' ? (cls === 'plus' ? 'Line removed' : 'Empty line') : value,
            ),
          );
          diff.append(line);
        }
        renderViewer(viewer);
      }
      update(mutationIndex);
    } else {
      if (row.probes?.some((p) => p.line)) {
        const [wrap, selectLine] = select('Select probed line', 'gi-mutations', (v) => {
          mutationIndex = Number(v);
          renderViewer(viewer);
        });
        row.probes.forEach((p, i) =>
          option(
            selectLine,
            i,
            'Line ' + p.line + ' · ' + count(p.trials.length, 'attempt') + ' · ' + p.trials.at(-1),
          ),
        );
        selectLine.value = String(mutationIndex);
        bar.firstChild.textContent = 'Probed line';
        bar.append(wrap);
      } else
        bar.append(
          el(
            'span',
            'gi-muted',
            row.partial
              ? 'See the full local receipt for the exact diff'
              : row.notes
                ? 'No probed lines in this excerpt'
                : 'No candidate available',
          ),
        );
      change.append(bar);
      renderViewer(viewer);
    }
  }
  const highlightKeywords = new Set([
    'function',
    'return',
    'const',
    'let',
    'var',
    'if',
    'else',
    'try',
    'catch',
    'throw',
    'new',
    'class',
    'import',
    'export',
    'from',
    'async',
    'await',
    'def',
    'for',
    'while',
    'in',
    'of',
    'true',
    'false',
    'null',
    'None',
    'assert',
    'public',
    'private',
    'static',
    'void',
  ]);

  function highlightDigit(ch) {
    return ch >= '0' && ch <= '9';
  }

  function highlightWord(ch) {
    return highlightDigit(ch) || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
  }

  function highlightQuoteEnd(text, start, unmatched) {
    const quote = text[start];
    if (unmatched.has(quote)) return -1;
    for (let i = start + 1; i < text.length; i++) {
      if (text[i] === quote) return i + 1;
      if (text[i] === '\\') i++;
    }
    unmatched.add(quote);
    return -1;
  }

  function highlightNumberEnd(text, start) {
    let end = start;
    while (highlightDigit(text[end])) end++;
    if (text[end] !== '.' || !highlightDigit(text[end + 1])) return end;
    let fraction = end + 1;
    while (highlightDigit(text[fraction])) fraction++;
    return highlightWord(text[fraction]) ? end : fraction;
  }

  function highlightWordToken(text, start) {
    if (highlightDigit(text[start])) {
      const end = highlightNumberEnd(text, start);
      if (!highlightWord(text[end])) return [end, 'gi-number'];
    }
    let end = start + 1;
    while (highlightWord(text[end])) end++;
    const keyword = highlightKeywords.has(text.slice(start, end));
    return [end, keyword ? 'gi-keyword' : ''];
  }

  function highlightToken(text, start, unmatched) {
    const ch = text[start];
    if (ch === '#' || (ch === '/' && text[start + 1] === '/')) {
      return [text.length, 'gi-comment'];
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const end = highlightQuoteEnd(text, start, unmatched);
      if (end !== -1) return [end, 'gi-string'];
    }
    if (highlightWord(ch)) return highlightWordToken(text, start);
    return [start + 1, ''];
  }

  function highlight(code, text) {
    const unmatched = new Set();
    let plain = 0;
    let cursor = 0;
    while (cursor < text.length) {
      const [end, cls] = highlightToken(text, cursor, unmatched);
      if (cls) {
        code.append(doc.createTextNode(text.slice(plain, cursor)));
        code.append(el('span', cls, text.slice(cursor, end)));
        plain = end;
      }
      cursor = end;
    }
    code.append(doc.createTextNode(text.slice(plain)));
  }
  function renderViewer(viewer) {
    viewer.replaceChildren();
    const tabs = el('div', 'gi-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'File evidence');
    const panel = el('div', 'gi-panel');
    panel.setAttribute('role', 'tabpanel');
    panel.tabIndex = 0;
    const labels = ['Source', 'Generated test', 'Probes'];
    const buttons = labels.map((name, i) => {
      const activate = () => {
        tab = name;
        renderViewer(viewer);
        viewer.querySelector('[aria-selected=true]').focus({ preventScroll: true });
      };
      const b = button('gi-tab', name, activate);
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(tab === name));
      b.tabIndex = tab === name ? 0 : -1;
      if (i === 2) b.append(el('span', 'gi-probecount', attempts(row)));
      b.addEventListener('keydown', (e) => {
        const dest = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[e.key];
        if (dest !== undefined) {
          e.preventDefault();
          buttons[dest].click();
        }
      });
      tabs.append(b);
      return b;
    });
    panel.setAttribute('aria-label', tab);
    viewer.append(tabs, panel);
    if (tab === 'Probes') {
      panel.classList.add('gi-probes');
      if (!row.probes?.length) panel.append(el('p', 'gi-empty', 'No probe outcomes were recorded.'));
      for (const probe of row.probes || []) {
        const section = el('section', 'gi-probe');
        section.append(el('h4', '', `Probe ${probe.index}`));
        if (!probe.trials.length) section.append(el('p', '', 'No trials recorded.'));
        probe.trials.forEach((trial, i) => {
          const p = el('div', 'gi-trial');
          p.append(el('span', '', `Trial ${i + 1}`), el('code', '', trial));
          section.append(p);
        });
        panel.append(section);
      }
      return;
    }
    const source = tab === 'Source';
    const text = source ? row.source : row.code;
    const target = source ? (row.before?.[mutationIndex]?.line ?? row.probes?.[mutationIndex]?.line) : null;
    if (!text) {
      panel.append(
        el('p', 'gi-empty', source ? 'Source unavailable for this file.' : 'No generated test available.'),
      );
      return;
    }
    const code = el('div', 'gi-code');
    let changed;
    text.split(/\r?\n/).forEach((s, i) => {
      const line = el('div', 'gi-codeline');
      const no = el('span', 'gi-lineno', i + 1);
      no.setAttribute('aria-hidden', 'true');
      const content = el('code');
      highlight(content, s);
      line.append(no, content);
      if (i + 1 === target) {
        changed = line;
        line.classList.add('gi-changed');
      }
      code.append(line);
    });
    panel.append(code);
    if (changed) {
      const jump = button('gi-jump', `Line ${target}`, () => reveal(panel, changed, true), 'target');
      jump.title = 'Center changed line';
      tabs.append(jump);
      requestAnimationFrame(() => reveal(panel, changed, true));
    } else if (target) tabs.append(el('span', 'gi-outside', `Line ${target} outside snapshot`));
  }
  loadRun(runIndex);
};
