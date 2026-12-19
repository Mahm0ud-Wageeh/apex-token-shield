import fs from 'node:fs';
import path from 'node:path';
import { checkUnreadableBinaryOrHuge, parseFileSymbols } from './code-intel.mjs';
import { estimateTokens } from './tokens.mjs';
import { recordSavings } from './ledger.mjs';

function resolveSpan(file, target) {
  const range = /^(\d+):(\d+)$/.exec(target);
  if (range) {
    const start = Number(range[1]);
    const end = Number(range[2]);
    if (start < 1 || end < start || end > file.lines.length) return 'invalid range';
    return [start, end];
  }

  const matches = file.symbols.filter(s => s.name === target);
  if (!matches.length) return 'symbol not found';
  if (matches.length > 1) return 'ambiguous symbol';
  return [matches[0].startLine, matches[0].endLine];
}

// Reserve space for every omission before admitting blocks, in request order.
// Never return a partial function that looks complete. IDs are 1-based input positions.
export function contextPack(refs, { budget = 1200, recordTelemetry = true, stateDir } = {}) {
  if (!Array.isArray(refs) || refs.length < 1 || refs.length > 12) {
    throw new Error('ats pack requires 1–12 file#symbol or file#start:end targets');
  }
  if (!Number.isInteger(budget) || budget < 128 || budget > 32000) {
    throw new Error('budget must be an integer from 128 to 32000');
  }
  const files = new Map();
  const seen = new Map();
  const rows = refs.map((ref, i) => {
    const id = '#' + (i + 1);
    const split = typeof ref === 'string' ? ref.lastIndexOf('#') : -1;
    if (split < 1 || split === ref.length - 1 || /[\r\n\0]/.test(ref)) {
      throw new Error(id + ' requires file#symbol or file#start:end');
    }
    const name = ref.slice(0, split);
    const resolved = path.resolve(name);
    if (!files.has(resolved)) {
      let content;
      try {
        if (!fs.statSync(resolved).isFile() || checkUnreadableBinaryOrHuge(resolved)) {
          return { note: id + ' skipped file' };
        }
        content = fs.readFileSync(resolved, 'utf8');
      } catch {
        return { note: id + ' unreadable' };
      }
      files.set(resolved, { content, ...parseFileSymbols(content, resolved) });
    }
    const file = files.get(resolved);
    const span = resolveSpan(file, ref.slice(split + 1));
    if (typeof span === 'string') return { note: id + ' ' + span };
    const [start, end] = span;
    const key = JSON.stringify([resolved, start, end]);
    if (seen.has(key)) return { note: id + ' same as ' + seen.get(key) };
    seen.set(key, id);
    return { id, file, name, start, end, note: id + ' over budget' };
  });

  const output = rows.map(r => r.note);
  const included = new Set();
  const fits = () => estimateTokens(output.join('\n') + '\n') <= budget;
  for (const [i, row] of rows.entries()) {
    if (!row.file) continue;
    const { id, file, name, start, end } = row;
    const header = id + ' ' + name + ' L' + start + '-' + end;
    const lines = [header];
    // Even ASCII needs at least one estimated token per 4.2 characters.
    let chars = header.length;
    for (let n = start; n <= end && chars <= budget * 5; n++) {
      const line = 'L' + n + ': ' + file.lines[n - 1];
      lines.push(line);
      chars += line.length + 1;
    }
    if (chars > budget * 5) continue;
    output[i] = lines.join('\n');
    if (fits()) included.add(file);
    else output[i] = row.note;
  }
  // Where space permits, add coordinates to help narrow the next request.
  for (const [i, row] of rows.entries()) {
    if (!row.file || output[i] !== row.note) continue;
    output[i] += ' L' + row.start + '-' + row.end;
    if (!fits()) output[i] = row.note;
  }
  const result = output.join('\n');
  if (recordTelemetry) {
    recordSavings({ cmd: 'pack', rawText: [...included].map(f => f.content).join('\n'), outText: result, stateDir });
  }
  return result;
}
