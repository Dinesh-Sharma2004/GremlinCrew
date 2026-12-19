function sortedRecords(jobs) {
  return Array.from(jobs.values()).sort((a, b) => (a.job < b.job ? -1 : a.job > b.job ? 1 : 0));
}

// Legacy: last arrival wins, even when a delayed event is older.
export function legacy(events) {
  const jobs = new Map();

  for (const { job, attempt, seq, state } of events) {
    jobs.set(job, { job, attempt, seq, state });
  }

  return sortedRecords(jobs);
}

// Corrected: greatest (attempt, seq) wins; conflicts persist at that key.
export function reconcile(events) {
  const jobs = new Map();

  for (const { job, attempt, seq, state } of events) {
    const current = jobs.get(job);

    if (!current || attempt > current.attempt || (attempt === current.attempt && seq > current.seq)) {
      jobs.set(job, { job, attempt, seq, state });
    } else if (attempt === current.attempt && seq === current.seq && state !== current.state) {
      current.state = 'conflict';
    }
  }

  return sortedRecords(jobs);
}
