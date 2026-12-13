import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installApexShield, uninstallApexShield, getInstallStatus } from '../src/installer.mjs';

test('installApexShield deploys across .gemini, .agents, .codex, .claude, and .copilot idempotently while preserving @RTK.md without trailing newline', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-inst-home-'));
  try {
    // Simulate user's exact real-world directories including @RTK.md with NO trailing newline
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config', 'rules'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.agents', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.codex'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.copilot'), { recursive: true });

    fs.writeFileSync(path.join(fakeHome, '.claude', 'CLAUDE.md'), '@RTK.md', 'utf8');
    fs.writeFileSync(path.join(fakeHome, '.codex', 'AGENTS.md'), '', 'utf8');

    // Run 1
    const res1 = installApexShield({ homeDir: fakeHome });
    assert.ok(res1.installedTargets.length >= 8);
    assert.ok(fs.existsSync(path.join(fakeHome, '.apex-token-shield', 'bin', 'ats.mjs')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.apex-token-shield', 'bin', 'ats.cmd')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'rules', 'apex-token-shield.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'skills', 'using-token-shield', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.agents', 'skills', 'using-token-shield', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.claude', 'skills', 'using-token-shield', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.codex', 'skills', 'using-token-shield', 'SKILL.md')));

    // Run 2 & 3 (Idempotency check — zero duplicate blocks!)
    installApexShield({ homeDir: fakeHome });
    installApexShield({ homeDir: fakeHome });

    const claudeMd = fs.readFileSync(path.join(fakeHome, '.claude', 'CLAUDE.md'), 'utf8');
    assert.ok(claudeMd.startsWith('@RTK.md\n'), `Expected @RTK.md on its own first line, got:\n${claudeMd}`);
    const markerMatches = claudeMd.match(/<!-- APEX-TOKEN-SHIELD:START -->/g) || [];
    assert.equal(markerMatches.length, 1, 'Expected exactly 1 delimited block after 3 runs');

    const status = getInstallStatus({ homeDir: fakeHome });
    assert.equal(status.engineInstalled, true);
    assert.ok(status.activeTargets.length >= 8);

    // Clean uninstall must leave @RTK.md completely intact!
    uninstallApexShield({ homeDir: fakeHome });
    const claudeAfterUninstall = fs.readFileSync(path.join(fakeHome, '.claude', 'CLAUDE.md'), 'utf8');
    assert.equal(claudeAfterUninstall.trim(), '@RTK.md');
    assert.equal(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'rules', 'apex-token-shield.md')), false);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('installApexShield --workspace deploys repository templates non-destructively', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-ws-home-'));
  const fakeWs = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-ws-repo-'));
  try {
    fs.mkdirSync(path.join(fakeWs, '.git', 'info'), { recursive: true });
    fs.mkdirSync(path.join(fakeWs, '.github'), { recursive: true });
    fs.writeFileSync(path.join(fakeWs, '.github', 'copilot-instructions.md'), '# Team Rules\nKeep commits atomic.\n', 'utf8');

    installApexShield({ homeDir: fakeHome, workspaceDir: fakeWs });

    const copilotWs = fs.readFileSync(path.join(fakeWs, '.github', 'copilot-instructions.md'), 'utf8');
    assert.match(copilotWs, /# Team Rules/);
    assert.match(copilotWs, /APEX-TOKEN-SHIELD:START/);
    assert.ok(fs.existsSync(path.join(fakeWs, '.cursor', 'rules', 'apex-token-shield.mdc')));
    assert.ok(fs.existsSync(path.join(fakeWs, '.windsurfrules')));
    assert.ok(fs.existsSync(path.join(fakeWs, '.clinerules')));
    assert.ok(fs.existsSync(path.join(fakeWs, '.git', 'info', 'apex-map.md')));
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
    fs.rmSync(fakeWs, { recursive: true, force: true });
  }
});
