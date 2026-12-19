import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens, isIgnoredPath, isLockOrGeneratedFile } from './tokens.mjs';
import { recordSavings } from './ledger.mjs';

const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java', '.cs', '.c', '.cpp', '.h', '.hpp',
  '.php', '.rb', '.swift', '.kt', '.md',
  '.json', '.yml', '.yaml', '.sql', '.css', '.scss', '.less',
  '.html', '.vue', '.svelte',
]);

const JS_CONTROL_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'else', 'try', 'do',
]);

function countBracesPerLine(lines) {
  const deltas = new Array(lines.length).fill(0);
  const openedOnLine = new Array(lines.length).fill(false);
  let inBlockComment = false;
  let stringQuote = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    let delta = 0;
    let prevNonSpace = '';
    // Only backtick template literals can span multiple lines in JS/TS
    if (stringQuote && stringQuote !== '`') {
      stringQuote = null;
    }

    for (let j = 0; j < line.length; j += 1) {
      const ch = line[j];
      const next = line[j + 1];

      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          j += 1;
        }
        continue;
      }

      if (stringQuote) {
        if (ch === '\\') {
          j += 1;
          continue;
        }
        if (ch === stringQuote) {
          stringQuote = null;
        }
        continue;
      }

      if (ch === '/' && next === '/') break;
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        j += 1;
        continue;
      }
      // Skip JS/TS regex literals (/pattern/flags) so braces/quotes inside regexes never skew depth
      if (
        ch === '/' &&
        next &&
        next !== '/' &&
        next !== '*' &&
        (prevNonSpace === '' || '(=,:[!&|?;{}+-*/%^~<>'.includes(prevNonSpace))
      ) {
        let k = j + 1;
        let inClass = false;
        let closed = false;
        while (k < line.length) {
          const rc = line[k];
          if (rc === '\\') {
            k += 2;
            continue;
          }
          if (rc === '[') inClass = true;
          else if (rc === ']') inClass = false;
          else if (rc === '/' && !inClass) {
            closed = true;
            break;
          }
          k += 1;
        }
        if (closed) {
          j = k;
          prevNonSpace = '/';
          continue;
        }
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        stringQuote = ch;
        prevNonSpace = ch;
        continue;
      }
      if (ch === '{') {
        delta += 1;
        openedOnLine[i] = true;
      } else if (ch === '}') {
        delta -= 1;
      }
      if (ch !== ' ' && ch !== '\t') {
        prevNonSpace = ch;
      }
    }
    deltas[i] = delta;
  }

  return { deltas, openedOnLine };
}

function findBraceEndLine(startIdx, deltas, openedOnLine) {
  let depth = 0;
  let sawOpen = false;
  const maxSignatureSpan = Math.min(deltas.length - 1, startIdx + 5);

  for (let i = startIdx; i < deltas.length; i += 1) {
    if (openedOnLine[i]) sawOpen = true;
    depth += deltas[i];
    if (!sawOpen && i >= maxSignatureSpan) {
      return startIdx + 1;
    }
    if (sawOpen && depth <= 0) {
      return i + 1;
    }
  }
  return sawOpen ? deltas.length : startIdx + 1;
}

