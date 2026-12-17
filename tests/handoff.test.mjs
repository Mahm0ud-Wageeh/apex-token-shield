import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateHandoff } from '../src/handoff.mjs';
import { saveToVault } from '../src/ledger.mjs';

test('generateHandoff builds a compact <=280-token brief with git state, note, and latest vault error', () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-handoff-repo-'));
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-handoff-state-'));
  try {
    spawnSync('git', ['init'], { cwd: tmpRepo });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpRepo });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: tmpRepo });

    fs.writeFileSync(path.join(tmpRepo, 'app.js'), 'export const v = 1;\n', 'utf8');
    spawnSync('git', ['add', '.'], { cwd: tmpRepo });
    spawnSync('git', ['commit', '-m', 'init commit'], { cwd: tmpRepo });

    // Create source modification + lockfile modification
    fs.writeFileSync(path.join(tmpRepo, 'app.js'), 'export const v = 2;\n', 'utf8');
    fs.writeFileSync(path.join(tmpRepo, 'package-lock.json'), '{"lockfileVersion":3}\n', 'utf8');

    saveToVault({
      command: 'npm test',
      rawOutput: '✔ ok 1\n✖ FAIL auth check\nAssertionError: token expired\n',
      exitCode: 1,
      stateDir: tmpState,
    });

    const res = generateHandoff({
      cwd: tmpRepo,
      stateDir: tmpState,
      note: 'Finish token expiry fix',
      writeToFile: true,
    });

    assert.ok(res.tokens <= 280, `Expected compact handoff <=280 tokens, got ${res.tokens}`);
    assert.match(res.content, /Goal: Finish token expiry fix/);
    assert.match(res.content, /app\.js/);
    assert.match(res.content, /1 lock\/gen omitted/);
    assert.match(res.content, /AssertionError: token expired/);
    assert.ok(res.handoffPath && fs.existsSync(res.handoffPath));
    assert.ok(res.handoffPath.endsWith(path.join('.git', 'info', 'apex-handoff.md')));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});
