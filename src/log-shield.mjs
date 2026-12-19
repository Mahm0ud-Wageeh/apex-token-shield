import { spawnSync } from 'node:child_process';
import { estimateTokens, isLockOrGeneratedFile } from './tokens.mjs';
import { recordSavings, saveToVault } from './ledger.mjs';

// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\u001b\[[0-9;?]*[A-Za-z]|\u001b\][^\u0007]*\u0007/g;

// v1 anchored a \b after every alternative, so the most common pass lines
// ("✔ some test name") never matched and were never collapsed.
const PASS_LINE_REGEX = /^\s*(?:✔|✓|PASS\b|ok\s+\d+\b|test\s+.*\.\.\.\s*ok\b)/i;
const ERROR_SIGNAL_REGEX = /(?:✖|✗|^\s*not ok\b|FAIL|ERROR|ERR_|Exception|Traceback|AssertionError|SyntaxError|TypeError|ReferenceError|panic:|fatal:|warning:|DeprecationWarning|^\s+at\s+\S+)/i;
const SUMMARY_LINE_REGEX = /^(?:\s*(?:ℹ|Tests?:|Test Suites?:|Suites?:|Ran \d+ tests|test result:|passed|failed|\d+ passing|\d+ failing))/i;

function normalizeRawLine(rawLine) {
  let cleaned = rawLine.replace(ANSI_REGEX, '');
  if (cleaned.includes('\r')) {
    const parts = cleaned.split('\r').filter(Boolean);
    cleaned = parts.length > 0 ? parts[parts.length - 1] : '';
  }
  return cleaned.trimEnd();
}

export function compressCommandOutput(rawOutput, { exitCode = 0, maxLines = 55 } = {}) {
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

  for (const line of cleanedLines) {
    if (PASS_LINE_REGEX.test(line)) {
      collapsedPasses += 1;
      continue;
    }

    const key = line.trim();
    if (dedupMap.has(key)) {
      dedupMap.get(key).count += 1;
    } else {
      const entry = { line, count: 1, isSignal: ERROR_SIGNAL_REGEX.test(line), isSummary: SUMMARY_LINE_REGEX.test(line) };
      dedupMap.set(key, entry);
      orderedEntries.push(entry);
    }
  }

  const formatted = orderedEntries.map((e) => (e.count > 1 ? `[x${e.count}] ${e.line}` : e.line));
  const limit = Math.max(1, Math.floor(Number(maxLines) || 55));
  const notes = [];
  if (collapsedPasses) notes.push('Collapsed ' + collapsedPasses + ' passing test/check lines.');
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
      !/^\s*(?:at\s|(?:Deprecation)?Warning:)/i.test(e.line) ? [i] : []);
    failures.forEach(add);
    orderedEntries.forEach((e, i) => { if (e.isSummary) add(i); });
    failures.forEach(i => { add(i + 1); add(i + 2); });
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
  recordTelemetry = true, budget = DEFAULT_LOG_BUDGET, privateMode = false } = {}) {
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
    stateDir, recordTelemetry, privateMode, vaultOnTruncate: true, source: 'run' });
  return { exitCode, output: result.text, rawLineCount: result.rawLineCount };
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

    for (let i = 1; i < lines.length; i += 1) {
      const ln = lines[i];
      if (ln.startsWith('+++') || ln.startsWith('---') || ln.startsWith('index ')) continue;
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
      const preview = hunkLines.slice(0, maxHunkLinesPerFile).join('\n');
      renderedBlocks.push(
        `## ${filePath} (+${added}/-${removed})\n${preview}\n  ... [${hunkLines.length - maxHunkLinesPerFile} more diff lines — use ats ctx "${filePath}" <symbol> for full context]`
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
  privateMode = false, source = 'filter' } = {}) {
  checkBudget(budget);
  const noStore = privateMode || process.env.APEX_TOKEN_SHIELD_PRIVATE === '1';
  const limit = Math.min(500, Math.max(1, Math.floor(Number(maxLines) || 45)));
  const compressed = compressCommandOutput(rawInput, { exitCode, maxLines: limit });
  const wasTruncated = compressed.wasTruncated || estimateTokens(compressed.text + '\n') > budget;
  let notice = '';
  if (!noStore && vaultOnTruncate && (wasTruncated || compressed.rawLineCount > limit)) {
    notice = vaultNotice(saveToVault({ command, rawOutput: rawInput, exitCode, stateDir }));
  }
  const text = fitLog(compressed.text, budget, exitCode, notice);
  if (recordTelemetry && !noStore) recordSavings({ cmd: source, rawText: rawInput, outText: text, stateDir });
  return { ...compressed, text, wasTruncated, outLineCount: text ? text.split('\n').length : 0 };
}
