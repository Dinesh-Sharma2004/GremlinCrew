const budget = 'Tirion exceeded its response budget';
const blocked = 'Tirion provider blocked. Check provider settings.';
const unavailable = 'Tirion executable unavailable. Check TIRION_BIN.';
export const temporaryProviderFailure = 'Tirion provider is offline.';
const empty = 'Tirion returned empty output. Check provider settings.';

export function tirionFailure(diagnostic, code) {
  const text = String(diagnostic ?? '');
  const exit = String(code ?? '');

  if (
    /\b(?:insufficient_quota|quota exhausted|usage limit (?:has been )?reached|quota exceeded|insufficient quota|exceeded your current quota)\b/i.test(
      text,
    )
  )
    return Error('Tirion provider quota exhausted.');

  if (
    /\b(?:401|403)\b|auth(?:entication|orization)? required|unauthorized|not signed in|invalid api key|invalid authentication/i.test(
      text,
    )
  )
    return Error('Tirion provider authentication required.');

  if (/\b(?:ENOENT|EACCES)\b|command not found|executable (?:not found|unavailable)/i.test(`${text} ${exit}`))
    return Error(unavailable);

  if (/max_tokens|output-cap violation/i.test(text)) return Error(budget);
  if (/model not found|unsupported model|not configured|invalid profile/i.test(text)) return Error(blocked);

  if (
    /\b(?:429|5\d\d)\b|(?:rate limit(?:ed)?|timed? out|timeout|connection reset|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)\b/i.test(
      text,
    )
  )
    return Error(temporaryProviderFailure);

  if (exit === '75' || code === null) return Error(temporaryProviderFailure);
  if (exit === '0' || /empty (?:stdout|output)/i.test(text)) return Error(empty);
  return Error(blocked);
}

export function providerBlocked(error) {
  const message = String(error?.message ?? error ?? '');
  return (
    message === blocked ||
    message === unavailable ||
    message === 'Could not start Tirion. Check TIRION_BIN.' ||
    message === 'Tirion input closed early.' ||
    message === empty ||
    message === 'Tirion provider quota exhausted.' ||
    message === 'Tirion provider authentication required.'
  );
}
