import ts from 'typescript';
export function validFile(file) {
  if (typeof file !== 'string' || file.includes('\\') || file.includes('\0')) {
    return false;
  }
  const parts = file.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) {
    return false;
  }
  if (parts.length !== 2) return false;
  if (parts[0] === 'src') return /^[a-zA-Z0-9_-]+\.js$/.test(parts[1]);
  if (parts[0] === 'test') {
    return /^[a-zA-Z0-9_-]+(?:\.test\.js|\.ts)$/.test(parts[1]);
  }
  return false;
}

function lineStarts(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function issueRange(source, starts, issue) {
  const range = issue?.textRange;
  if (!range || typeof issue.rule !== 'string') {
    throw new Error('Invalid issue');
  }
  const { startLine, endLine, startOffset, endOffset } = range;
  if (
    ![startLine, endLine, startOffset, endOffset].every(Number.isSafeInteger) ||
    startLine < 1 ||
    endLine < startLine ||
    endLine > starts.length ||
    startOffset < 0 ||
    endOffset < 0
  ) {
    throw new Error('Invalid issue range');
  }

  const start = starts[startLine - 1] + startOffset;
  const end = starts[endLine - 1] + endOffset;
  const startLimit = starts[startLine] ?? source.length;
  const endLimit = starts[endLine] ?? source.length;
  if (
    start >= startLimit ||
    end > endLimit ||
    source[start] === '\n' ||
    (end > starts[endLine - 1] && source[end - 1] === '\n') ||
    end <= start
  ) {
    throw new Error('Invalid issue range');
  }
  return { start, end, startLine, endLine };
}

function isNumberToken(source, range) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, source);
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
    if (scanner.getTokenPos() >= range.start)
      return (
        scanner.getToken() === ts.SyntaxKind.NumericLiteral &&
        scanner.getTokenPos() === range.start &&
        scanner.getTextPos() === range.end
      );
  }
  return false;
}

function numericEdit(source, range) {
  if (!isNumberToken(source, range)) throw Error('Not a standalone numeric literal');
  const token = source.slice(range.start, range.end);
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(token)) {
    throw new Error('Unsupported numeric literal');
  }
  const value = Number(token);
  const replacement = String(value);
  if (
    !Number.isFinite(value) ||
    replacement === token ||
    !Object.is(Number(replacement), value) ||
    /[\w.$]/.test(source[range.start - 1] ?? '') ||
    /[\w.]/.test(source[range.end] ?? '')
  ) {
    throw new Error('Unsafe numeric literal');
  }
  return { start: range.start, end: range.end, replacement };
}

function wholeLine(source, starts, line) {
  const start = starts[line - 1];
  const next = starts[line] ?? source.length;
  const end = next > start && source[next - 1] === '\n' ? next - 1 : next;
  return { start, end, text: source.slice(start, end) };
}

function boundEdit(line, assignment, closing, indent, name) {
  const prefix = indent + '    ' + name + ' = ';
  const value = assignment.text.slice(prefix.length);
  if (!assignment.text.startsWith(prefix) || !/^\w+\.length - 1;$/.test(value)) throw Error('Stale guard');
  return { start: line.start, end: closing.end, replacement: indent + name + ' ??= ' + value };
}

function optionalEdit(source, line, assignment, indent, name) {
  const prefix = indent + '    ' + name + ' = ';
  const value = assignment.text.slice(prefix.length, -1);
  const tag = '@param {number} ' + name + ' ';
  if (
    !assignment.text.startsWith(prefix) ||
    !assignment.text.endsWith(';') ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(Number(value))
  )
    throw Error('Stale guard');
  if (source.split(tag).length !== 2 || source.indexOf(tag) > line.start)
    throw Error('Unsupported parameter documentation');
  return {
    start: line.start,
    end: line.end,
    replacement: indent + 'if (typeof ' + name + ' === "undefined") {',
    documentation: { tag, updated: '@param {number} [' + name + '=' + value + '] ' },
  };
}

