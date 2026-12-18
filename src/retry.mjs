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
