#!/usr/bin/env node
/**
 * Lightweight lifecycle hook for agents supporting PreToolUse JSON stdin hooks
 * (Claude Code, Cursor, etc.). Never blocks legitimate tool execution.
 *
 * Modes:
 *   node hooks/ats-hook.mjs            -> advisory systemMessage nudges only
 *   node hooks/ats-hook.mjs --rewrite  -> also rewrites simple noisy Bash commands
 *                                         (e.g. `git diff`, `npm test`) via Claude Code
 *                                         hookSpecificOutput.updatedInput
 */
import fs from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { isLockOrGeneratedFile } from '../src/tokens.mjs';

const NOISY_RUN_PATTERNS = [
  /^(?:npm|pnpm|yarn|bun)\s+(?:test|run\s+(?:test|build|lint|typecheck|check))\b/i,
  /^(?:npx\s+)?(?:vitest|jest|mocha|playwright|tsc|eslint|biome)\b/i,
  /^(?:pytest|python\s+-m\s+pytest|python\s+-m\s+unittest|cargo\s+(?:test|build|clippy|check)|go\s+test|phpunit|php\s+artisan\s+test|composer\s+test)\b/i,
];

// Requoting shell syntax can alter arguments, expansion or control flow.
const SIMPLE_COMMAND = /^[a-zA-Z0-9_./:@=,+ -]+$/;

export function suggestShellRewrite(command) {
  const trimmed = String(command || '').trim();
  if (!trimmed) return null;
  if (/^(?:ats\b|node\s+["']?.*ats\.mjs\b)/i.test(trimmed)) return null;
  if (!SIMPLE_COMMAND.test(trimmed)) return null;

  if (/^git\s+diff(?:\s+.*)?$/i.test(trimmed)) {
    const rest = trimmed.replace(/^git\s+diff\s*/i, '').trim();
    return rest ? `ats diff ${rest}` : 'ats diff';
  }

  for (const re of NOISY_RUN_PATTERNS) {
    if (re.test(trimmed)) {
      return 'ats run "' + trimmed + '"';
    }
  }

  return null;
}

export function evaluateHookPayload(payload, { rewrite = false } = {}) {
  if (!payload || typeof payload !== 'object') return null;

  const toolName = String(payload.tool_name || payload.tool || '').toLowerCase();
  const toolInput = payload.tool_input || payload.input || {};

  // 1. File read checks (Read / read_file / view_file)
  const targetPath = toolInput.file_path || toolInput.Path || toolInput.path || '';
  if (targetPath && (!toolName || /read|view|file/.test(toolName))) {
    if (isLockOrGeneratedFile(targetPath)) {
      return {
        systemMessage: `[Apex Token Shield] "${targetPath}" is a lock/generated file. Prefer "ats diff" or targeted search over full-file reads.`,
      };
    }

    const hasWindow =
      toolInput.offset !== undefined ||
      toolInput.limit !== undefined ||
      toolInput.StartLine !== undefined ||
      toolInput.EndLine !== undefined ||
      toolInput.start_line !== undefined ||
      toolInput.end_line !== undefined;

    if (!hasWindow && fs.existsSync(targetPath)) {
      try {
        const stat = fs.statSync(targetPath);
        if (stat.isFile() && stat.size > 150) {
          const fd = fs.openSync(targetPath, 'r');
          const probe = Buffer.alloc(Math.min(65536, stat.size));
          let length;
          try { length = fs.readSync(fd, probe, 0, probe.length, 0); }
          finally { fs.closeSync(fd); }
          const bytes = probe.subarray(0, length);
          if (bytes.includes(0)) return null;
          let lines = 1;
          for (const byte of bytes) if (byte === 10 && ++lines > 150) break;
          if (lines > 150 || length < stat.size) {
            const reason = lines > 150 ? '>150L' : 'large file';
            return {
              systemMessage: '[Apex Token Shield] ' + reason + '. Prefer a bounded line range or ats ctx / MCP ats_ctx.',
            };
          }
        }
      } catch {
        // Ignore unreadable paths
      }
    }
  }

  // 2. Noisy shell command checks (Bash / run_command / shell)
  const command = toolInput.command || toolInput.CommandLine || toolInput.cmd || '';
  if (command && (!toolName || /bash|shell|command|terminal/.test(toolName))) {
    const rewritten = suggestShellRewrite(command);
    if (rewritten) {
      if (rewrite && toolInput.command !== undefined) {
        return {
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            updatedInput: { ...toolInput, command: rewritten },
          },
          systemMessage: `[Apex Token Shield] Rewrote noisy command -> ${rewritten}`,
        };
      }
      return {
        systemMessage: `[Apex Token Shield] Noisy command detected. Prefer: ${rewritten}`,
      };
    }
  }

  return null;
}

function runHook() {
  const rewrite = process.argv.includes('--rewrite');
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    process.exit(0);
  }
  if (!raw.trim()) process.exit(0);

  try {
    const payload = JSON.parse(raw);
    const response = evaluateHookPayload(payload, { rewrite });
    if (response) {
      process.stdout.write(JSON.stringify(response));
    }
  } catch {
    // Non-JSON hook payload; exit silently
  }
  process.exit(0);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runHook();
}