function parseBraceLanguageSymbols(lines, ext) {
  const { deltas, openedOnLine } = countBracesPerLine(lines);
  const symbols = [];
  let inBlockComment = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('#')) continue;

    const indent = raw.length - raw.trimStart().length;
    let match = null;
    let kind = '';
    let name = '';
    let sig = '';

    if (ext === '.go') {
      if ((match = trimmed.match(/^func\s+(?:\([^)]+\)\s*)?([A-Za-z_]\w*)\s*\(([^)]*)\)/))) {
        kind = 'func';
        name = match[1];
        sig = `func ${name}(${compactParams(match[2])})`;
      } else if ((match = trimmed.match(/^type\s+([A-Za-z_]\w*)\s+(struct|interface)\b/))) {
        kind = match[2];
        name = match[1];
        sig = `${kind} ${name}`;
      }
    } else if (ext === '.rs') {
      if ((match = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/))) {
        kind = 'fn';
        name = match[1];
        sig = `fn ${name}(${compactParams(match[2])})`;
      } else if ((match = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait|impl)\s+([A-Za-z_][\w:<>, ]*)/))) {
        kind = match[1];
        name = match[2].trim().split(/\s+/)[0];
        sig = `${kind} ${match[2].replace(/\{.*$/, '').trim()}`;
      }
    } else {
      // TS / JS / Java / C# / C++ / PHP
      if ((match = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(class|interface|enum)\s+([A-Za-z_$][\w$]*)/))) {
        kind = match[1];
        name = match[2];
        sig = `${kind} ${name}`;
      } else if ((match = trimmed.match(/^(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\b/))) {
        kind = 'type';
        name = match[1];
        sig = `type ${name}`;
      } else if ((match = trimmed.match(/^(?:export\s+)?(?:default\s+)?(async\s+)?function\*?\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)/))) {
        kind = match[1] ? 'async function' : 'function';
        name = match[2];
        sig = `${kind} ${name}(${compactParams(match[3])})`;
      } else if ((match = trimmed.match(/^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(async\s+)?(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s*=>/))) {
        kind = match[2] ? 'async fn' : 'fn';
        name = match[1];
        sig = `${kind} ${name}(${compactParams(match[3] ?? match[4] ?? '')})`;
      } else if (
        indent > 0 &&
        indent <= 8 &&
        (match = trimmed.match(/^(?:(?:public|private|protected|static|readonly|override|virtual|abstract|final|async|get|set)\s+)*(?:function\s+)?([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(([^)]*)\)\s*(?::\s*[^{;]+)?(?:\{|$)/))
      ) {
        if (!JS_CONTROL_KEYWORDS.has(match[1]) && (trimmed.includes('{') || /\bfunction\b/.test(trimmed) || (lines[i + 1] && lines[i + 1].trim().startsWith('{')))) {
          const isAsync = /\basync\b/.test(trimmed.split('(')[0]);
          kind = isAsync ? 'async method' : 'method';
          name = match[1];
          sig = `${kind} ${name}(${compactParams(match[2])})`;
        }
      }
    }

    if (name) {
      const startLine = i + 1;
      const endLine = findBraceEndLine(i, deltas, openedOnLine);
      symbols.push({
        name,
        kind,
        signature: sig,
        startLine,
        endLine,
        indent,
      });
    }
  }

  return symbols;
}

function parsePythonSymbols(lines) {
  const symbols = [];
  const inDocstringLine = new Array(lines.length).fill(false);
  let activeTriple = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (activeTriple) {
      inDocstringLine[i] = true;
      const closeIdx = line.indexOf(activeTriple);
      if (closeIdx !== -1) {
        activeTriple = null;
      }
      continue;
    }

    const tripleDouble = line.indexOf('"""');
    const tripleSingle = line.indexOf("'''");
    let firstIdx = -1;
    let marker = null;
    if (tripleDouble !== -1 && (tripleSingle === -1 || tripleDouble < tripleSingle)) {
      firstIdx = tripleDouble;
      marker = '"""';
    } else if (tripleSingle !== -1) {
      firstIdx = tripleSingle;
      marker = "'''";
    }

    if (marker) {
      const rest = line.slice(firstIdx + 3);
      if (!rest.includes(marker)) {
        activeTriple = marker;
      }
    }
  }

  const rawDefs = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (inDocstringLine[i]) continue;
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = raw.length - raw.trimStart().length;

    let match = null;
    if ((match = trimmed.match(/^class\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?\s*:/))) {
      rawDefs.push({
        name: match[1],
        kind: 'class',
        signature: `class ${match[1]}`,
        startIdx: i,
        indent,
      });
    } else if ((match = trimmed.match(/^(async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/))) {
      const kind = match[1] ? 'async fn' : 'fn';
      rawDefs.push({
        name: match[2],
        kind,
        signature: `${kind} ${match[2]}(${compactParams(match[3])})`,
        startIdx: i,
        indent,
      });
    }
  }

  for (let d = 0; d < rawDefs.length; d += 1) {
    const def = rawDefs[d];
    let lastContentIdx = def.startIdx;
    for (let j = def.startIdx + 1; j < lines.length; j += 1) {
      if (inDocstringLine[j]) {
        lastContentIdx = j;
        continue;
      }
      const line = lines[j];
      const trimmed = line.trim();
      if (!trimmed) continue;
      const lineIndent = line.length - line.trimStart().length;
      if (trimmed.startsWith('#')) {
        if (lineIndent > def.indent) lastContentIdx = j;
        continue;
      }
      if (lineIndent <= def.indent) break;
      lastContentIdx = j;
    }

    symbols.push({
      name: def.name,
      kind: def.kind,
      signature: def.signature,
      startLine: def.startIdx + 1,
      endLine: lastContentIdx + 1,
      indent: def.indent,
    });
  }

  return symbols;
}

