globalThis.mountComparison = function mountComparison(root, data, onClose, nonce) {
  const cases = data.results;
  const style = document.createElement('style');
  style.nonce = nonce;
  style.textContent = `
.gc-review {
  --ink:#202829; --muted:#606b6d; --line:#d8dddc; --paper:#fafbfa;
  --teal:#08665f; --selected:#e0efec; --good:#267249; --bad:#b23d37;
  display:flex; flex-direction:column; width:100%; height:100dvh; overflow:hidden;
  background:var(--paper); color:var(--ink); font:14px/20px "Segoe UI",sans-serif;
  font-variant-numeric:tabular-nums; color-scheme:light;
}
.gc-review * {box-sizing:border-box}
.gc-review :is(button,input,select) {font:inherit;color:inherit}
.gc-review button {border:0;background:none;cursor:pointer;padding:0}
.gc-review :focus-visible {outline:2px solid var(--teal);outline-offset:-2px}
.gc-review :is(h1,h2,h3,p,pre) {margin:0}
.gc-review .top,.gc-review .flow,.gc-review .identity,.gc-review .scores,
.gc-review .score,.gc-review .titleline,.gc-review .row,.gc-review .label {
  display:flex;align-items:center
}
.gc-review .top {height:52px;flex:none;justify-content:space-between;padding:0 24px 0 16px;background:white;border-bottom:1px solid var(--line)}
.gc-review .identity {gap:16px;white-space:nowrap}
.gc-review .back {display:flex;align-items:center;gap:8px;padding:4px 8px;border-radius:3px}
.gc-review .back:before {content:"←";font-size:18px}
.gc-review .back:hover,.gc-review .tabs button:hover,.gc-review .row:hover {background:#e8eceb}
.gc-review .brand {font-weight:600;border-left:1px solid var(--line);padding-left:16px}
.gc-review .identity h1 {font-size:15px;font-weight:600}
.gc-review .identity h1:before {content:"/";color:#929c9c;margin-right:16px;font-weight:400}
.gc-review .scores {gap:20px}
.gc-review .score {gap:8px;font-size:13px;color:var(--muted)}
.gc-review .score strong {color:var(--ink);font-size:15px;font-weight:600}
.gc-review .matrix {display:grid;grid-auto-columns:6px;grid-template-rows:repeat(2,7px);grid-auto-flow:column;gap:3px 2px}
.gc-review .matrix button {grid-row:span 2;display:grid;gap:3px}
.gc-review .matrix i {background:currentColor;border-radius:1px}
.gc-review .matrix button[aria-current=true] {outline:1px solid var(--ink);outline-offset:1px}
.gc-review .matrix button:focus-visible {outline-offset:2px;outline:2px solid var(--teal)}
.gc-review .good {color:var(--good)}
.gc-review .bad {color:var(--bad)}
.gc-review .flow {height:40px;flex:none;justify-content:center;gap:20px;background:#f0f3f2;border-bottom:1px solid var(--line);font-size:13px}
.gc-review .step {display:flex;align-items:center;gap:8px}
.gc-review .step:before {content:"✓";color:var(--good);font-size:13px}
.gc-review .step+.step:after {content:"";width:24px;height:1px;background:#bfc9c7;order:-1;margin-right:12px}
.gc-review .body {display:flex;flex:1;min-height:0}
.gc-review .nav {width:292px;flex:none;display:flex;flex-direction:column;border-right:1px solid var(--line);background:#f4f6f5}
.gc-review .tabs {display:flex;justify-content:space-between;padding:8px 12px 0;border-bottom:1px solid var(--line)}
.gc-review .tabs button {padding:8px 6px;font-size:13px;border-bottom:2px solid transparent}
.gc-review .tabs [aria-pressed=true] {color:var(--teal);font-weight:600;border-color:var(--teal)}
.gc-review .search,.gc-review select {background:white;border:1px solid #cbd2d1;border-radius:4px;height:32px;padding:4px 8px;min-width:0}
.gc-review .search {margin:12px 16px 8px;font-size:13px}
.gc-review .list {overflow:auto;flex:1;min-height:0;scrollbar-width:thin}
.gc-review .group {display:flex;justify-content:space-between;padding:12px 16px 4px;color:var(--muted);font-size:12px;font-weight:600}
.gc-review .row {height:36px;width:100%;gap:8px;padding:0 16px;text-align:left;font-size:13px;border-left:3px solid transparent}
.gc-review .row[aria-current=true] {background:var(--selected);border-color:var(--teal);color:var(--teal);font-weight:600}
.gc-review .truncate {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.gc-review .mark {width:16px;flex:none;text-align:center;font-size:15px}
.gc-review .foot {padding:12px 16px;color:var(--muted);font-size:12px;line-height:16px;border-top:1px solid var(--line)}
.gc-review .mobile {display:none}
.gc-review .detail {flex:1;min-width:0;overflow:auto;padding:24px 28px;background:white;scrollbar-width:thin}
.gc-review .titleline {gap:16px;justify-content:space-between}
.gc-review h2 {font-size:21px;line-height:28px;font-weight:600;overflow-wrap:anywhere}
.gc-review .outcome {font-size:14px;font-weight:600;white-space:nowrap}
.gc-review .source {font:13px/20px Consolas,monospace;color:var(--muted);margin-top:4px;overflow-wrap:anywhere}
.gc-review .reason {margin:12px 0 20px;max-width:88ch;overflow-wrap:anywhere}
.gc-review .compare {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--line);border-radius:4px;overflow:hidden}
.gc-review .cell+.cell {border-left:1px solid var(--line)}
.gc-review .label {justify-content:space-between;gap:4px;font-size:13px;font-weight:600;padding:8px 12px;background:#f3f5f4;border-bottom:1px solid var(--line)}
.gc-review .status {font-weight:400;font-size:12px}
.gc-review pre {font:14px/21px Consolas,"Courier New",monospace;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:2;overflow:auto;scrollbar-width:thin}
.gc-review .cell pre {padding:16px 12px;min-height:80px;max-height:20vh}
.gc-review .cell pre.short {font-size:16px;font-weight:600}
.gc-review .section {font-size:14px;font-weight:600;margin:20px 0 8px}
.gc-review .input {padding:12px 16px;background:#f5f7f6;border:1px solid var(--line);border-radius:4px;max-height:24vh}
.gc-review .impact {color:#465153;max-width:90ch;overflow-wrap:anywhere}
.gc-review .empty {padding:20px 16px;color:var(--muted)}
.gc-review .meta {color:var(--muted);font-size:12px;margin-top:16px}
@media(max-width:1050px) {
  .gc-review .matrix {display:none}
  .gc-review .detail {padding:20px}
  .gc-review .flow {gap:12px}
  .gc-review .step+.step:after {width:12px;margin-right:4px}
}
@media(max-width:800px) {
  .gc-review .body {flex-direction:column}
  .gc-review .nav {width:100%;border:0;border-bottom:1px solid var(--line)}
  .gc-review .list,.gc-review .search,.gc-review .foot {display:none}
  .gc-review .mobile {display:block;margin:8px 16px}
  .gc-review .tabs {padding:0 12px;border:0;justify-content:flex-start;gap:12px}
  .gc-review .tabs button {padding:6px}
  .gc-review .flow {display:grid;grid-template-columns:repeat(4,1fr);height:auto;gap:4px;padding:8px 16px;font-size:12px}
  .gc-review .step {gap:4px}
  .gc-review .step+.step:after {display:none}
  .gc-review .top {padding:0 12px}
  .gc-review .identity,.gc-review .scores {gap:8px}
  .gc-review .brand {display:none}
  .gc-review .identity h1:before {display:none}
  .gc-review .score {flex-direction:column;gap:0;font-size:12px;line-height:16px}
  .gc-review .score strong {font-size:13px}
  .gc-review .back {padding:4px;gap:4px;font-size:13px}
  .gc-review .detail {padding:16px}
}
@media(max-height:760px), (max-width:1050px) {
  .gc-review .detail {padding:16px 20px}
  .gc-review .reason {margin:8px 0 12px}
  .gc-review .section {margin:12px 0 4px}
  .gc-review .meta {margin-top:8px}
  .gc-review .cell pre {min-height:56px;padding:10px 12px;max-height:18vh}
  .gc-review .input {max-height:20vh;padding:8px 12px}
}
@media(max-width:800px) {
  .gc-review .top {height:44px}
  .gc-review .flow {gap:0;padding:4px 16px}
  .gc-review .detail {padding:12px 16px;font-size:13px;line-height:18px}
  .gc-review .meta {margin:6px 0 0;line-height:16px}
  .gc-review .source {font-size:12px;line-height:16px}
  .gc-review .input {max-height:14vh;font-size:13px;line-height:18px}
}
@media(max-width:560px) {
  .gc-review .compare {grid-template-columns:1fr}
  .gc-review .cell {display:grid;grid-template-columns:112px minmax(0,1fr)}
  .gc-review .cell+.cell {border-left:0;border-top:1px solid var(--line)}
  .gc-review .cell pre,.gc-review .cell pre.short {align-self:center;min-height:0;padding:6px 8px;max-height:10vh;font-size:13px;line-height:17px}
  .gc-review .label {padding:6px 8px;border:0;border-right:1px solid var(--line);font-size:12px}
  .gc-review h2 {font-size:17px;line-height:21px}
  .gc-review .reason {margin:6px 0 10px}
  .gc-review .section {margin:8px 0 4px;font-size:13px}
  .gc-review .input {padding:6px 8px;max-height:12vh}
  .gc-review .tabs {justify-content:space-between;gap:0}
}
`;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const button = (cls, text, action) => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.onclick = action;
    return b;
  };
  const app = el('div', 'gc-review');
  root.replaceChildren(style, app);
  const top = el('header', 'top');
  const identity = el('div', 'identity');
  identity.append(
    button('back', 'Back', () => onClose()),
    el('span', 'brand', 'Gremlin Crew'),
    el('h1', '', 'Edge cases'),
  );
  const scores = el('div', 'scores');
  for (const [label, key] of [
    ['Before', 'wasCorrect'],
    ['After', 'correct'],
  ]) {
    const score = el('div', 'score', label);
    const count = cases.filter((c) => c[key]).length;
    score.append(el('strong', '', `${count}/${cases.length}`));
    score.setAttribute('aria-label', `${label}: ${count} of ${cases.length} passing`);
    scores.append(score);
  }
  const matrix = el('div', 'matrix');
  matrix.setAttribute('aria-label', 'Case results, before above and after below');
  const tone = (pass) => (pass ? 'good' : 'bad');
  const verdict = (pass) => (pass ? 'Pass' : 'Fail');
  const bars = cases.map((c, i) => {
    const b = button('', '', () => {
      filter = 'All';
      search.value = '';
      selected = i;
      refresh(true);
    });
    b.title = `${c.name} · Before: ${verdict(c.wasCorrect)} · After: ${verdict(c.correct)}`;
    b.setAttribute('aria-label', b.title);
    b.append(el('i', tone(c.wasCorrect)), el('i', tone(c.correct)));
    matrix.append(b);
    return b;
  });
  if (cases.length <= 40) scores.append(matrix);
  top.append(identity, scores);
  const flow = el('div', 'flow');
  flow.setAttribute('aria-label', 'Completed workflow');
  for (const s of data.steps) flow.append(el('span', 'step', s.charAt(0).toUpperCase() + s.slice(1)));
  const body = el('div', 'body');
  const nav = el('nav', 'nav');
  nav.setAttribute('aria-label', 'Cases');
  const tabs = el('div', 'tabs');
  const search = el('input', 'search');
  search.type = 'search';
  search.placeholder = 'Search cases';
  search.setAttribute('aria-label', search.placeholder);
  const list = el('div', 'list');
  const select = el('select', 'mobile');
  select.setAttribute('aria-label', 'Selected case');
  const notice = 'PR gates use simulated checks. CI replay is illustrative.';
  nav.append(tabs, search, list, select, el('div', 'foot', notice));
  const detail = el('main', 'detail');
  body.append(nav, detail);
  app.append(top, flow, body);

  let filter = 'All';
  let selected = cases.findIndex(
    (c) => c.group === 'PR gate' && c.outcome === 'Fixed' && /re[- ]?run/i.test(c.name + ' ' + c.reason),
  );
  if (selected < 0) selected = cases.findIndex((c) => c.outcome === 'Fixed');
  if (selected < 0 && cases.length) selected = 0;
  const filters = ['All', 'Fixed', 'Unchanged', 'Failing'];
  for (const f of filters)
    tabs.append(
      button('', f, () => {
        filter = f;
        refresh(true);
      }),
    );
  search.oninput = () => refresh(true);
  select.onchange = () => choose(Number(select.value));

  function format(value, input = false) {
    if (input && typeof value === 'string') return value;
    if (input && value && !Array.isArray(value) && typeof value === 'object')
      return (
        '{\n' +
        Object.entries(value)
          .map(([key, v]) => '  ' + JSON.stringify(key) + ': ' + JSON.stringify(v))
          .join(',\n') +
        '\n}'
      );
    if (
      Array.isArray(value) &&
      value.length &&
      value.every(
        (v) =>
          v && typeof v === 'object' && ['job', 'attempt', 'seq', 'state'].every((k) => Object.hasOwn(v, k)),
      )
    )
      return value.map((v) => [v.job, v.attempt, v.seq, v.state].join(' · ')).join('\n');
    if (!input && JSON.stringify(value).length < 64) return JSON.stringify(value);
    return JSON.stringify(value, null, 2);
  }

  function impact(c) {
    if (c.group === 'PR gate') {
      const denied = /^(false|block(ed)?|fail(ed)?|reject(ed)?|deny|pending)$/i.test(String(c.expected));
      const allowed = /^(OK|true|pass(ed)?|allow(ed)?|success|merge)$/i.test(String(c.expected));
      if (denied) return 'A false pass could promote a draft without all required evidence.';
      if (allowed) return 'A false failure could block a valid pull request and trigger unnecessary reruns.';
      return 'An incorrect gate decision can block a valid change or promote a draft before all checks pass.';
    }
    if (c.group === 'CI replay')
      return 'Using a stale or out-of-order event can report the wrong job state for the latest attempt.';
    return 'A different result changes the value passed to the next workflow step, even when the input stays the same.';
  }

  function choose(i) {
    selected = i;
    select.value = String(i);
    for (const row of list.querySelectorAll('button'))
      row.setAttribute('aria-current', String(Number(row.dataset.index) === i));
    bars.forEach((b, j) => b.setAttribute('aria-current', String(j === i)));
    detail.replaceChildren();
    detail.scrollTop = 0;
    const c = cases[i];
    if (!c) {
      detail.append(el('p', 'empty', 'No matching cases.'));
      return;
    }
    const heading = el('div', 'titleline');
    heading.append(el('h2', '', c.name), el('span', 'outcome ' + tone(c.correct), c.outcome));
    detail.append(heading, el('div', 'source', c.file), el('p', 'reason', c.reason));
    const compare = el('div', 'compare');
    for (const [label, key, pass] of [
      ['Expected', 'expected'],
      ['Original', 'before', c.wasCorrect],
      ['Corrected', 'after', c.correct],
    ]) {
      const cell = el('section', 'cell');
      const title = el('h3', 'label', label);
      if (pass !== undefined) title.append(el('span', 'status ' + tone(pass), verdict(pass)));
      const value = format(c[key]);
      const pre = el('pre', value.length < 18 ? 'short' : '', value);
      pre.tabIndex = 0;
      cell.append(title, pre);
      compare.append(cell);
    }
    const input = el('pre', 'input', format(c.input, true));
    input.tabIndex = 0;
    detail.append(
      compare,
      el('h3', 'section', c.group === 'CI replay' ? 'Input · job, attempt, sequence, state' : 'Input'),
      input,
      el('h3', 'section', 'Why it matters'),
      el('p', 'impact', impact(c)),
    );
    const date = new Date(data.at);
    const stamp = Number.isNaN(date.valueOf())
      ? data.at
      : date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    const origin =
      c.group === 'CI replay' ? 'Illustrative CI replay' : `${c.group} · baseline ${data.revision}`;
    detail.append(el('div', 'meta', `${origin} · ${stamp}`));
    const note = el('p', 'mobile meta', notice);
    detail.append(note);
  }

  function refresh(reveal) {
    Array.from(tabs.children).forEach((b, i) =>
      b.setAttribute('aria-pressed', String(filters[i] === filter)),
    );
    const query = search.value.trim().toLowerCase();
    const groups = new Map();
    const visible = [];
    cases.forEach((c, i) => {
      if (filter !== 'All' && !(filter === 'Failing' ? !c.correct : c.outcome === filter)) return;
      if (query && ![c.name, c.reason, c.group, c.file, c.outcome].join(' ').toLowerCase().includes(query))
        return;
      if (!groups.has(c.group)) groups.set(c.group, []);
      groups.get(c.group).push(i);
      visible.push(i);
    });
    if (!visible.includes(selected)) selected = visible[0] ?? -1;
    list.replaceChildren();
    select.replaceChildren();
    select.disabled = !visible.length;
    if (!visible.length) {
      const option = el('option', '', 'No matching cases');
      option.value = '-1';
      select.append(option);
      list.append(el('p', 'empty', 'No matching cases.'));
    }
    for (const [group, indices] of groups) {
      const title = el('h3', 'group', group);
      title.append(el('span', '', indices.length));
      list.append(title);
      const optgroup = el('optgroup');
      optgroup.label = group;
      for (const i of indices) {
        const c = cases[i];
        const row = button('row', undefined, () => choose(i));
        row.dataset.index = i;
        row.title = `${c.name} · ${c.outcome}`;
        row.setAttribute('aria-label', row.title);
        const mark = el('span', 'mark ' + tone(c.correct), c.correct ? '✓' : '×');
        mark.setAttribute('aria-hidden', 'true');
        row.append(mark, el('span', 'truncate', c.name));
        list.append(row);
        const option = el('option', '', `${c.name} — ${c.outcome}`);
        option.value = String(i);
        optgroup.append(option);
      }
      select.append(optgroup);
    }
    choose(selected);
    if (reveal) {
      const active = list.querySelector('[aria-current="true"]');
      if (active) active.scrollIntoView({ block: 'nearest' });
    }
  }
  refresh(true);
};

globalThis.showGremlinComparison = (data, nonce) => {
  if (!data?.results?.length) return;
  const el = document.createElement('dialog');
  el.setAttribute('aria-label', 'Regression comparison');
  const sheet = document.createElement('style');
  sheet.nonce = nonce;
  sheet.textContent =
    '.gc-comparisons{padding:0;inset:0;margin:0;width:100vw;max-width:none;height:100dvh;max-height:none;border:0;overflow:hidden}';
  el.className = 'gc-comparisons';
  el.append(sheet);
  const wrap = document.createElement('div');
  const host = wrap.attachShadow({ mode: 'open' });
  const content = document.createElement('div');
  host.append(content);
  el.append(wrap);
  document.body.append(el);
  el.addEventListener('close', () => el.remove(), { once: true });
  el.showModal();
  globalThis.mountComparison(content, data, () => el.close(), nonce);
  host.querySelector('button')?.focus({ preventScroll: true });
};
