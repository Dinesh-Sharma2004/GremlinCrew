// Only enforce explicit annotations on the exported function.
function readDeclaration(source, keyword) {
  let index = keyword.index + keyword[0].length;
  while (/\s/.test(source[index] ?? '')) index++;

  const nameStart = index;
  if (/[a-zA-Z_$]/.test(source[index] ?? '')) {
    index++;
    while (/[\w$]/.test(source[index] ?? '')) index++;
  }
  const name = source.slice(nameStart, index);

  while (/\s/.test(source[index] ?? '')) index++;
  return source[index] === '(' ? { name, index } : null;
}

function signature(source) {
  const exported = /\bexport\s+default\s+([a-zA-Z_$][\w$]*)\s*;?/.exec(source)?.[1];
  const functions = /\bfunction\b/g;

  for (const keyword of source.matchAll(functions)) {
    const declaration = readDeclaration(source, keyword);
    if (!declaration) continue;
    const { name, index } = declaration;
    const prefix = source.slice(0, keyword.index).trimEnd();
    const direct = prefix.endsWith('export default');
    if (!direct && (!exported || name !== exported)) continue;

    const close = source.indexOf(')', index + 1);
    if (close < 0) return null;
    const doc = direct ? prefix.slice(0, -'export default'.length).trimEnd() : prefix;
    const start = doc.lastIndexOf('/**');
    if (start < 0 || doc.indexOf('*/', start) !== doc.length - 2) return null;

    return {
      params: source
        .slice(index + 1, close)
        .split(',')
        .map((part) => {
          const equals = part.indexOf('=');
          return {
            name: (equals < 0 ? part : part.slice(0, equals)).trim(),
            defaulted: equals >= 0,
          };
        }),
      comment: doc.slice(start),
    };
  }
  return null;
}

function annotatedParams(source) {
  const spec = typeof source === 'string' && signature(source);
  if (!spec) return null;
  const tags = spec.comment.matchAll(/@param\s+\{([^{}]+)\}\s+(\[?)([\w$]+)/g);
  for (const [, type, optional, name] of tags) {
    const param = spec.params.find((entry) => entry.name === name);
    if (!param) continue;
    param.type = type.trim();
    param.optional = Boolean(optional) || param.defaulted;
    param.callback = param.type.toLowerCase() === 'function';
  }
  return spec.params;
}

function matches(value, type) {
  type = type.trim();
  if (type.includes('|')) return true;
  if (type.endsWith('[]')) {
    return Array.isArray(value) && value.every((item) => matches(item, type.slice(0, -2)));
  }
  const array = /^Array<(.+)>$/.exec(type);
  if (array) {
    return Array.isArray(value) && value.every((item) => matches(item, array[1]));
  }
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'string' || type === 'boolean') return typeof value === type;
  return true;
}

export function requiresCallback(source) {
  return annotatedParams(source)?.some((param) => param.callback && !param.optional) ?? false;
}

export function proposalParams(source, fallback) {
  const params = annotatedParams(source);
  if (!params) return fallback;
  while (params.at(-1)?.callback && params.at(-1).optional) params.pop();
  return params.map((param) => param.name).filter(Boolean);
}

export function acceptsArguments(source, args) {
  if (typeof source !== 'string' || !Array.isArray(args)) return false;
  const params = annotatedParams(source);
  if (!params) return true;
  if (args.length > params.length) return false;
  return params.every(({ type, optional, callback }, index) => {
    if (!type || (optional && index >= args.length)) return true;
    return !callback && matches(args[index], type);
  });
}

export function onlyMessageChanges(before, gains) {
  if (!Array.isArray(before) || !Array.isArray(gains) || gains.length === 0) return false;
  const strings = new Set(
    before
      .filter((mutation) => mutation?.mutator === 'StringLiteral' && typeof mutation.key === 'string')
      .map((mutation) => mutation.key),
  );
  return gains.every((gain) => strings.has(gain));
}
