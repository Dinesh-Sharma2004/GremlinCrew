function localDate(now) {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function unfinished(state, alive) {
  if (alive) return { action: 'skip' };
  if (state.restarts >= 5) return { action: 'stop' };

  return {
    action: 'resume',
    id: state.id,
    state: { ...state, restarts: state.restarts + 1 },
  };
}

export function decide({ state, finished, alive, now, config }) {
  if (state && !finished) return unfinished(state, alive);

  const due = now.getHours() === config.start.hour && now.getMinutes() < 10;
  const date = localDate(now);
  if (!due || state?.date === date) return { action: 'skip' };

  const minute = now.toISOString().slice(0, 16).toLowerCase().replace(':', '-');
  const id = `night-${minute}`;

  return {
    action: 'start',
    id,
    state: { id, date, restarts: 0 },
  };
}