function parseMarkdownSymbols(lines) {
  const headings = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (match) {
      headings.push({
        level: match[1].length,
        name: match[2].trim(),
        startIdx: i,
      });
    }
  }

  return headings.map((h, idx) => {
    let endLine = lines.length;
    for (let next = idx + 1; next < headings.length; next += 1) {
      if (headings[next].level <= h.level) {
        endLine = headings[next].startIdx;
        break;
      }
    }
    return {
      name: h.name,
      kind: `h${h.level}`,
      signature: `${'#'.repeat(h.level)} ${h.name}`,
      startLine: h.startIdx + 1,
      endLine,
      indent: (h.level - 1) * 2,
    };
  });
}

function compactParams(paramStr) {
  if (!paramStr) return '';
  const cleaned = paramStr.replace(/\s+/g, ' ').trim();
  return cleaned.length > 48 ? `${cleaned.slice(0, 45)}...` : cleaned;
}

function parseJsonSymbols(lines) {
  const symbols = [];
  let depth = 0;
  let inString = false;
  const topKeys = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const startDepth = depth;
    const trimmed = line.trim();

    if (startDepth === 1 && !inString) {
      const m = trimmed.match(/^"([^"]+)"\s*:/);
      if (m) {
        topKeys.push({ name: m[1], startIdx: i });
      }
    }

    for (let j = 0; j < line.length; j += 1) {
      const ch = line[j];
      if (inString) {
        if (ch === '\\') {
          j += 1;
          continue;
        }
        if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{' || ch === '[') {
        depth += 1;
      } else if (ch === '}' || ch === ']') {
        depth -= 1;
      }
    }

    if (topKeys.length > 0 && depth <= 1 && !inString) {
      const cur = topKeys[topKeys.length - 1];
      if (cur.endIdx === undefined) {
        if (depth === 1 && (trimmed.endsWith(',') || trimmed.endsWith('}') || trimmed.endsWith(']') || !trimmed.endsWith('{') && !trimmed.endsWith('['))) {
          cur.endIdx = i;
        } else if (depth === 0) {
          cur.endIdx = Math.max(cur.startIdx, i - 1);
        }
      }
    }
  }

  for (let k = 0; k < topKeys.length; k += 1) {
    const cur = topKeys[k];
    const fallbackEnd = k + 1 < topKeys.length ? topKeys[k + 1].startIdx - 1 : Math.max(cur.startIdx, lines.length - 2);
    const endIdx = cur.endIdx !== undefined ? cur.endIdx : fallbackEnd;
    symbols.push({
      name: cur.name,
      kind: 'key',
      signature: `"${cur.name}"`,
      startLine: cur.startIdx + 1,
      endLine: Math.max(cur.startIdx + 1, endIdx + 1),
      indent: 0,
    });
  }
  return symbols;
}

