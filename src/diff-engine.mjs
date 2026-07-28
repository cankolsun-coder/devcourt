/**
 * Small, dependency-free line diff engine used by the DevCourt Glass Box.
 * It intentionally favours bounded, explainable output over a full patch library.
 */

const DEFAULT_MAX_LINES = 4_000;
const DEFAULT_MAX_BYTES = 240_000;

export function buildFileDiff({ path, before = '', after = '', status = 'modified', maxLines = DEFAULT_MAX_LINES } = {}) {
  const beforeLines = splitLines(before);
  const afterLines = splitLines(after);
  const operations = diffLines(beforeLines, afterLines, maxLines);
  const added = operations.filter((item) => item.type === 'add').length;
  const removed = operations.filter((item) => item.type === 'remove').length;
  const context = operations.filter((item) => item.type === 'context').length;
  return {
    path: String(path ?? ''),
    status,
    added,
    removed,
    context,
    changed: added + removed,
    truncated: operations.some((item) => item.truncated === true),
    operations
  };
}

export function buildPatch(files = [], { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  let patch = '';
  for (const file of files) {
    const header = `diff --devcourt a/${file.path} b/${file.path}\n--- ${file.status === 'added' ? '/dev/null' : `a/${file.path}`}\n+++ ${file.status === 'deleted' ? '/dev/null' : `b/${file.path}`}\n`;
    const body = (file.operations ?? []).map((item) => {
      const prefix = item.type === 'add' ? '+' : item.type === 'remove' ? '-' : ' ';
      return `${prefix}${item.text}`;
    }).join('\n');
    const next = `${header}${body}${body ? '\n' : ''}`;
    if (Buffer.byteLength(patch + next, 'utf8') > maxBytes) {
      patch += `\n[DevCourt diff output truncated at ${maxBytes} bytes]\n`;
      break;
    }
    patch += next;
  }
  return patch;
}

function splitLines(value) {
  return String(value ?? '').replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
}

function diffLines(before, after, maxLines) {
  const n = before.length;
  const m = after.length;
  // Avoid quadratic memory/time on very large files. The Glass Box still records
  // a bounded summary and the full before/after snapshots separately when allowed.
  if (n * m > 2_000_000) {
    return coarseDiff(before, after, maxLines);
  }

  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = before[i] === after[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const result = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      result.push({ type: 'context', oldLine: i + 1, newLine: j + 1, text: before[i] });
      i += 1; j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'remove', oldLine: i + 1, newLine: null, text: before[i] });
      i += 1;
    } else {
      result.push({ type: 'add', oldLine: null, newLine: j + 1, text: after[j] });
      j += 1;
    }
    if (result.length >= maxLines) {
      result.push({ type: 'context', oldLine: null, newLine: null, text: '… diff sınırı nedeniyle devamı gösterilmedi …', truncated: true });
      return result;
    }
  }
  while (i < n && result.length < maxLines) result.push({ type: 'remove', oldLine: i + 1, newLine: null, text: before[i++] });
  while (j < m && result.length < maxLines) result.push({ type: 'add', oldLine: null, newLine: j + 1, text: after[j++] });
  if (i < n || j < m) result.push({ type: 'context', oldLine: null, newLine: null, text: '… diff sınırı nedeniyle devamı gösterilmedi …', truncated: true });
  return result;
}

function coarseDiff(before, after, maxLines) {
  const result = [];
  const shared = Math.min(before.length, after.length);
  let first = 0;
  while (first < shared && before[first] === after[first]) {
    if (result.length >= Math.min(80, maxLines)) break;
    result.push({ type: 'context', oldLine: first + 1, newLine: first + 1, text: before[first] });
    first += 1;
  }
  for (let i = first; i < before.length && result.length < maxLines - 1; i += 1) result.push({ type: 'remove', oldLine: i + 1, newLine: null, text: before[i] });
  for (let j = first; j < after.length && result.length < maxLines - 1; j += 1) result.push({ type: 'add', oldLine: null, newLine: j + 1, text: after[j] });
  result.push({ type: 'context', oldLine: null, newLine: null, text: '… büyük dosya için özet diff kullanıldı …', truncated: true });
  return result.slice(0, maxLines);
}
