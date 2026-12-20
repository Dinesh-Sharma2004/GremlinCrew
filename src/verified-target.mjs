import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkout, git } from './process.mjs';
import { inspectPermit, repo } from './permit.mjs';
import { load } from './journal.mjs';

// Only a previously verified, unchanged candidate can extend a trusted checkout.
// A human commit, new base during review or missing proof breaks the chain.
function receipt(runs, id) {
  const read = (name) => load(join(runs, id, name + '.json'));
  const confirmed = read('confirmed');
  if (confirmed?.gate !== 'OK' || !/^[a-f0-9]{40}$/.test(confirmed.head)) return;
  const permit = inspectPermit(runs, id);
  const published = read('published');
  const merged = read('merged');
  if (
    permit.mode !== 'merge' ||
    published?.base !== permit.revision ||
    published.branch !== permit.branch ||
    published.number !== confirmed.number
  )
    return;
  const tree = read('candidate')?.tree;
  if (
    !tree ||
    tree !== published.tree ||
    tree !== confirmed.tree ||
    merged?.head !== confirmed.head ||
    merged.tree !== tree
  )
    return;
  return { revision: permit.revision, head: confirmed.head, tree };
}

export function previouslyVerified(runs, revision, head) {
  const chain = new Map();
  for (const item of readdirSync(runs, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^overnight-[a-f0-9]{16}$/.test(item.name)) continue;
    const entry = receipt(runs, item.name);
    if (entry) chain.set(entry.head, entry);
  }
  const tip = chain.get(head);
  let cursor = tip;
  while (cursor) {
    if (cursor.revision === revision) return tip;
    chain.delete(cursor.head);
    cursor = chain.get(cursor.revision);
  }
  throw Error('The fork changed outside the verified history. Review the new checkout first.');
}

export function verifiedTarget(runs, target, head, source = 'https://github.com/' + repo + '.git') {
  const revision = git(target, 'rev-parse', 'HEAD');
  if (head === revision) return target;
  const tip = previouslyVerified(runs, revision, head);
  const destination = join(runs, 'verified-' + tip.head);
  checkout(source, destination, tip.head, 'verified');
  if (
    git(destination, 'rev-parse', 'HEAD') !== tip.head ||
    git(destination, 'rev-parse', 'HEAD^{tree}') !== tip.tree ||
    git(destination, 'status', '--porcelain')
  )
    throw Error('Verified checkout differs from recorded evidence');
  return destination;
}
