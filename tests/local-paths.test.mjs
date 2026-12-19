import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { configFile, targetFolder } from '../src/local-paths.mjs';

function fixture(t) {
  const temp = realpathSync.native(mkdtempSync(join(tmpdir(), 'gremlin-paths-')));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  for (const key of ['GREMLIN_CONFIG_ROOT', 'GREMLIN_TARGET_ROOT', 'GREMLIN_TARGET']) {
    const previous = process.env[key];
    delete process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  const parent = join(temp, 'workspace');
  const root = join(parent, 'tool');
  const extra = join(temp, 'operator');
  const outside = join(temp, 'workspace-other');
  for (const folder of [root, extra, outside]) mkdirSync(folder, { recursive: true });
  return { root, parent, extra, outside };
}

function json(folder, name = 'shift.json') {
  const file = join(folder, name);
  writeFileSync(file, '{}');
  return file;
}

function directory(folder, ...names) {
  const path = join(folder, ...names);
  mkdirSync(path, { recursive: true });
  return path;
}

function makeLink(t, source, destination, type) {
  try {
    symlinkSync(source, destination, type);
    return true;
  } catch (error) {
    if (error.code !== 'EPERM' && error.code !== 'ENOTSUP') throw error;
    t.skip('Filesystem does not permit symbolic links');
    return false;
  }
}

test('config accepts existing JSON names and canonical absolute paths', (t) => {
  const { root } = fixture(t);
  const file = json(root, 'night_2.v1-test.json');
  assert.equal(configFile('night_2.v1-test.json', root), file);
  assert.equal(configFile('./night_2.v1-test.json', root), file);
  assert.equal(configFile(file, root), file);
  const hidden = json(root, '.settings.json');
  assert.equal(configFile('.settings.json', root), hidden);
});

test('config rejects malformed names, non-files and missing entries', (t) => {
  const { root } = fixture(t);
  for (const name of ['bad name.json', 'bad@.json', 'wrong.txt', 'upper.JSON', 'é.json']) {
    json(root, name);
    assert.throws(() => configFile(name, root));
  }
  directory(root, 'folder.json');
  json(root);
  for (const path of [
    'folder.json',
    'missing.json',
    'shift.json/',
    'shift.json\0',
    '',
    null,
    undefined,
    42,
    {},
  ]) {
    assert.throws(() => configFile(path, root));
  }
});

test('config confines matches to trusted folders', (t) => {
  const { root, parent, outside } = fixture(t);
  const sibling = json(parent);
  const nested = json(directory(root, 'nested'));
  assert.equal(configFile(nested, root), nested);
  assert.equal(configFile('nested/shift.json', root), nested);
  const prefix = json(directory(parent, 'tool-other'));
  const external = json(outside);
  json(root);
  for (const path of [
    sibling,
    prefix,
    external,
    '../shift.json',
    'nested/../shift.json',
    '..\\shift.json',
    `${root}/../tool/shift.json`,
  ]) {
    assert.throws(() => configFile(path, root));
  }
});

test('config permits an operator directory without overriding local matches', (t) => {
  const { root, extra, outside } = fixture(t);
  const external = json(extra);
  assert.throws(() => configFile(external, root));
  process.env.GREMLIN_CONFIG_ROOT = extra;
  assert.equal(configFile(external, root), external);
  assert.equal(configFile('shift.json', root), external);
  const local = json(root);
  assert.equal(configFile('shift.json', root), local);
  assert.equal(configFile(external, root), external);
  assert.throws(() => configFile(json(outside), root));
  assert.throws(() => configFile('../../operator/shift.json', root));
});

test('config rejects symbolic links even when the destination is trusted', (t) => {
  const { root } = fixture(t);
  const source = json(root);
  if (process.platform === 'win32') {
    const child = directory(root, 'configs');
    json(child);
    symlinkSync(child, join(root, 'linked'), 'junction');
    assert.throws(() => configFile('linked/shift.json', root));
    return;
  }
  const alias = join(root, 'alias.json');
  if (!makeLink(t, source, alias, 'file')) return;
  assert.throws(() => configFile(alias, root));
  assert.throws(() => configFile('alias.json', root));
});

test('config rejects hard links to external files', (t) => {
  const { root, outside } = fixture(t);
  linkSync(json(outside), join(root, 'alias.json'));
  assert.throws(() => configFile('alias.json', root));
});

test('target resolves the default sibling and nested local checkouts', (t) => {
  const { root, parent } = fixture(t);
  const sibling = directory(parent, 'GremlinTarget');
  const nested = directory(root, 'projects', 'checkout with spaces', 'app');
  const peer = directory(parent, 'team', 'nested', 'repo');
  assert.equal(targetFolder(undefined, root), sibling);
  assert.equal(targetFolder('../GremlinTarget', root), sibling);
  assert.equal(targetFolder('./projects/checkout with spaces/app/', root), nested);
  assert.equal(targetFolder(nested, root), nested);
  assert.equal(targetFolder('../team/nested/repo', root), peer);
  assert.equal(targetFolder(peer, root), peer);
});

test('target rejects traversal, prefix collisions and non-directories', (t) => {
  const { root, parent, outside } = fixture(t);
  const external = directory(outside, 'repo');
  directory(root, 'repo');
  directory(parent, 'peer');
  const file = json(root);
  for (const path of [
    '.',
    '..',
    root,
    parent,
    external,
    '../../workspace-other/repo',
    '../peer/../peer',
    'repo/../repo',
    `${root}/../peer`,
    '..\\..\\workspace-other\\repo',
    'missing',
    file,
    'shift.json/child',
    'repo\0',
    '//server/share',
    '\\\\server\\share',
    'C:relative',
    '',
    ' ',
    null,
    false,
    [],
  ]) {
    assert.throws(() => targetFolder(path, root));
  }
});

test('target excludes Git metadata at every depth but permits similar names', (t) => {
  const { root, parent } = fixture(t);
  const metadata = directory(root, 'repo', '.git', 'objects');
  const mixed = directory(parent, 'peer', '.GiT', 'refs');
  const allowed = directory(root, 'repo', '.github', 'workflows');
  for (const path of ['repo/.git', 'repo/.git/objects', metadata, mixed, '../peer/.GiT/refs']) {
    assert.throws(() => targetFolder(path, root));
  }
  assert.equal(targetFolder('repo/.github/workflows', root), allowed);
});

test('target supports dedicated operator roots, not GREMLIN_TARGET as an allowlist', (t) => {
  const { root, extra, outside } = fixture(t);
  const checkout = directory(extra, 'team', 'repo');
  const untrusted = directory(outside, 'other');
  process.env.GREMLIN_TARGET = untrusted;
  assert.throws(() => targetFolder(untrusted, root));
  assert.throws(() => targetFolder(checkout, root));
  process.env.GREMLIN_TARGET_ROOT = extra;
  assert.equal(targetFolder(checkout, root), checkout);
  assert.equal(targetFolder('team/repo', root), checkout);
  assert.throws(() => targetFolder(extra, root));
  assert.throws(() => targetFolder(untrusted, root));
  assert.throws(() => targetFolder('../../operator/team/repo', root));
  const local = directory(root, 'team', 'repo');
  assert.equal(targetFolder('team/repo', root), local);
});

test('target rejects linked directories and linked intermediate components', (t) => {
  const { root, parent, outside } = fixture(t);
  const trusted = directory(root, 'real');
  directory(trusted, 'nested');
  directory(outside, 'nested');
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  if (!makeLink(t, outside, join(root, 'escape'), type)) return;
  if (!makeLink(t, trusted, join(parent, 'alias'), type)) return;
  for (const path of ['escape', 'escape/nested', '../alias', '../alias/nested']) {
    assert.throws(() => targetFolder(path, root));
  }
  assert.equal(targetFolder('real/nested', root), join(trusted, 'nested'));
});

test('operator roots cannot themselves be directory links', (t) => {
  const { root, extra, outside } = fixture(t);
  const alias = join(outside, 'linked-root');
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  if (!makeLink(t, extra, alias, type)) return;
  json(extra);
  directory(extra, 'checkout');
  process.env.GREMLIN_CONFIG_ROOT = alias;
  process.env.GREMLIN_TARGET_ROOT = alias;
  assert.throws(() => configFile('shift.json', root));
  assert.throws(() => targetFolder('checkout', root));
});