function parseYamlSymbols(lines) {
  const defs = [];
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---' || trimmed === '...') continue;
    const indent = raw.length - raw.trimStart().length;
    if (indent === 0) {
      const m = trimmed.match(/^([A-Za-z0-9_.-]+|"[^"]+"|'[^']+')\s*:/);
      if (m) {
        const cleanName = m[1].replace(/^["']|["']$/g, '');
        defs.push({ name: cleanName, startIdx: i });
      }
    }
  }

  return defs.map((d, idx) => {
    let endIdx = idx + 1 < defs.length ? defs[idx + 1].startIdx - 1 : lines.length - 1;
    while (endIdx > d.startIdx && !lines[endIdx].trim()) endIdx -= 1;
    return {
      name: d.name,
      kind: 'key',
      signature: `${d.name}:`,
      startLine: d.startIdx + 1,
      endLine: endIdx + 1,
      indent: 0,
    };
  });
}

function parseSqlSymbols(lines) {
  const symbols = [];
  const startRe = /^(?:CREATE(?:\s+OR\s+REPLACE)?(?:\s+TEMP(?:ORARY)?)?\s+(TABLE|VIEW|MATERIALIZED\s+VIEW|FUNCTION|PROCEDURE|TRIGGER|INDEX|UNIQUE\s+INDEX|TYPE|SCHEMA)|ALTER\s+(TABLE))\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[`"\[]?[\w.]+[`"\]]?\.)?[`"\[]?([A-Za-z_][\w$]*)[`"\]]?/i;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('--') || trimmed.startsWith('/*')) continue;
    const m = trimmed.match(startRe);
    if (!m) continue;
    const kind = (m[1] || m[2]).toLowerCase().replace(/\s+/g, ' ');
    const name = m[3];
    let endIdx = i;
    for (let j = i; j < lines.length; j += 1) {
      endIdx = j;
      const lineNoComment = lines[j].replace(/--.*$/, '');
      if (lineNoComment.includes(';')) break;
    }
    symbols.push({
      name,
      kind,
      signature: `${kind} ${name}`,
      startLine: i + 1,
      endLine: endIdx + 1,
      indent: 0,
    });
    i = endIdx;
  }
  return symbols;
}

function parseCssSymbols(lines) {
  const { deltas, openedOnLine } = countBracesPerLine(lines);
  const symbols = [];
  let depth = 0;
  let inBlockComment = false;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    const startDepth = depth;
    depth += deltas[i];

    if (!trimmed) continue;
    if (inBlockComment) {
      if (trimmed.includes('*/')) inBlockComment = false;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlockComment = true;
      continue;
    }
    if (trimmed.startsWith('//')) continue;

    if (startDepth === 0 && (openedOnLine[i] || (lines[i + 1] && lines[i + 1].trim().startsWith('{')))) {
      const header = trimmed.replace(/\{.*$/, '').trim();
      if (!header) continue;
      const isAt = header.startsWith('@');
      const kind = isAt ? header.split(/\s+/)[0] : 'rule';
      const name = isAt ? header.slice(0, 48) : header.split(',')[0].trim().slice(0, 48);
      const endLine = findBraceEndLine(i, deltas, openedOnLine);
      symbols.push({
        name,
        kind,
        signature: header.length > 60 ? `${header.slice(0, 57)}...` : header,
        startLine: i + 1,
        endLine,
        indent: 0,
      });
    }
  }
  return symbols;
}

function parseMarkupSymbols(lines, ext) {
  const symbols = [];
  const blockTagRe = /^<(template|script|style|main|header|footer|section|nav|article)\b([^>]*)>/i;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    const m = trimmed.match(blockTagRe);
    if (!m) continue;
    const tag = m[1].toLowerCase();
    const attrs = m[2] || '';
    const idMatch = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
    const name = idMatch ? `${tag}#${idMatch[1]}` : tag;

    let endIdx = i;
    const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
    if (!closeRe.test(trimmed)) {
      for (let j = i + 1; j < lines.length; j += 1) {
        endIdx = j;
        if (closeRe.test(lines[j])) break;
      }
    }

    symbols.push({
      name,
      kind: tag,
      signature: `<${name}>`,
      startLine: i + 1,
      endLine: endIdx + 1,
      indent: 0,
    });

    // Also index functions/classes inside <script> blocks of Vue/Svelte/HTML
    if (tag === 'script' && endIdx > i + 1) {
      const innerLines = lines.slice(i + 1, endIdx);
      const innerSymbols = parseBraceLanguageSymbols(innerLines, '.ts');
      for (const s of innerSymbols) {
        symbols.push({
          ...s,
          startLine: s.startLine + i + 1,
          endLine: s.endLine + i + 1,
          indent: 2,
        });
      }
    }

    if (ext === '.vue' || ext === '.svelte') {
      i = endIdx;
    }
  }
  return symbols;
}

export function parseFileSymbols(content, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  if (ext === '.py') return { lines, symbols: parsePythonSymbols(lines) };
  if (ext === '.md') return { lines, symbols: parseMarkdownSymbols(lines) };
  if (ext === '.json') return { lines, symbols: parseJsonSymbols(lines) };
  if (ext === '.yml' || ext === '.yaml') return { lines, symbols: parseYamlSymbols(lines) };
  if (ext === '.sql') return { lines, symbols: parseSqlSymbols(lines) };
  if (ext === '.css' || ext === '.scss' || ext === '.less') return { lines, symbols: parseCssSymbols(lines) };
  if (ext === '.html' || ext === '.vue' || ext === '.svelte') return { lines, symbols: parseMarkupSymbols(lines, ext) };
  return { lines, symbols: parseBraceLanguageSymbols(lines, ext) };
}

function collectCodeFiles(targetPath, maxFiles = 60) {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) return [];
  const stat = fs.statSync(resolved);
  if (stat.isFile()) return [resolved];

  const results = [];
  function walk(dir) {
    if (results.length >= maxFiles) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (entry.isDirectory()) {
        if (!isIgnoredPath(entry.name)) walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        if (isLockOrGeneratedFile(entry.name)) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (CODE_EXTENSIONS.has(ext)) {
          results.push(path.join(dir, entry.name));
        }
      }
    }
  }
  walk(resolved);
  return results;
}

export function outlineTarget(targetPath, { maxFiles = 60, recordTelemetry = true, stateDir } = {}) {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Target not found: ${targetPath}`);
  }

  const files = collectCodeFiles(resolved, maxFiles);
  const baseDir = fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved);
  let rawAggregate = '';
  const blocks = [];

  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    rawAggregate += content;
    const { lines, symbols } = parseFileSymbols(content, file);
    const rel = path.relative(baseDir, file).replace(/\\/g, '/') || path.basename(file);

    if (symbols.length === 0) {
      blocks.push(`# ${rel} (${lines.length}L) — [no top-level symbols detected]`);
      continue;
    }

    const symLines = symbols.map((s) => {
      const pad = s.indent > 0 ? '  ' : '';
      return `  ${pad}L${s.startLine}-L${s.endLine}: ${s.signature}`;
    });
    blocks.push(`# ${rel} (${lines.length}L, ${symbols.length} symbols)\n${symLines.join('\n')}`);
  }

  const output = blocks.join('\n');
  if (recordTelemetry) {
    recordSavings({ cmd: 'outline', rawText: rawAggregate, outText: output, stateDir });
  }
  return output;
}

