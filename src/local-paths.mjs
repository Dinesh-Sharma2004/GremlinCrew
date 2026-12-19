import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

function trustedFolder(root) {
  const folder = resolve(root);
  if (!lstatSync(folder).isDirectory()) throw Error('Invalid trusted directory');
  return realpathSync.native(folder);
}

function localPath(path) {
  if (typeof path !== 'string' || !path.trim() || path.includes('\0')) throw Error('Invalid local path');
  if (/^[\\/]{2}/.test(path) || /^[A-Za-z]:(?![\\/])/.test(path))
    throw Error('Expected a local filesystem path');
  if (sep === '/' && path.includes('\\')) throw Error('Invalid local path separator');
  return path.split(/[\\/]/).filter((part) => part && part !== '.');
}

function listedEntry(folder, name, directory) {
  const entry = readdirSync(folder, { withFileTypes: true }).find((item) => item.name === name);
  if (!entry || (directory ? !entry.isDirectory() : !entry.isFile())) return undefined;

  const matched = join(folder, entry.name);
  const stats = lstatSync(matched);
  if (directory && !stats.isDirectory()) return undefined;
  if (!directory && (!stats.isFile() || stats.nlink !== 1)) return undefined;
  if (realpathSync.native(matched) !== matched) return undefined;
  return matched;
}

function matchConfig(folder, requested, name) {
  const parent = dirname(requested);
  const base = parent === folder ? folder : matchTarget(folder, parent);
  return base ? listedEntry(base, name, false) : undefined;
}

export function configFile(path, root = process.cwd()) {
  const parts = localPath(path);
  const name = basename(path);
  if (parts.includes('..') || !/^[A-Za-z0-9._-]+\.json$/.test(name) || /[\\/]$/.test(path))
    throw Error('Invalid config file name');

  const base = trustedFolder(root);
  const requested = resolve(base, path);
  const local = matchConfig(base, requested, name);
  if (local) return local;

  const extra = process.env.GREMLIN_CONFIG_ROOT;
  if (extra) {
    const folder = trustedFolder(extra);
    const matched = matchConfig(folder, resolve(folder, path), name);
    if (matched) return matched;
  }
  throw Error('Config must be an existing regular JSON file in a trusted directory');
}

function targetParts(path) {
  const parts = localPath(path);
  const start = !isAbsolute(path) && parts[0] === '..' ? 1 : 0;
  if (parts.slice(start).includes('..') || parts.some((part) => /^\.git$/i.test(part)))
    throw Error('Invalid target path');
  return parts;
}

function matchTarget(folder, requested) {
  const remainder = relative(folder, requested);
  if (!remainder || isAbsolute(remainder)) return undefined;
  const parts = remainder.split(sep);
  if (parts[0] === '..') return undefined;

  let current = folder;
  for (const part of parts) {
    if (/^\.git$/i.test(part)) return undefined;
    current = listedEntry(current, part, true);
    if (!current) return undefined;
  }
  return current;
}

export function targetFolder(path = '../GremlinTarget', root = process.cwd()) {
  const parts = targetParts(path);
  const base = trustedFolder(root);
  const requested = resolve(base, path);
  const parent = dirname(base);
  if (requested === base || requested === parent) throw Error('Expected a target subdirectory');

  const local = matchTarget(base, requested) ?? matchTarget(parent, requested);
  if (local) return local;

  const extra = process.env.GREMLIN_TARGET_ROOT;
  if (extra) {
    const folder = trustedFolder(extra);
    const candidate = parts[0] === '..' ? requested : resolve(folder, path);
    const matched = matchTarget(folder, candidate);
    if (matched) return matched;
  }
  throw Error('Target must be an existing subdirectory of a trusted directory');
}
