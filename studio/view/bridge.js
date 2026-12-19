function connectInspector(sample, css, nonce) {
  'use strict';
  const doc = document;
  function make(tag, text, cls) {
    const el = doc.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  const runs = [sample];
  globalThis.openGremlinComparison = () => globalThis.showGremlinComparison(sample.comparison, nonce);
  const original = new Map(Object.entries(sample.sources));
  for (const row of sample.rows) row.source = original.get(row.file) || '';
  function readReport(report) {
    if (!report || !Array.isArray(report.rows) || !report.rows.length || report.rows.length > 1000)
      throw Error('Choose a report.json with completed files.');
    const phases = new Map();
    for (const event of report.events || []) {
      if (event.kind === 'checkpoint' && event.phase === 'finished' && Array.isArray(event.completed))
        phases.set(event.file, event.completed);
    }
    const rows = report.rows.map((r) => {
      if (typeof r?.file !== 'string' || typeof r.status !== 'string' || !Array.isArray(r.before))
        throw Error('Unrecognized report format.');
      if (
        !r.before.every(
          (m) =>
            m &&
            typeof m.key === 'string' &&
            typeof m.original === 'string' &&
            typeof m.replacement === 'string',
        )
      )
        throw Error('A mutation record is incomplete.');
      const probes = Array.isArray(r.probes) ? r.probes.filter((p) => Array.isArray(p?.trials)) : [];
      return {
        file: r.file,
        status: r.status,
        reason: String(r.reason || ''),
        gate: String(r.gate || 'unknown'),
        clean: r.clean === true,
        passes: Number(r.passes) || 0,
        before: r.before,
        code: typeof r.code === 'string' ? r.code : null,
        probes,
        steps: phases.get(r.file) || [],
        verdict: r.verdict && Array.isArray(r.verdict.gains) ? r.verdict : null,
        source: report.revision === sample.revision ? original.get(r.file) || '' : '',
      };
    });
    return {
      id: String(report.id || 'Local report'),
      revision: String(report.revision || ''),
      queued: Number(report.queued) || rows.length,
      kind: 'CLI',
      rows,
    };
  }

  function parseAnswer(node) {
    const parts = /^([a-f0-9]{12})\/reporter\s+(\{.*?\})\s*(\{[\s\S]+\})$/.exec(node.textContent.trim());
    if (!parts) return null;
    try {
      const meta = JSON.parse(parts[2]),
        result = JSON.parse(parts[3]);
      if (
        meta.file !== 'src/approx_equal.js' ||
        result.evidence !== 'runs/studio-' + parts[1] ||
        !['clean', 'rejected', 'held', 'error', 'ready'].includes(meta.status) ||
        !Number.isSafeInteger(result.passes)
      )
        return null;
      return { key: parts[1], meta, result };
    } catch {
      return null;
    }
  }
  function studioRow({ key, meta, result }) {
    const completed = Array.from(doc.querySelectorAll('.workspace-main .react-flow__node[data-id]'))
      .filter((node) => node.querySelector('.map-card[data-status="done"]'))
      .map((node) => node.dataset.id);
    const gain = Number.isSafeInteger(result.newKills) ? result.newKills : null;
    const notes =
      gain === null
        ? 'Full mutation records are available in the local receipt.'
        : gain +
          ' additional mutation' +
          (gain === 1 ? '' : 's') +
          ' caught. Open the report for individual mutation identities.';
    return {
      id: 'Studio · ' + key.slice(0, 6),
      kind: 'Studio',
      revision: sample.revision,
      queued: 1,
      rows: [
        {
          file: meta.file,
          source: original.get(meta.file) || '',
          status: meta.status,
          reason: result.reason || '',
          gate: 'unconfigured',
          passes: result.passes,
          code: typeof result.generatedTest === 'string' ? result.generatedTest : null,
          verdict:
            Number.isFinite(result.before) && Number.isFinite(result.after)
              ? { oldScore: result.before, newScore: result.after, gains: [] }
              : null,
          before: [],
          probes: [],
          notes,
          steps: completed,
          reportedGains: gain,
          partial: true,
        },
      ],
    };
  }
  function latestReceipt() {
    const answers = doc.querySelectorAll('.workspace-main article.turn [data-testid="answer-text"]');
    const node = answers[answers.length - 1];
    return node && parseAnswer(node);
  }
  function showReceipts() {
    for (const node of doc.querySelectorAll('.workspace-main article.turn [data-testid="answer-text"]')) {
      const existing = node.nextElementSibling;
      const answer = parseAnswer(node);
      if (existing?.classList.contains('gc-receipt')) {
        if (answer?.key === existing.dataset.run) continue;
        existing.remove();
        node.classList.remove('gc-raw-hidden');
      }
      if (!answer) continue;
      const { key, meta, result } = answer;
      const card = make('section', '', 'gc-sample gc-receipt');
      card.dataset.run = key;
      const heading = make('header');
      heading.append(make('h2', meta.file), make('span', meta.status, 'gc-verdict'));
      const metrics = make('div', '', 'gc-numbers');
      const score = (n) => (Number.isFinite(n) ? Number(n.toFixed(1)) + '%' : '—');
      for (const [label, value] of [
        ['Mutation score', score(result.before) + ' → ' + score(result.after)],
        ['Suite passes', result.passes + ' / 3'],
        ['New kills', result.newKills ?? '—'],
      ]) {
        const metric = make('div');
        metric.append(make('span', label), make('strong', String(value)));
        metrics.append(metric);
      }
      card.append(heading, metrics);
      if (result.reason) card.append(make('p', String(result.reason), 'gc-reason'));
      if (typeof result.generatedTest === 'string') card.append(make('pre', result.generatedTest.trim()));
      const actions = make('footer');
      const inspect = make('button', 'Inspect file →');
      const raw = make('button', 'Show raw output');
      raw.setAttribute('aria-expanded', 'false');
      raw.type = inspect.type = 'button';
      raw.onclick = () => {
        const hidden = node.classList.toggle('gc-raw-hidden');
        raw.textContent = hidden ? 'Show raw output' : 'Hide raw output';
        raw.setAttribute('aria-expanded', String(!hidden));
      };
      inspect.onclick = () => globalThis.openGremlinInspector(answer);
      actions.append(raw, inspect);
      card.append(actions);
      node.after(card);
      node.classList.add('gc-raw-hidden');
    }
  }
  globalThis.openGremlinInspector = (selected) => {
    const answer = selected?.meta ? selected : latestReceipt();
    if (answer) {
      const extra = studioRow(answer);
      const index = runs.findIndex((item) => item.id === extra.id);
      if (index !== -1) runs.splice(index, 1);
      runs.unshift(extra);
    }
    const dialog = make('dialog');
    dialog.setAttribute('aria-label', 'Gremlin Crew file inspector');
    dialog.className = 'gc-inspector-shell';
    const shadow = make('div', '', 'gc-shadow-host');
    const host = shadow.attachShadow({ mode: 'open' });
    const style = make('style', css);
    style.nonce = nonce;
    const content = make('div');
    content.id = 'root';
    host.append(style, content);
    const bar = make('div', '', 'gc-local-tools');
    const note = make(
      'span',
      answer
        ? 'Studio result · Switch runs above to explore the published files.'
        : runs.length > 1
          ? 'Local report open · Files stay in this tab.'
          : 'Published excerpt · Open a local report for mutation diffs and generated tests.',
    );
    note.setAttribute('role', 'status');
    const upload = make('input');
    upload.type = 'file';
    upload.accept = '.json,application/json';
    upload.hidden = true;
    const button = make('button', 'Open report.json');
    button.type = 'button';
    button.onclick = () => upload.click();
    bar.append(note, button, upload);
    const render = () => {
      content.replaceChildren();
      globalThis.mountGremlinInspector(content, runs, () => dialog.close());
    };
    upload.onchange = async () => {
      const picked = upload.files[0];
      if (!picked) return;
      try {
        if (picked.size > 32 * 1024 * 1024) throw Error('Choose a report under 32 MB.');
        const run = readReport(JSON.parse(await picked.text()));
        const previous = runs.findIndex((item) => item !== sample && item.id === run.id);
        if (previous !== -1) runs.splice(previous, 1);
        runs.unshift(run);
        render();
        note.textContent = 'Opened locally · ' + run.id + ' · ' + run.rows.length + ' completed files';
      } catch {
        note.textContent =
          'Could not open this file. Choose a Gremlin Crew report.json under 32 MB with completed rows.';
      } finally {
        upload.value = '';
      }
    };
    dialog.append(shadow, bar);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    doc.body.append(dialog);
    dialog.showModal();
    render();
  };
  const extract = (html) => {
    const match = /<meta name="gc-progress" content="([^"]*)">/.exec(html);
    return match ? JSON.parse(decodeURIComponent(match[1])) : null;
  };
  let progress = JSON.parse(
    decodeURIComponent(doc.querySelector('meta[name=gc-progress]')?.content || 'null'),
  );
  let stale = false;
  const statusText = () => {
    if (stale) return ['Status unavailable', 'Waiting for the next update'];
    if (!progress) return ['No benchmark running', 'Start with npm run night in the project folder'];
    const { state, done, queued, file, role, clean, rejected, held, errors, at } = progress;
    const active = state === 'Running';
    const time = at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    return [
      state + ' · ' + done + '/' + queued + ' files',
      active && file
        ? (role || 'Starting') + ' · ' + file
        : [clean + ' clean', rejected + ' rejected', held + ' held', errors + ' errors'].join(' · '),
      time,
    ];
  };
  function displayShift() {
    const slot = doc.querySelector('.workspace-main .composer:has(.gc-omega-input)');
    if (!slot) return;
    const [state, detail, time] = statusText();
    let panel = slot.querySelector('.gc-shift');
    if (!panel) {
      panel = make('section', '', 'gc-shift');
      panel.setAttribute('aria-label', 'Night shift monitor');
      const text = make('div');
      const label = make('strong', 'Night shift');
      text.append(label, make('span'), make('small'));
      const toggle = make('button', 'Single-file demo');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.onclick = () => {
        const expanded = slot.classList.toggle('gc-demo-open');
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.textContent = expanded ? 'Close demo' : 'Single-file demo';
      };
      panel.append(text, toggle);
      slot.prepend(panel);
    }
    const top = panel.querySelector('span'),
      bottom = panel.querySelector('small');
    if (top.textContent !== state) top.textContent = state;
    const caption = detail + (time ? ' · Last event ' + time : '');
    if (bottom.textContent !== caption) bottom.textContent = caption;
    const active = progress?.state === 'Running' && !stale;
    if (panel.classList.contains('gc-watching') !== active) panel.classList.toggle('gc-watching', active);
  }
  async function refreshShift() {
    if (doc.hidden) return;
    try {
      const res = await fetch('/', {
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw Error();
      progress = extract(await res.text());
      stale = false;
    } catch {
      stale = true;
    }
    displayShift();
  }
  setInterval(refreshShift, 30000);
  doc.addEventListener('visibilitychange', refreshShift);
  function preview() {
    displayShift();
    const empty = doc.querySelector('.workspace-main .story-empty');
    if (!empty || empty.querySelector('.gc-sample')) return;
    const card = make('section', '', 'gc-sample');
    const heading = make('header');
    heading.append(make('h2', 'src/approx_equal.js'), make('span', 'Demo target · line 13', 'gc-hint'));
    const code = make(
      'pre',
      (original.get('src/approx_equal.js') || '')
        .split('\n')
        .slice(11, 14)
        .map((s, i) => i + 12 + '  ' + s)
        .join('\n') || 'Pinned benchmark · source unavailable',
    );
    const footer = make('footer');
    const inspect = make('button', 'Browse ' + sample.rows.length + ' files →');
    inspect.type = 'button';
    inspect.onclick = () => globalThis.openGremlinInspector();
    footer.append(make('span', 'Single-file demo · separate from the night shift.'), inspect);
    card.append(heading, code, footer);
    empty.append(card);
  }
  const observer = new MutationObserver(() => {
    preview();
    showReceipts();
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true });
  preview();
}
