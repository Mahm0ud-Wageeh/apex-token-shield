import { spawnSync } from 'node:child_process';
import { isLockOrGeneratedFile } from './tokens.mjs';
import { recordSavings, saveToVault } from './ledger.mjs';

// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\u001b\[[0-9;?]*[A-Za-z]|\u001b\][^\u0007]*\u0007/g;

// v1 anchored a \b after every alternative, so the most common pass lines
// ("✔ some test name") never matched and were never collapsed.
const PASS_LINE_REGEX = /^\s*(?:✔|✓|PASS\b|ok\s+\d+\b|test\s+.*\.\.\.\s*ok\b)/i;
const ERROR_SIGNAL_REGEX = /(?:✖|✗|FAIL|ERROR|ERR_|Exception|Traceback|AssertionError|SyntaxError|TypeError|ReferenceError|panic:|fatal:|warning:|DeprecationWarning|^\s+at\s+\S+)/i;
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
    if (PASS_LINE_REGEX.test(line) && !ERROR_SIGNAL_REGEX.test(line)) {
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
  const outLines = [];

  if (collapsedPasses > 0) {
    outLines.push(`[ats] Collapsed ${collapsedPasses} passing test/check lines.`);
  }

  if (formatted.length <= maxLines) {
    outLines.push(...formatted);
    return {
      text: outLines.join('\n'),
      wasTruncated: collapsedPasses > 0,
      rawLineCount: rawLines.length,
      outLineCount: outLines.length,
    };
  }

  // Prioritize error/warning signal blocks + surrounding context + summary tail
  const selectedIndices = new Set();
  const budget = Math.max(15, maxLines - 4);

  for (let i = 0; i < orderedEntries.length; i += 1) {
    if (selectedIndices.size >= budget) break;
    if (orderedEntries[i].isSignal || orderedEntries[i].isSummary) {
      selectedIndices.add(i);
      if (i + 1 < orderedEntries.length && selectedIndices.size < budget) selectedIndices.add(i + 1);
      if (i + 2 < orderedEntries.length && selectedIndices.size < budget) selectedIndices.add(i + 2);
    }
  }

  // Always retain first 3 and last 6 lines for start/end context
  for (let i = 0; i < Math.min(3, orderedEntries.length) && selectedIndices.size < budget; i += 1) {
    selectedIndices.add(i);
  }
  for (
    let i = Math.max(0, orderedEntries.length - 6);
    i < orderedEntries.length && selectedIndices.size < budget + 4;
    i += 1
  ) {
    selectedIndices.add(i);
  }

  const sorted = Array.from(selectedIndices).sort((a, b) => a - b);
  let prev = -1;
  for (const idx of sorted) {
    if (prev !== -1 && idx > prev + 1) {
      outLines.push(`  ... [${idx - prev - 1} routine lines omitted] ...`);
    }
    outLines.push(formatted[idx]);
    prev = idx;
  }

  if (exitCode !== 0 && !outLines.some((l) => l.includes(`exit=${exitCode}`))) {
    outLines.push(`[ats] Command exited with code ${exitCode}.`);
  }

  return {
    text: outLines.join('\n'),
    wasTruncated: true,
    rawLineCount: rawLines.length,
    outLineCount: outLines.length,
  };
}

export function runFiltered(commandString, { cwd = process.cwd(), maxLines = 55, stateDir, recordTelemetry = true } = {}) {
  if (!commandString || !commandString.trim()) {
    throw new Error('ats run requires a command to execute');
  }

  const proc = spawnSync(commandString, {
    cwd,
    shell: true,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', CI: '1' },
  });

  const exitCode = typeof proc.status === 'number' ? proc.status : 1;
  const rawCombined = [proc.stdout || '', proc.stderr || ''].filter(Boolean).join('\n');
  const compressed = compressCommandOutput(rawCombined, { exitCode, maxLines });

  let finalOutput = compressed.text;
  if (compressed.wasTruncated || compressed.rawLineCount > maxLines) {
    const meta = saveToVault({
      command: commandString,
      rawOutput: rawCombined,
      exitCode,
      stateDir,
    });
    finalOutput += `\n[Vault: full ${meta.totalLines}-line log saved (~${meta.totalTokens} tok) -> query with: ats vault grep <pattern> | ats vault tail 40]`;
  }

  if (recordTelemetry) {
    recordSavings({ cmd: 'run', rawText: rawCombined, outText: finalOutput, stateDir });
  }

  return {
    exitCode,
    output: finalOutput,
    rawLineCount: compressed.rawLineCount,
  };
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
  const proc = spawnSync('git', ['diff', '--no-color', ...gitArgs], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });

  if (proc.status !== 0 && proc.stderr) {
    return `[ats diff] git error: ${proc.stderr.trim()}`;
  }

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
export function filterStream(rawInput, { maxLines = 45, exitCode = 0, recordTelemetry = true, vaultOnTruncate = false, command = 'stdin', stateDir } = {}) {
  const compressed = compressCommandOutput(rawInput, { exitCode, maxLines });
  let text = compressed.text;
  if (vaultOnTruncate && (compressed.wasTruncated || compressed.rawLineCount > maxLines)) {
    const meta = saveToVault({ command, rawOutput: rawInput, exitCode, stateDir });
    text += `\n[Vault: full ${meta.totalLines}-line log saved (~${meta.totalTokens} tok) -> query with ats_vault or \`ats vault grep <pattern>\`]`;
  }
  if (recordTelemetry) {
    recordSavings({ cmd: 'filter', rawText: rawInput, outText: text, stateDir });
  }
  return { ...compressed, text };
}