const MAX_TEXT_FILE_BYTES = 5 * 1024 * 1024;

export function checkUnreadableBinaryOrHuge(resolvedPath) {
  const stat = fs.statSync(resolvedPath);
  if (stat.size > MAX_TEXT_FILE_BYTES) {
    return `[ats] Skipped oversized file ${path.basename(resolvedPath)} (${(stat.size / (1024 * 1024)).toFixed(1)} MB > 5 MB limit).`;
  }
  const probeSize = Math.min(4096, stat.size);
  if (probeSize > 0) {
    const fd = fs.openSync(resolvedPath, 'r');
    try {
      const buf = Buffer.alloc(probeSize);
      fs.readSync(fd, buf, 0, probeSize, 0);
      if (buf.includes(0)) {
        return `[ats] Skipped binary file ${path.basename(resolvedPath)} (${stat.size} B).`;
      }
    } finally {
      fs.closeSync(fd);
    }
  }
  return null;
}

export function sliceFile(filePath, query, { pad = 2, recordTelemetry = true, stateDir } = {}) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${filePath}`);
  }
  if (!query) {
    throw new Error('slice requires a symbol name or start:end line range');
  }
  const guard = checkUnreadableBinaryOrHuge(resolved);
  if (guard) return guard;

  const content = fs.readFileSync(resolved, 'utf8');
  const { lines, symbols } = parseFileSymbols(content, resolved);
  const safePad = Math.max(0, Number(pad) || 0);

  let startLine = 1;
  let endLine = lines.length;
  let headerLabel = query;

  const rangeMatch = String(query).match(/^(\d+)(?:[:-](\d+))?$/);
  if (rangeMatch) {
    const s = Number(rangeMatch[1]);
    const e = rangeMatch[2] ? Number(rangeMatch[2]) : s + 30;
    startLine = Math.max(1, s - safePad);
    endLine = Math.min(lines.length, Math.max(s, e) + safePad);
    headerLabel = `lines ${startLine}-${endLine}`;
  } else {
    const exact = symbols.find((s) => s.name === query);
    const fuzzy =
      exact ||
      symbols.find((s) => s.name.toLowerCase() === query.toLowerCase()) ||
      symbols.find((s) => s.name.toLowerCase().includes(query.toLowerCase()));

    if (!fuzzy) {
      const available = symbols.slice(0, 15).map((s) => `${s.name}(L${s.startLine})`).join(', ');
      return `[ats slice] Symbol "${query}" not found in ${path.basename(resolved)}. Available: ${available || 'none'}`;
    }

    startLine = Math.max(1, fuzzy.startLine - safePad);
    endLine = Math.min(lines.length, fuzzy.endLine + safePad);
    headerLabel = `${fuzzy.signature} [L${fuzzy.startLine}-L${fuzzy.endLine}]`;
  }

  const numbered = [];
  for (let ln = startLine; ln <= endLine; ln += 1) {
    numbered.push(`L${ln}: ${lines[ln - 1]}`);
  }

  const output = `# ${path.basename(resolved)} :: ${headerLabel}\n${numbered.join('\n')}`;
  if (recordTelemetry) {
    recordSavings({ cmd: 'slice', rawText: content, outText: output, stateDir });
  }
  return output;
}

