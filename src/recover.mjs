import { setTimeout as pause } from 'node:timers/promises';

export async function attemptFile(
  run,
  { key, isTransient, sleep = pause, tries = 3, pauseMinutes = 5, deadline = Infinity, log, now = Date.now },
) {
  if (!Number.isSafeInteger(tries) || tries < 1) throw Error('Invalid attempt count');
  let lastError;
  for (let attempt = 1; attempt <= tries; attempt++) {
    if (attempt > 1 && now() >= deadline) break;
    try {
      return await run();
    } catch (error) {
      lastError = error;
      const reason = String(error?.message ?? error).slice(0, 300);
      log('file_error', { key, error: reason, tries: attempt });
      if (attempt === tries || !isTransient(error)) break;
      const minutes = pauseMinutes * attempt;
      const delay = minutes * 60_000;
      if (now() + delay >= deadline) break;
      log('shift_paused', { minutes, reason });
      await sleep(delay);
    }
  }
  throw lastError;
}
