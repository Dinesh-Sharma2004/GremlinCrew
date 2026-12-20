import { providerBlocked } from './provider.mjs';
const budget = 'Tirion exceeded its response budget';

export async function requestTuple(ask, prompt, compact, log = () => {}) {
  try {
    return await ask(prompt);
  } catch (err) {
    if (err.message !== budget) throw err;
    log('budget_retry', { attempt: 2 });
    return ask(compact);
  }
}

export function invalidProposal(error) {
  const msg = error?.message || '';
  return msg === budget || /^(Expected at most|Tirion returned invalid|Tirion response exceeds)/.test(msg);
}

const networkCode = /\b(?:ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)\b/i;
const temporaryFailure =
  /\b(?:fetch failed|HTTP\s+(?:429|5\d\d)|Tirion failed|Tirion returned empty output|provider (?:is )?offline)\b/i;
const permanentFailure =
  /\b(?:invalid|budget|installation|ENOENT|EACCES|MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND|command not found)\b/i;

export function isTransient(error) {
  const seen = new Set();
  let transient = false;
  for (let cause = error; cause != null && !seen.has(cause); cause = cause.cause) {
    seen.add(cause);
    const message = String(cause.message ?? cause);
    const text = `${cause.code ?? ''} ${message}`;
    if (providerBlocked(cause) || invalidProposal(cause) || permanentFailure.test(text)) return false;
    const status = cause.status ?? cause.statusCode;
    if (networkCode.test(text) || temporaryFailure.test(message) || /^(?:429|5\d\d)$/.test(String(status)))
      transient = true;
  }
  return transient;
}