export function searchCode(pattern, targetPath = '.', { maxMatches = 40, locations = false, recordTelemetry = true, stateDir } = {}) {
  if (!pattern) throw new Error('search requires a pattern');
  const resolved = path.resolve(targetPath);
  if (!Number.isInteger(maxMatches) || maxMatches < 1) throw new Error('max must be a positive integer');
  const files = collectCodeFiles(resolved, 251);
  const capped = files.length > 250;
  if (capped) files.pop();
  let scanned = 0;
  let skipped = 0;
  const baseDir = fs.statSync(resolved).isDirectory() ? resolved : path.dirname(resolved);

  let regex;
  try {
    regex = new RegExp(pattern, 'i');
  } catch {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    regex = new RegExp(escaped, 'i');
  }

  let scannedTokens = 0;
  const hits = [];

  for (const file of files) {
    if (hits.length >= maxMatches) break;
    if (checkUnreadableBinaryOrHuge(file)) {
      skipped++;
      continue;
    }
    scanned++;
    const content = fs.readFileSync(file, 'utf8');
    if (recordTelemetry) scannedTokens += estimateTokens(content);
    if (!regex.test(content)) continue;

    const { lines, symbols } = locations ? { lines: content.split(/\r?\n/) } : parseFileSymbols(content, file);
    const rel = path.relative(baseDir, file).replace(/\\/g, '/') || path.basename(file);

    for (let i = 0; i < lines.length; i += 1) {
      if (hits.length >= maxMatches) break;
      const offset = lines[i].search(regex);
      if (offset < 0) continue;

      const lineNo = i + 1;
      if (locations) {
        hits.push(rel + ':' + lineNo);
        continue;
      }
      let enclosing = null;
      for (const sym of symbols) {
        if (sym.startLine <= lineNo && lineNo <= sym.endLine) {
          if (!enclosing || sym.startLine >= enclosing.startLine) {
            enclosing = sym;
          }
        }
      }

      const scopeTag = enclosing ? ` [${enclosing.name} L${enclosing.startLine}-L${enclosing.endLine}]` : '';
      const from = Math.max(0, offset - 40);
      const snippet = (from ? '…' : '') + lines[i].slice(from, from + 140).trim() +
        (from + 140 < lines[i].length ? '…' : '');
      hits.push(`${rel}:${lineNo}${scopeTag} -> ${snippet}`);
    }
  }

  const limits = [
    hits.length >= maxMatches && 'match limit reached',
    capped && '250-file limit reached',
    skipped && (skipped + ' binary/oversized skipped'),
  ].filter(Boolean);
  const scope = scanned + (scanned === 1 ? ' file' : ' files') + (limits.length ? ' (' + limits.join(', ') + ')' : '');
  const output =
    hits.length > 0
      ? `# Search "${pattern}" (${hits.length} ${hits.length === 1 ? 'match' : 'matches'} across ${scope})\n${hits.join('\n')}`
      : `# Search "${pattern}" — 0 matches across ${scope}.`;

  if (recordTelemetry) {
    recordSavings({ cmd: 'search', rawTokens: scannedTokens, outText: output, stateDir });
  }
  return output;
}

/**
 * One-call context. This is the primary command in v2.
 *
 * v1 made the agent call `outline` and then `slice`: two round trips. In a
 * chat-completion loop every round trip re-bills the whole context, so the
 * second call routinely cost more than the tokens it saved. `ctx` returns the
 * same information in a single payload that replaces a full read one-for-one.
 *
 * @param {string} filePath
 * @param {string} [query]      symbol name or start:end range
 * @param {object} [opts]
 */
