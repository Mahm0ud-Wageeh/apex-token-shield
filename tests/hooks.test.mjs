import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateHookPayload, suggestShellRewrite } from '../hooks/ats-hook.mjs';

test('suggestShellRewrite rewrites simple noisy test and diff commands, never compound pipes', () => {
  assert.equal(suggestShellRewrite('git diff'), 'ats diff');
  assert.equal(suggestShellRewrite('git diff --staged'), 'ats diff --staged');
  assert.equal(suggestShellRewrite('npm test'), 'ats run "npm test"');
  assert.equal(suggestShellRewrite('pytest -q'), 'ats run "pytest -q"');
  assert.equal(suggestShellRewrite('cargo build'), 'ats run "cargo build"');

  // Never touch already-wrapped or compound shell pipelines
  assert.equal(suggestShellRewrite('ats run "npm test"'), null);
  assert.equal(suggestShellRewrite('npm test | grep FAIL'), null);
  assert.equal(suggestShellRewrite('git diff && echo done'), null);
  assert.equal(suggestShellRewrite('ls -la'), null);
});

test('evaluateHookPayload nudges on lockfiles and unbounded >150-line reads, and rewrites Bash in --rewrite mode', () => {
  const lockResp = evaluateHookPayload({
    tool_name: 'Read',
    tool_input: { file_path: 'package-lock.json' },
  });
  assert.match(lockResp.systemMessage, /lock\/generated file/i);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-hook-'));
  try {
    const bigFile = path.join(tmpDir, 'big.js');
    fs.writeFileSync(bigFile, 'export const x = "hello world padding text here";\n'.repeat(200), 'utf8');

    const unbounded = evaluateHookPayload({ tool_name: 'Read', tool_input: { file_path: bigFile } });
    assert.match(unbounded.systemMessage, />150L/);

    const bounded = evaluateHookPayload({
      tool_name: 'Read',
      tool_input: { file_path: bigFile, offset: 1, limit: 40 },
    });
    assert.equal(bounded, null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const advisory = evaluateHookPayload(
    { tool_name: 'Bash', tool_input: { command: 'npm test' } },
    { rewrite: false }
  );
  assert.match(advisory.systemMessage, /ats run "npm test"/);
  assert.equal(advisory.hookSpecificOutput, undefined);

  const rewritten = evaluateHookPayload(
    { tool_name: 'Bash', tool_input: { command: 'git diff --stat' } },
    { rewrite: true }
  );
  assert.equal(rewritten.hookSpecificOutput.updatedInput.command, 'ats diff --stat');
});
