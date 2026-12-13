#!/usr/bin/env node
/**
 * Optional lightweight lifecycle hook for agents supporting PreToolUse / SessionStart JSON stdin hooks.
 * Never blocks legitimate tool execution; emits ultra-short nudges only when reading oversized lockfiles.
 */
import fs from 'node:fs';
import process from 'node:process';
import { isLockOrGeneratedFile } from '../src/tokens.mjs';

function runHook() {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    process.exit(0);
  }
  if (!raw.trim()) process.exit(0);

  try {
    const payload = JSON.parse(raw);
    const toolInput = payload.tool_input || payload.input || {};
    const targetPath = toolInput.file_path || toolInput.Path || toolInput.path || '';
    if (targetPath && isLockOrGeneratedFile(targetPath)) {
      const response = {
        systemMessage: `[Apex Token Shield] "${targetPath}" is a lock/generated file. Prefer "ats diff" or targeted grep over full-file reads.`,
      };
      process.stdout.write(JSON.stringify(response));
    }
  } catch {
    // Non-JSON hook payload; exit silently
  }
  process.exit(0);
}

runHook();