export function contextBundle(filePath, query, { pad = 2, indexLimit = 6, names = false, recordTelemetry = true, stateDir } = {}) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${filePath}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    const output = outlineTarget(resolved, { recordTelemetry, stateDir });
    return `${output}\n# next: ats ctx <file> <symbol> for one exact block (one call, no outline pass)`;
  }
  const guard = checkUnreadableBinaryOrHuge(resolved);
  if (guard) return guard;

  const content = fs.readFileSync(resolved, 'utf8');
  const { lines, symbols } = parseFileSymbols(content, resolved);
  const base = path.basename(resolved);
  const safePad = Math.max(0, Number(pad) || 0);

  if (names) {
    if (query) throw new Error('Choose either a target or --names');
    const output = symbols.map(s => s.name).join('\n') || '[ats] No symbols detected';
    if (recordTelemetry) recordSavings({ cmd: 'ctx', rawText: content, outText: output, stateDir });
    return output;
  }

  // No target: a structural digest of this file, still one call.
  if (!query) {
    if (symbols.length === 0) {
      const head = lines.slice(0, 40).map((l, i) => `L${i + 1}: ${l}`);
      const output = `# ${base} (${lines.length}L, no symbols detected) — first 40L\n${head.join('\n')}`;
      if (recordTelemetry) recordSavings({ cmd: 'ctx', rawText: content, outText: output, stateDir });
      return output;
    }
    const symLines = symbols.map((s) => `  L${s.startLine}-L${s.endLine}: ${s.signature}`);
    const output = `# ${base} (${lines.length}L, ${symbols.length} symbols)\n${symLines.join('\n')}`;
    if (recordTelemetry) recordSavings({ cmd: 'ctx', rawText: content, outText: output, stateDir });
    return output;
  }

  const rawQueries = String(query)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const matchedTargets = [];
  const blocks = [];
  const missing = [];
  const seenKey = new Set();

  for (const q of rawQueries) {
    let startLine = 1;
    let endLine = lines.length;
    let headerLabel = q;
    let target = null;

    const rangeMatch = q.match(/^(\d+)(?:[:-](\d+))?$/);
    if (rangeMatch) {
      const s = Number(rangeMatch[1]);
      const e = rangeMatch[2] ? Number(rangeMatch[2]) : s + 40;
      startLine = Math.max(1, s - safePad);
      endLine = Math.min(lines.length, Math.max(s, e) + safePad);
      headerLabel = `lines ${startLine}-${endLine}`;
    } else {
      target =
        symbols.find((s) => s.name === q) ||
        symbols.find((s) => s.name.toLowerCase() === q.toLowerCase()) ||
        symbols.find((s) => s.name.toLowerCase().includes(q.toLowerCase()));
      if (!target) {
        missing.push(q);
        continue;
      }
      startLine = Math.max(1, target.startLine - safePad);
      endLine = Math.min(lines.length, target.endLine + safePad);
      headerLabel = `${target.signature} [L${target.startLine}-L${target.endLine}]`;
      matchedTargets.push(target);
    }

    const dedupKey = `${startLine}:${endLine}`;
    if (seenKey.has(dedupKey)) continue;
    seenKey.add(dedupKey);

    const body = [];
    for (let ln = startLine; ln <= endLine; ln += 1) body.push(`L${ln}: ${lines[ln - 1]}`);
    blocks.push(`# ${base} :: ${headerLabel}\n${body.join('\n')}`);
  }

  if (blocks.length === 0) {
    const available = symbols.slice(0, 12).map((s) => `${s.name}(L${s.startLine})`).join(', ');
    return `# ${base} :: symbol "${missing.join(', ')}" not found. Available: ${available || 'none'}`;
  }

  // A cheap index of the rest of the file, so one call also answers "where else".
  const others = symbols.filter(
    (s) => !matchedTargets.some((t) => s.startLine === t.startLine && s.name === t.name)
  );
  let indexLine = '';
  if (others.length > 0) {
    const shown = others.slice(0, indexLimit).map((s) => `${s.name} L${s.startLine}-L${s.endLine}`);
    const rest = others.length - shown.length;
    indexLine = `\n# rest of ${base} (${lines.length}L): ${shown.join(' | ')}${rest > 0 ? ` | +${rest} more` : ''}`;
  }

  const missingNote =
    missing.length > 0
      ? `\n# not found in ${base}: ${missing.join(', ')}`
      : '';

  const output = `${blocks.join('\n\n')}${missingNote}${indexLine}`;
  if (recordTelemetry) recordSavings({ cmd: 'ctx', rawText: content, outText: output, stateDir });
  return output;
}
