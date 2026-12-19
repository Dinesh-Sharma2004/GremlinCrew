function timing(events) {
  let first;
  let previous;
  let longestGapMin = 0;
  let invalid = 0;

  for (const event of events) {
    const at = typeof event?.at === 'string' ? Date.parse(event.at) : Number.NaN;
    if (!Number.isFinite(at)) {
      invalid += 1;
      continue;
    }

    if (previous !== undefined && at < previous) invalid += 1;
    first ??= at;
    if (previous !== undefined) {
      longestGapMin = Math.max(longestGapMin, (at - previous) / 60000);
    }
    previous = at;
  }

  const hours = first === undefined ? 0 : Math.max(0, previous - first) / 3600000;
  return { hours, longestGapMin, invalid };
}

function activity(events) {
  const done = new Set();
  let repeats = 0;
  let reused = 0;
  let resumes = 0;
  let recovered = false;
  const resumedFiles = new Set();
  let shiftResumed = false;
  let finished = false;

  for (const event of events) {
    switch (event?.kind) {
      case 'done': {
        const key = JSON.stringify([event.file, event.step]);
        if (done.has(key)) repeats += 1;
        done.add(key);
        break;
      }
      case 'reuse':
        reused += 1;
        if (shiftResumed || resumedFiles.has(event.file)) recovered = true;
        break;
      case 'shift_resumed':
        shiftResumed = true;
        resumes += 1;
        break;
      case 'resume':
        resumedFiles.add(event.file);
        resumes += 1;
        break;
      case 'shift_finished':
        finished = true;
        break;
    }
  }

  return { repeats, reused, resumes, recovered, finished };
}

export function verify(events, { minHours = 6, maxGapMin = 15, recovery = false } = {}) {
  const list = Array.isArray(events) ? events : [];
  const { hours, longestGapMin, invalid } = timing(list);
  const { repeats, reused, resumes, recovered, finished } = activity(list);
  const problems = [];

  if (!list.length) problems.push('Empty event log');
  if (invalid) problems.push(`${invalid} invalid or out-of-order timestamps`);
  if (!finished) problems.push('Missing shift_finished');
  if (repeats) problems.push(`${repeats} repeated done steps`);

  if (recovery) {
    if (!recovered) problems.push('Missing resume followed by reuse');
  } else {
    if (hours < minHours) problems.push(`Duration below ${minHours} hours`);
    if (longestGapMin > maxGapMin) problems.push(`Silence over ${maxGapMin} minutes`);
  }

  return {
    ok: problems.length === 0,
    hours,
    longestGapMin,
    repeats,
    reused,
    resumes,
    problems,
  };
}
