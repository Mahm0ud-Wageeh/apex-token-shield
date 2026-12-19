import { spawnSync } from 'node:child_process';
import { estimateTokens, isLockOrGeneratedFile } from './tokens.mjs';
import { recordSavings, saveToVault } from './ledger.mjs';

// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\u001b\[[0-9;?]*[A-Za-z]|\u001b\][^\u0007]*\u0007/g;

// v1 anchored a \b after every alternative, so the most common pass lines
// ("✔ some test name") never matched and were never collapsed.
const PASS_LINE_REGEX = /^\s*(?:✔|✓|PASS\b|ok\s+\d+\b|test\s+.*\.\.\.\s*ok\b)/i;
const ERROR_SIGNAL_REGEX = /(?:✖|✗|^\s*not ok\b|FAIL|ERROR|ERR_|Exception|Traceback|AssertionError|SyntaxError|TypeError|ReferenceError|panic:|fatal:|\bWARN(?:ING)?\b|DeprecationWarning|^\s+at\s+\S+)/i;
const SUMMARY_LINE_REGEX = /^(?:\s*(?:ℹ|Tests?:|# (?:pass|fail|tests)\b|Found \d+ errors?\b|Test Suites?:|Suites?:|Ran \d+ tests|test result:|passed|failed|\d+ passing|\d+ failing))/i;

const PYTEST_PASS = /^.+\.py::.+\s+PASSED(?:\s+\[\s*\d+%\])?$/;
const ISO_INFO = /^(\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?)\s+((?:INFO|DEBUG|TRACE)\b.+)$/;
const TS_DIAGNOSTIC = /^(.+)\((\d+),(\d+)\): ((?:error|warning) TS\d+: .+)$/;

// Only merge adjacent compiler diagnostics when the message, path and column
// match and their line numbers are consecutive. A range preserves every location.
function compactDiagnostics(lines) {
  const result = [];
  let previous;
  for (const line of lines) {
    const match = line.includes(' TS') && line.match(TS_DIAGNOSTIC);
    if (!match) {
      result.push(line);
      previous = null;
      continue;
    }
    const [, file, row, column, message] = match;
    if (previous && previous.file === file && previous.column === column &&
        previous.message === message && previous.end + 1 === Number(row)) {
      previous.end++;
      result[result.length - 1] = file + '(' + previous.start + '-' + row + ',' + column + '): ' + message;
    } else {
      result.push(line);
      previous = { file, column, message, start: row, end: Number(row) };
    }
  }
  return result;
}

function normalizeRawLine(rawLine) {
  let cleaned = rawLine.replace(ANSI_REGEX, '');
  if (cleaned.includes('\r')) {
    const parts = cleaned.split('\r').filter(Boolean);
    cleaned = parts.length > 0 ? parts[parts.length - 1] : '';
  }
  return cleaned.trimEnd();
}

export function compressCommandOutput(rawOutput, { exitCode = 0, maxLines = 55, signals = false } = {}) {
  const normalizedText = String(rawOutput ?? '').replace(/\r\n/g, '\n');
  const rawLines = normalizedText.length === 0 ? [] : normalizedText.split('\n');

  const cleanedLines = [];
  for (const line of rawLines) {
    const clean = normalizeRawLine(line);
    if (clean.trim().length > 0) {
      cleanedLines.push(clean);
    }
  }

  // Collapse exact/near-duplicate consecutive or global noisy lines while preserving order
  let collapsedPasses = 0;
  const dedupMap = new Map();
  const orderedEntries = [];

  const diagnostics = compactDiagnostics(cleanedLines);
  for (let i = 0; i < diagnostics.length; i++) {
    const line = diagnostics[i];
    if (line.startsWith('# Subtest: ') && /^ok \d+ - /.test(diagnostics[i + 1] || '')) {
      continue;
    }
    if ((line.includes(' PASSED') && PYTEST_PASS.test(line)) || PASS_LINE_REGEX.test(line)) {
      // A successful TAP test may have a short timing-only YAML block.
      if (/^ok \d+/.test(line) && diagnostics[i+1]?.trim() === '---' &&
          /^\s*duration_ms: [\d.]+$/.test(diagnostics[i+2]) && diagnostics[i+3]?.trim() === '...') {
        i += 3;
      }
      collapsedPasses += 1;
      continue;
    }

    const timed = !ERROR_SIGNAL_REGEX.test(line) && line.match(ISO_INFO);
    const key = timed ? 'time\0' + timed[2] : line.trim();
    if (dedupMap.has(key)) {
      const existing = dedupMap.get(key);
      existing.count += 1;
      if (timed) existing.line = existing.first + '…' + timed[1] + ' ' + timed[2];
    } else {
      const entry = { line, first: timed?.[1], count: 1, isSignal: ERROR_SIGNAL_REGEX.test(line), isSummary: SUMMARY_LINE_REGEX.test(line) };
      dedupMap.set(key, entry);
      orderedEntries.push(entry);
    }
  }

  // Routine progress is only expendable when a diagnostic survived.
  const progress = line => line.length < 512 && /^\s*(?:Building|Compiling|Processing)\s+.+\s+\d+$/i.test(line);
  let progressCount = 0;
  if (orderedEntries.some(e => e.isSignal)) {
    for (const e of orderedEntries) {
      if (!e.isSignal && progress(e.line)) progressCount += 1;
    }
    if (progressCount >= 10) {
      let write = 0;
      for (const e of orderedEntries) {
        if (e.isSignal || !progress(e.line)) orderedEntries[write++] = e;
      }
      orderedEntries.length = write;
    }
  }
  // Optional diagnostic-only view. Retain the original view if no signal is recognized.
  const focus = signals && orderedEntries.some(e => e.isSignal);
  if (focus) {
    const evidence = /^\s*(?:[E>]\s+|(?:location|actual|expected|operator|code|cause|message):|Found \d+ errors?\b)/i;
    let write = 0;
    for (const entry of orderedEntries) {
      const line = entry.line.trim();
      if (/^=+\s*FAILURES\s*=+$/.test(line)) continue;
      if (entry.isSignal || evidence.test(line) || entry.isSummary) {
        if (/^=+.*=+$/.test(line)) entry.line = line.replace(/^=+\s*|\s*=+$/g, '');
        orderedEntries[write++] = entry;
      }
    }
    if (write) orderedEntries.length = write;
  }
  const formatted = orderedEntries.map((e) => (e.count > 1 ? `[x${e.count}] ${e.line}` : e.line));
  const limit = Math.max(1, Math.floor(Number(maxLines) || 55));
  const notes = [];
  if (focus) notes.push('Signals only.');
  if (!focus && progressCount >= 10) notes.push(progressCount + ' progress lines omitted.');
  if (!focus && collapsedPasses) notes.push('Collapsed ' + collapsedPasses + ' passing test/check lines.');
  if (exitCode !== 0) notes.push('Command exited with code ' + exitCode + '.');
  const overflow = formatted.length + Number(notes.length > 0) > limit;
  let shown = formatted;

  if (overflow) {
    const budget = Math.max(1, limit - 1);
    const selected = new Set();
    const add = i => {
      if (i >= 0 && i < formatted.length && selected.size < budget) selected.add(i);
    };
    // Reserve failures ahead of warnings, stack frames and routine progress.
    const failures = orderedEntries.flatMap((e, i) => e.isSignal && !e.isSummary &&
      !/^\s*(?:at\s|(?:\d{4}-\d\d-\d\d[T ][\d:.Z+-]+\s+)?(?:Deprecation)?Warn(?:ing)?\b)/i.test(e.line) ? [i] : []);
    failures.forEach(add);
    orderedEntries.forEach((e, i) => { if (e.isSummary) add(i); });
    failures.forEach(i => {
      for (let j = i + 1; j < Math.min(i + 10, orderedEntries.length); j++) {
        if (j > i + 2 && !/^\s+(?:location|expected|actual|operator|code|error):/i.test(orderedEntries[j].line)) break;
        add(j);
      }
    });
    orderedEntries.forEach((e, i) => { if (e.isSignal) add(i); });
    for (let i = formatted.length - 6; i < formatted.length; i++) add(i);
    for (let i = 0; i < Math.min(3, formatted.length); i++) add(i);
    const omitted = orderedEntries.filter((e, i) => e.isSignal && !selected.has(i)).length;
    notes.push((formatted.length - selected.size) + ' lines omitted (' + omitted + ' signals).');
    shown = [...selected].sort((a, b) => a - b).map(i => formatted[i]);
    if (limit === 1 && shown.length) notes.push(shown.shift());
  }

  const outLines = notes.length ? ['[ats] ' + notes.join(' '), ...shown] : shown;
  return {
    text: outLines.join('\n'),
    wasTruncated: overflow || collapsedPasses > 0 || formatted.length < cleanedLines.length,
    rawLineCount: rawLines.length,
    outLineCount: outLines.length,
  };
}

function vaultNotice(meta) {
  if (!meta.vaulted) return '\n[Vault: save failed. Check state directory permissions.]';
  return '\n[Vault: ' + meta.totalLines + ' lines saved. Query with ats_vault or ats vault grep <pattern>]';
}

const DEFAULT_LOG_BUDGET = 1600;

function checkBudget(budget) {
  if (!Number.isInteger(budget) || budget < 128 || budget > 32000) {
    throw new Error('budget must be an integer from 128 to 32000');
  }
}

// Apply a second bound after line selection. A single JSON diagnostic can be megabytes.
function fitLog(text, budget, exitCode, notice) {
  const fits = value => estimateTokens(value + notice + '\n') <= budget;
  if (fits(text)) return text + notice;
  const header = '[ats] Log shortened to fit budget.' + (exitCode ? ' Exit ' + exitCode + '.' : '');
  const lines = text.split('\n');
  const chosen = new Map();
  let remaining = budget - estimateTokens(header + notice + '\n');
  const render = () => [header, ...[...chosen.keys()].sort((a, b) => a - b).map(i => chosen.get(i))].join('\n');
  const priority = lines.map((line, index) => {
    const at = line.search(ERROR_SIGNAL_REGEX);
    const rank = at >= 0 && !/^\s*(?:at\s|(?:Deprecation)?Warning:|\[ats\])/i.test(line) ? 0 :
      SUMMARY_LINE_REGEX.test(line) ? 1 : at >= 0 ? 2 : 3;
    return { index, at, rank };
  }).sort((a, b) => a.rank - b.rank);
  for (const { index, at } of priority) {
    const line = lines[index];
    const cost = estimateTokens(line + '\n');
    if (cost <= remaining) {
      chosen.set(index, line);
      remaining -= cost;
      continue;
    }
    if (chosen.size) continue;
    // Keep the diagnostic itself even if it follows a giant prefix. Avoid splitting surrogate pairs.
    let width = Math.min(budget * 4, line.length);
    while (width >= 12) {
      let start = Math.max(0, Math.min(line.length - width, at - Math.floor(width / 4)));
      if (/[\uDC00-\uDFFF]/.test(line[start])) start++;
      const end = start + width;
      const fragment = line.slice(start, end).replace(/[\uD800-\uDBFF]$/, '');
      chosen.set(index, (start ? '…' : '') + fragment + (end < line.length ? '…' : ''));
      if (fits(render())) { remaining = budget - estimateTokens(render() + notice + '\n'); break; }
      chosen.delete(index);
      width = Math.floor(width * 0.75);
    }
  }
  return render() + notice;
}

export function runFiltered(commandString, { cwd = process.cwd(), maxLines = 55, stateDir,
  recordTelemetry = true, budget = DEFAULT_LOG_BUDGET, signals = false, privateMode = false } = {}) {
  checkBudget(budget);
  if (!commandString || !commandString.trim()) throw new Error('ats run requires a command to execute');
  const proc = spawnSync(commandString, {
    cwd, shell: true, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: '1', CI: '1' },
  });
  if (proc.error) throw proc.error;
  const exitCode = typeof proc.status === 'number' ? proc.status : 1;
  const rawCombined = [proc.stdout || '', proc.stderr || ''].filter(Boolean).join('\n');
  const result = filterStream(rawCombined, { command: commandString, exitCode, maxLines, budget,
    stateDir, recordTelemetry, privateMode, signals, vaultOnTruncate: true, source: 'run' });
  return { exitCode, output: result.text, rawLineCount: result.rawLineCount };
}

// Keep contiguous windows from both sides of a replacement, including late
// hunks. Mark every discontinuity so a preview cannot look like a valid patch.
function sampleDiff(lines, limit) {
  const groups = [[], [], []];
  lines.forEach((line, i) => groups[line.startsWith('+') ? 0 : line.startsWith('-') ? 1 : 2].push(i));
  const keep = new Set();
  const headers = groups[2].filter(i => lines[i].startsWith('@@'));
  const add = i => { if (i !== undefined && keep.size < limit) keep.add(i); };
  if (limit >= 3) add(headers[0]);
  for (let distance = 0; distance < lines.length && keep.size < limit; distance++) {
    for (const group of groups) {
      const mid = Math.floor(group.length / 2);
      add(group[distance]);
      add(group[group.length - 1 - distance]);
      add(group[mid + distance]);
      add(group[mid - distance]);
    }
  }
  const output = [];
  let skipped = 0;
  for (let i=0; i<lines.length; i++) {
    if (!keep.has(i)) { skipped++; continue; }
    if (skipped) output.push('… [' + skipped + ' skipped]');
    skipped = 0;
    output.push(lines[i]);
  }
  if (skipped) output.push('… [' + skipped + ' skipped]');
  return output.join('\n');
}

export function parseAndCompactDiff(rawDiff, { maxHunkLinesPerFile = 60 } = {}) {
  if (!rawDiff || !rawDiff.trim()) return '[ats diff] Working tree clean (0 changes).';

  const normalized = rawDiff.replace(/\r\n/g, '\n');
  const sections = normalized.split(/^diff --git /m).filter(Boolean);
  const summaries = [];
  const renderedBlocks = [];

  for (const sec of sections) {
    const lines = sec.split('\n');
    const header = lines[0] || '';
    const match = header.match(/a\/(.+?)\s+b\/(.+)$/);
    const filePath = match ? match[2].trim() : header.trim();

    let added = 0;
    let removed = 0;
    const hunkLines = [];
    let inHunk = false;

    for (let i = 1; i < lines.length; i += 1) {
      const ln = lines[i];
      if (ln.startsWith('@@')) inHunk = true;
      if (!inHunk && (ln.startsWith('+++') || ln.startsWith('---') || ln.startsWith('index '))) continue;
      if (ln.startsWith('+')) added += 1;
      else if (ln.startsWith('-')) removed += 1;
      hunkLines.push(ln);
    }

    summaries.push(`${filePath} (+${added}/-${removed})`);

    if (isLockOrGeneratedFile(filePath)) {
      renderedBlocks.push(`## ${filePath} (+${added}/-${removed}) [lockfile/generated diff suppressed]`);
      continue;
    }

    if (hunkLines.length > maxHunkLinesPerFile) {
      const preview = sampleDiff(hunkLines, maxHunkLinesPerFile);
      renderedBlocks.push(
        `## ${filePath} (+${added}/-${removed})\n${preview}\n  ... [${hunkLines.length - maxHunkLinesPerFile} diff lines omitted in total. Inspect the original diff before editing.]`
      );
    } else {
      renderedBlocks.push(`## ${filePath} (+${added}/-${removed})\n${hunkLines.join('\n')}`);
    }
  }

  return `# Diff Summary (${summaries.length} files): ${summaries.join(', ')}\n\n${renderedBlocks.join('\n\n')}`;
}

export function compactGitDiff(gitArgs = [], { cwd = process.cwd(), stateDir, recordTelemetry = true } = {}) {
  // The MCP diff tool is for inspection. Reject flags that write files or launch helpers.
  for (const arg of gitArgs) {
    if (arg === '--') break;
    if (/^--(?:out|ext|textc|no-index|exec|open-files)/i.test(arg)) throw new Error('Unsupported git diff option: ' + arg);
  }
  const proc = spawnSync('git', ['diff', '--no-color', '--no-ext-diff', '--no-textconv', ...gitArgs], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });

  if (proc.error) throw proc.error;
  if (proc.status !== 0) throw new Error('[ats diff] git error: ' + (proc.stderr?.trim() || 'exit ' + proc.status));

  const raw = proc.stdout || '';
  const compact = parseAndCompactDiff(raw);

  if (recordTelemetry && raw.length > 0) {
    recordSavings({ cmd: 'diff', rawText: raw, outText: compact, stateDir });
  }
  return compact;
}

