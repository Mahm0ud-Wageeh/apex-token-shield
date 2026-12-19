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
    const cursor = fs.readFileSync(path.join(fakeProj, '.cursor', 'rules', 'apex-token-shield.mdc'), 'utf8');
    assert.ok(cursor.includes('node ".agents/apex-token-shield/bin/ats.mjs" ctx'));
    const skill = path.join('skills', 'using-token-shield');
    for (const rel of ['SKILL.md', ...fs.readdirSync(path.join(skill, 'references')).map(f => path.join('references', f))]) {
      assert.equal(fs.readFileSync(path.join(fakeProj, '.agents', skill, rel), 'utf8'),
        fs.readFileSync(path.join(skill, rel), 'utf8'));
    }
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

test('uninstallApexShield NEVER deletes the shim directory or sibling binaries, even with legacy directory manifests', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-shim-safe-'));
  try {
    const shimDir =
      process.platform === 'win32'
        ? path.join(fakeHome, 'AppData', 'Roaming', 'npm')
        : path.join(fakeHome, '.local', 'bin');
    fs.mkdirSync(shimDir, { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });

    const siblingBin = path.join(shimDir, 'other-tool.cmd');
    fs.writeFileSync(siblingBin, '@echo off\r\necho keep-me\r\n', 'utf8');

    const res = installApexShield({ homeDir: fakeHome, scope: 'agents', agents: ['claude'] });
    // instantShims must record exact files, never directories
    for (const entry of res.instantShims) {
      assert.equal(fs.statSync(entry).isFile(), true, `instantShim must be a file, not a dir: ${entry}`);
    }

    // Also test legacy-manifest safety by simulating a manifest that stored the dir path
    const manifestPath = path.join(fakeHome, '.apex-token-shield', 'install-manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.instantShims = [shimDir];
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    uninstallApexShield({ homeDir: fakeHome });

    assert.equal(fs.existsSync(shimDir), true, 'Shim directory MUST survive uninstall');
    assert.equal(fs.existsSync(siblingBin), true, 'Sibling binary inside shim directory MUST survive uninstall');
    assert.equal(fs.existsSync(path.join(shimDir, 'ats.cmd')), false, 'ats.cmd should be cleanly removed');
    assert.equal(fs.existsSync(path.join(shimDir, 'ats')), false, 'ats shim should be cleanly removed');
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('withMcp and withHooks register desktop MCP servers and Claude PreToolUse hooks and uninstall cleanly while preserving user entries', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-mcp-hook-'));
  try {
    fs.mkdirSync(path.join(fakeHome, '.cursor'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'antigravity'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.codex'), { recursive: true });

    fs.writeFileSync(
      path.join(fakeHome, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { existingServer: { command: 'echo', args: ['hi'] } } }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(fakeHome, '.claude', 'settings.json'),
      JSON.stringify({ theme: 'dark', hooks: { PreToolUse: [{ matcher: 'Write', hooks: [] }] } }, null, 2),
      'utf8'
    );
    fs.writeFileSync(
      path.join(fakeHome, '.codex', 'config.toml'),
      '[mcp_servers.playwright]\ncommand = "npx"\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(fakeHome, '.codex', 'hooks.json'),
      JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'echo keep' }] }] } }, null, 2),
      'utf8'
    );

    installApexShield({
      homeDir: fakeHome,
      scope: 'all',
      withMcp: true,
      withHooks: true,
    });

    const cursorMcp = JSON.parse(fs.readFileSync(path.join(fakeHome, '.cursor', 'mcp.json'), 'utf8'));
    assert.ok(cursorMcp.mcpServers.existingServer, 'Existing MCP server must be preserved');
    assert.equal(cursorMcp.mcpServers['apex-token-shield'].command, 'node');
    assert.equal(cursorMcp.mcpServers['apex-token-shield'].args[1], 'mcp');

    const agyMcp = JSON.parse(fs.readFileSync(path.join(fakeHome, '.gemini', 'antigravity', 'mcp_config.json'), 'utf8'));
    assert.ok(agyMcp.mcpServers['apex-token-shield']);

    const codexToml = fs.readFileSync(path.join(fakeHome, '.codex', 'config.toml'), 'utf8');
    assert.match(codexToml, /\[mcp_servers\.playwright\]/);
    assert.match(codexToml, /\[mcp_servers\.apex-token-shield\]/);

    const codexHooks = JSON.parse(fs.readFileSync(path.join(fakeHome, '.codex', 'hooks.json'), 'utf8'));
    assert.equal(codexHooks.hooks.PreToolUse.length, 2);

    const claudeSettings = JSON.parse(fs.readFileSync(path.join(fakeHome, '.claude', 'settings.json'), 'utf8'));
    assert.equal(claudeSettings.theme, 'dark');
    assert.equal(claudeSettings.hooks.PreToolUse.length, 2);

    uninstallApexShield({ homeDir: fakeHome });

    const cursorAfter = JSON.parse(fs.readFileSync(path.join(fakeHome, '.cursor', 'mcp.json'), 'utf8'));
    assert.ok(cursorAfter.mcpServers.existingServer);
    assert.equal(cursorAfter.mcpServers['apex-token-shield'], undefined);

    const codexTomlAfter = fs.readFileSync(path.join(fakeHome, '.codex', 'config.toml'), 'utf8');
    assert.match(codexTomlAfter, /\[mcp_servers\.playwright\]/);
    assert.doesNotMatch(codexTomlAfter, /apex-token-shield/);

    const codexHooksAfter = JSON.parse(fs.readFileSync(path.join(fakeHome, '.codex', 'hooks.json'), 'utf8'));
    assert.equal(codexHooksAfter.hooks.PreToolUse.length, 1);

    const claudeAfter = JSON.parse(fs.readFileSync(path.join(fakeHome, '.claude', 'settings.json'), 'utf8'));
    assert.equal(claudeAfter.theme, 'dark');
    assert.equal(claudeAfter.hooks.PreToolUse.length, 1);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('install and uninstall with a separate home leave the Windows APPDATA shims alone', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-isolate-'));
  const homeDir = path.join(root, 'test-home');
  const original = process.env.APPDATA;
  t.after(() => {
    if (original === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = original;
    fs.rmSync(root, { recursive: true, force: true });
  });
  process.env.APPDATA = path.join(root, 'real-profile');
  const npmDir = path.join(process.env.APPDATA, 'npm');
  fs.mkdirSync(npmDir, { recursive: true });
  const shims = ['ats', 'ats.cmd'].map(name => path.join(npmDir, name));
  const originalContents = 'apex-token-shield user-installed shim';
  for (const file of shims) fs.writeFileSync(file, originalContents);
  const res = installApexShield({ homeDir, scope: 'agents', agents: ['codex'] });
  assert.ok(res.instantShims.every(file => file.startsWith(homeDir + path.sep)));
  uninstallApexShield({ homeDir });
  for (const file of shims) assert.equal(fs.readFileSync(file, 'utf8'), originalContents);
});
