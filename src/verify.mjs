function nonempty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function timing(events) {
  let first;
  let previous;
  let longestGapMin = 0;
  let invalid = 0;

  for (const event of events) {
    const at =
      typeof event?.at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(event.at)
        ? Date.parse(event.at)
        : Number.NaN;

    if (!Number.isFinite(at) || (previous !== undefined && at < previous)) {
      invalid += 1;
      continue;
    }

    first ??= at;
    if (previous !== undefined) {
      longestGapMin = Math.max(longestGapMin, (at - previous) / 60000);
    }
    previous = at;
  }

  return {
    hours: first === undefined ? 0 : (previous - first) / 3600000,
    longestGapMin,
    invalid,
  };
}

function validCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function recordStep(state, event, index, problems) {
  const { file, step, kind } = event;
  const key = JSON.stringify([file, step]);
  if (kind === 'done' && state.done.has(key)) state.repeats++;
  if (!nonempty(file) || !nonempty(step) || state.completed.has(file)) {
    problems.push('Invalid file step');
    return;
  }
  if (kind === 'done') {
    state.done.set(key, index);
    state.progressed.add(file);
    return;
  }
  state.reused++;
  const resume = Math.max(state.shiftResume, state.resumedFiles.get(file) ?? -1);
  if (!state.done.has(key)) problems.push('Reused step has no saved completion');
  else if (state.done.get(key) < resume) state.recoveredFiles.add(file);
}

function trackSteps(events, problems) {
  const state = {
    done: new Map(),
    progressed: new Set(),
    completed: new Set(),
    resumedFiles: new Map(),
    recoveredFiles: new Set(),
    shiftResume: -1,
    repeats: 0,
    reused: 0,
    resumes: 0,
  };
  for (const [index, event] of events.entries()) {
    const file = event?.file;
    switch (event?.kind) {
      case 'shift_resumed':
        state.shiftResume = index;
        state.resumes++;
        break;
      case 'resume':
        state.resumes++;
        if (nonempty(file)) state.resumedFiles.set(file, index);
        else problems.push('Missing resumed file');
        break;
      case 'complete':
        if (!state.progressed.has(file) || state.completed.has(file))
          problems.push('Invalid file completion');
        state.completed.add(file);
        break;
      case 'done':
      case 'reuse':
        recordStep(state, event, index, problems);
        break;
    }
  }
  state.recovered = [...state.recoveredFiles].some((file) => state.completed.has(file));
  return state;
}

function checkOutcomes(list, completed, problems) {
  const starts = list.filter((e) => e?.kind === 'shift_started');
  const ends = list.filter((e) => e?.kind === 'shift_finished');
  const start = starts[0],
    end = ends[0];
  if (starts.length !== 1 || start !== list.find((e) => e?.kind !== 'sonar_read'))
    problems.push('Expected one initial shift_started');
  if (ends.length !== 1 || end !== list.at(-1)) problems.push('Expected one final shift_finished');
  const rows = list.filter((e) => e?.kind === 'file_done');
  checkFiles(rows, completed, problems);
  checkTotals(start, end, rows, problems);
}

function checkFiles(rows, completed, problems) {
  if (!rows.length || rows.length !== completed.size)
    problems.push('Missing or inconsistent completed files');
  const keys = new Set();
  for (const row of rows) {
    if (!['held', 'clean', 'rejected', 'ready'].includes(row.status)) problems.push('Invalid file outcome');
    if (row.file && !completed.has(row.file)) problems.push('Unmatched file outcome');
    const key = row.file ?? row.key;
    if (key && keys.has(key)) problems.push('Duplicate file outcome');
    if (key) keys.add(key);
  }
}

function checkTotals(start, end, rows, problems) {
  if (end?.errors !== 0 || end?.files !== rows.length) problems.push('Failed or inconsistent shift totals');
  if (
    !validCount(start?.queued) ||
    !validCount(end?.remaining) ||
    start.queued !== end.remaining + rows.length
  )
    problems.push('Inconsistent queue count');
}

function checkDuration(list, minHours, maxGapMin, problems) {
  const activity = list.filter((e) =>
    ['shift_started', 'done', 'complete', 'shift_finished'].includes(e?.kind),
  );
  const progress = timing(activity);
  if (progress.hours < minHours) problems.push('Duration below ' + minHours + ' hours');
  if (progress.longestGapMin > maxGapMin) problems.push('Silence over ' + maxGapMin + ' minutes');
  return progress;
}

export function verify(events, { minHours = 6, maxGapMin = 15, recovery = false } = {}) {
  const list = Array.isArray(events) ? events : [];
  const problems = [];
  const { invalid } = timing(list);
  if (!list.length) problems.push('Empty event log');
  if (invalid) problems.push(invalid + ' invalid or out-of-order timestamps');
  const { recovered, completed, repeats, reused, resumes } = trackSteps(list, problems);
  checkOutcomes(list, completed, problems);
  if (repeats) problems.push(repeats + ' repeated done steps');
  if (recovery && !recovered) problems.push('Missing saved step, resume, matching reuse and completion');
  if (!recovery && resumes) problems.push('Interrupted shift cannot prove unattended work');
  const { hours, longestGapMin } = checkDuration(
    list,
    recovery ? 0 : minHours,
    recovery ? Infinity : maxGapMin,
    problems,
  );
  return { ok: problems.length === 0, hours, longestGapMin, repeats, reused, resumes, problems };
}
