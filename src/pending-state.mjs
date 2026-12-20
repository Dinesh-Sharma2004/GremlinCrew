import { join } from 'node:path';
import { load } from './journal.mjs';

export const reviewVersion = 3;

export function needsReview(dir, settings) {
  return Boolean(
    settings?.deep &&
    !settings.repo &&
    !settings.characterize &&
    load(join(dir, 'follow-up', 'finished.json'))?.version !== reviewVersion,
  );
}

const MAX_ATTEMPTS = 2;
const MAX_WAITS = 5;
const MAX_DELAY = 15 * 60 * 1000;

export function nextState(previous, outcome, now) {
  if (!outcome || !['verified', 'blocked', 'retry', 'provider', 'gate'].includes(outcome.kind)) {
    throw new TypeError('Invalid outcome kind');
  }

  const attempts = previous?.attempts ?? 0;
  const waits = previous?.waits ?? 0;
  const reason = outcome.reason;

  if (outcome.kind === 'verified' || outcome.kind === 'blocked') {
    return { status: outcome.kind, reason, attempts, waits, nextAt: null };
  }

  if (outcome.kind === 'retry') {
    const total = attempts + 1;
    return {
      status: total >= MAX_ATTEMPTS ? 'blocked' : 'retry',
      reason,
      attempts: total,
      waits,
      nextAt: null,
    };
  }

  if (waits >= MAX_WAITS) {
    return { status: 'blocked', reason, attempts, waits, nextAt: null };
  }

  const delay = Math.min(60_000 * 2 ** waits, MAX_DELAY);
  return {
    status: 'waiting',
    reason,
    attempts,
    waits: waits + 1,
    nextAt: now + delay,
  };
}

export function due(state, now) {
  return !state || state.status === 'retry' || (state.status === 'waiting' && state.nextAt <= now);
}
