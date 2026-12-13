import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  installApexShield,
  uninstallApexShield,
  getInstallStatus,
  detectAvailableAgents,
} from '../src/installer.mjs';

test('Non-interactive agent invocation of install.mjs WITHOUT scope flags does NOT auto-install and prompts the AI agent to ask the user', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-prompt-home-'));
  try {
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config', 'rules'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });

    const installerPath = path.resolve('install.mjs');
    const proc = spawnSync(process.execPath, [installerPath], {
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: fakeHome,
        USERPROFILE: fakeHome,
        APEX_TOKEN_SHIELD_TEST_HOME: fakeHome,
      },
    });

    assert.equal(proc.status, 0);
    assert.match(proc.stdout, /SCOPE SELECTION REQUIRED/i);
    assert.match(proc.stdout, /--all/);
    assert.match(proc.stdout, /--agent/);
    assert.match(proc.stdout, /--project/);

    // Crucial: ZERO files installed without user's explicit scope choice!
    assert.equal(
      fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'rules', 'apex-token-shield.md')),
      false,
      'Must NOT install automatically before user selects scope'
    );
    assert.equal(
      fs.existsSync(path.join(fakeHome, '.claude', 'CLAUDE.md')),
      false,
      'Must NOT touch CLAUDE.md before user selects scope'
    );
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('scope="all" deploys across .gemini, .agents, .codex, .claude, and .copilot idempotently while preserving @RTK.md', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-inst-home-'));
  try {
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config', 'rules'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.agents', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.codex'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.copilot'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.config', 'opencode'), { recursive: true });

    fs.writeFileSync(path.join(fakeHome, '.claude', 'CLAUDE.md'), '@RTK.md', 'utf8');
    fs.writeFileSync(path.join(fakeHome, '.codex', 'AGENTS.md'), '', 'utf8');

    const detected = detectAvailableAgents(fakeHome);
    assert.ok(detected.installed.includes('antigravity'));
    assert.ok(detected.installed.includes('claude'));
    assert.ok(detected.installed.includes('codex'));
    assert.ok(detected.installed.includes('copilot'));
    assert.ok(detected.installed.includes('opencode'));

    const res1 = installApexShield({ homeDir: fakeHome, scope: 'all' });
    assert.ok(res1.installedTargets.length >= 8);
    assert.ok(fs.existsSync(path.join(fakeHome, '.apex-token-shield', 'bin', 'ats.mjs')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'rules', 'apex-token-shield.md')));

    // Idempotency across multiple runs
    installApexShield({ homeDir: fakeHome, scope: 'all' });
    installApexShield({ homeDir: fakeHome, scope: 'all' });

    const claudeMd = fs.readFileSync(path.join(fakeHome, '.claude', 'CLAUDE.md'), 'utf8');
    assert.ok(claudeMd.startsWith('@RTK.md\n'));
    assert.equal((claudeMd.match(/<!-- APEX-TOKEN-SHIELD:START -->/g) || []).length, 1);

    const status = getInstallStatus({ homeDir: fakeHome });
    assert.equal(status.engineInstalled, true);
    assert.ok(status.activeTargets.length >= 8);

    uninstallApexShield({ homeDir: fakeHome });
    const claudeAfterUninstall = fs.readFileSync(path.join(fakeHome, '.claude', 'CLAUDE.md'), 'utf8');
    assert.equal(claudeAfterUninstall.trim(), '@RTK.md');
    assert.equal(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'rules', 'apex-token-shield.md')), false);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('scope="agents" (--agent claude) installs ONLY into the chosen agent global folder without touching other tools', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-single-agent-'));
  try {
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config', 'rules'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.codex'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });

    installApexShield({ homeDir: fakeHome, scope: 'agents', agents: ['claude'] });

    assert.ok(fs.existsSync(path.join(fakeHome, '.claude', 'CLAUDE.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.claude', 'skills', 'using-token-shield', 'SKILL.md')));

    // Other agents MUST remain untouched!
    assert.equal(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'rules', 'apex-token-shield.md')), false);
    assert.equal(fs.existsSync(path.join(fakeHome, '.codex', 'AGENTS.md')), false);
    assert.equal(fs.existsSync(path.join(fakeHome, '.agents', 'skills', 'using-token-shield', 'SKILL.md')), false);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('scope="project" (--project <dir>) installs ONLY inside the target project directory without touching ANY global home folders', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-proj-home-'));
  const fakeProj = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-proj-dir-'));
  try {
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config', 'rules'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(fakeProj, '.git', 'info'), { recursive: true });
    fs.mkdirSync(path.join(fakeProj, '.github'), { recursive: true });
    fs.writeFileSync(path.join(fakeProj, '.github', 'copilot-instructions.md'), '# Team Rules\n', 'utf8');

    installApexShield({ homeDir: fakeHome, scope: 'project', workspaceDir: fakeProj });

    // Project directory receives self-contained engine, skill, rules, and map
    assert.ok(fs.existsSync(path.join(fakeProj, '.agents', 'apex-token-shield', 'bin', 'ats.mjs')));
    assert.ok(fs.existsSync(path.join(fakeProj, '.agents', 'skills', 'using-token-shield', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(fakeProj, '.agents', 'rules', 'apex-token-shield.md')));
    assert.ok(fs.existsSync(path.join(fakeProj, 'AGENTS.md')));
    assert.ok(fs.existsSync(path.join(fakeProj, 'CLAUDE.md')));
    assert.ok(fs.existsSync(path.join(fakeProj, '.cursor', 'rules', 'apex-token-shield.mdc')));
    assert.ok(fs.existsSync(path.join(fakeProj, '.windsurfrules')));
    assert.ok(fs.existsSync(path.join(fakeProj, '.clinerules')));
    assert.ok(fs.existsSync(path.join(fakeProj, '.git', 'info', 'apex-map.md')));
    const copilotWs = fs.readFileSync(path.join(fakeProj, '.github', 'copilot-instructions.md'), 'utf8');
    assert.match(copilotWs, /# Team Rules/);
    assert.match(copilotWs, /APEX-TOKEN-SHIELD:START/);

    // Global home folders MUST remain 100% untouched!
    assert.equal(fs.existsSync(path.join(fakeHome, '.apex-token-shield')), false);
    assert.equal(fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'rules', 'apex-token-shield.md')), false);
    assert.equal(fs.existsSync(path.join(fakeHome, '.claude', 'CLAUDE.md')), false);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
    fs.rmSync(fakeProj, { recursive: true, force: true });
  }
});