function guardEdit(source, starts, range) {
  if (
    range.startLine !== range.endLine ||
    range.startLine + 2 > starts.length ||
    source.slice(range.start, range.end) !== '==='
  )
    throw Error('Unsupported guard');
  const line = wholeLine(source, starts, range.startLine);
  const assignment = wholeLine(source, starts, range.startLine + 1);
  const closing = wholeLine(source, starts, range.startLine + 2);
  const guard = /^([ \t]*)if \(([a-zA-Z_]\w*) === undefined(?: \|\| ([a-zA-Z_]\w*) === null)?\) \{$/.exec(
    line.text,
  );
  if (!guard || closing.text !== guard[1] + '}' || (guard[3] && guard[3] !== guard[2]))
    throw Error('Stale guard');
  const [, indent, name, nullable] = guard;
  if (nullable) return boundEdit(line, assignment, closing, indent, name);
  return optionalEdit(source, line, assignment, indent, name);
}

function assertionEdit(source, starts, range) {
  const first = wholeLine(source, starts, range.startLine);
  const last = wholeLine(source, starts, range.endLine);
  const middle = wholeLine(source, starts, range.startLine + 1);
  const call = /^        ss\.\w+\(\[(1?)\](?:, 0\.5)?\);$/.exec(middle.text);
  const lines = source
    .slice(0, first.start)
    .split('\n')
    .filter((s) => s && !s.startsWith(' '));
  if (
    range.endLine !== range.startLine + 2 ||
    first.text !== '    assert.throws(function () {' ||
    last.text !== '    });' ||
    !call ||
    !lines.at(-1)?.startsWith('describe(') ||
    !source.includes('import { describe, it } from "node:test";') ||
    range.start !== first.start + 4 ||
    range.end !== last.end
  )
    throw Error('Unsupported assertion');
  const label = call[1] ? 'rejects a single observation' : 'rejects an empty sample';
  const updated = [
    '    it("' + label + '", function () {',
    '    ' + first.text,
    '    ' + middle.text,
    '    ' + last.text,
    '    });',
  ];
  return { start: first.start, end: last.end, replacement: updated.join('\n') };
}
function typeEdit(source, starts, range, rule) {
  const line = wholeLine(source, starts, range.startLine);
  const stop = line.text.indexOf(';');
  const expr = line.text.slice(0, stop);
  const fixed = rule === 'typescript:S2201';
  const matches = fixed
    ? /^ss\.\w+\([\d., \[\]]+\)\.toFixed\(2\)$/.test(expr)
    : /^ss\.\w+(?:\[\d+(?:\.\d+)?\])*$/.test(expr);
  if (stop < 0 || !matches || range.start !== line.start || range.end !== line.start + stop + Number(!fixed))
    throw Error('Unsupported type-test expression');
  const helper = fixed ? 'checkFixed' : 'checkNumber';
  return { start: line.start, end: line.start + stop, replacement: helper + '(' + expr + ')', helper };
}

const helpers = {
  checkFixed:
    '\nfunction checkFixed(value: string): void {\n' +
    '    if (!/^-?\\d+\\.\\d{2}$/.test(value)) {\n' +
    '        throw new TypeError("Expected a two-decimal string");\n' +
    '    }\n' +
    '}\n',
  checkNumber:
    '\nfunction checkNumber(value: number): void {\n' +
    '    if (!Number.isFinite(value)) {\n' +
    '        throw new TypeError("Expected a finite number");\n' +
    '    }\n' +
    '}\n',
};

export function repairFile(file, source, issues) {
  if (!validFile(file) || typeof source !== 'string' || source.includes('\r') || !Array.isArray(issues)) {
    throw new Error('Invalid repair input');
  }

  const starts = lineStarts(source);
  const edits = issues.map((issue) => {
    const range = issueRange(source, starts, issue);
    if (issue.rule === 'javascript:S6534' && file.startsWith('src/')) {
      return numericEdit(source, range);
    }
    if (issue.rule === 'javascript:S3403' && file.startsWith('src/')) {
      return guardEdit(source, starts, range);
    }
    if (issue.rule === 'javascript:S8784' && file.endsWith('.test.js')) {
      return assertionEdit(source, starts, range);
    }
    if (file.endsWith('.ts') && (issue.rule === 'typescript:S2201' || issue.rule === 'typescript:S905')) {
      return typeEdit(source, starts, range, issue.rule);
    }
    throw new Error('Unsupported issue');
  });

  const ordered = [...edits].sort((a, b) => a.start - b.start);
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i].start < ordered[i - 1].end) {
      throw new Error('Overlapping issues');
    }
  }

  let result = source;
  for (const edit of [...ordered].reverse()) {
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }

  for (const { documentation } of edits) {
    if (documentation) result = result.replace(documentation.tag, documentation.updated);
  }
  for (const helper of Object.keys(helpers)) {
    if (!edits.some((edit) => edit.helper === helper)) continue;
    if (new RegExp(`\\b${helper}\\b`).test(source)) {
      throw new Error('Helper name collision');
    }
    result += helpers[helper];
  }
  return result;
}