/**
 * Filter stdin with the same compressor `ats run` uses.
 * This is the hook-free path: it works with any agent and any shell, because it
 * only needs a pipe — `npm test 2>&1 | ats filter`.
 */
export function filterStream(rawInput, { maxLines = 45, exitCode = 0, recordTelemetry = true,
  vaultOnTruncate = false, command = 'stdin', stateDir, budget = DEFAULT_LOG_BUDGET,
  privateMode = false, signals = false, source = 'filter' } = {}) {
  checkBudget(budget);
  const noStore = privateMode || process.env.APEX_TOKEN_SHIELD_PRIVATE === '1';
  const limit = Math.min(500, Math.max(1, Math.floor(Number(maxLines) || 45)));
  const compressed = compressCommandOutput(rawInput, { exitCode, maxLines: limit, signals });
  const wasTruncated = compressed.wasTruncated || estimateTokens(compressed.text + '\n') > budget;
  let notice = '';
  if (!noStore && vaultOnTruncate && (wasTruncated || compressed.rawLineCount > limit)) {
    notice = vaultNotice(saveToVault({ command, rawOutput: rawInput, exitCode, stateDir }));
  }
  const text = fitLog(compressed.text, budget, exitCode, notice);
  if (recordTelemetry && !noStore) recordSavings({ cmd: source, rawText: rawInput, outText: text, stateDir });
  return { ...compressed, text, wasTruncated, outLineCount: text ? text.split('\n').length : 0 };
}
