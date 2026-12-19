import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { installApexShield, uninstallApexShield } from '../src/installer.mjs';
import { evaluateHookPayload, suggestShellRewrite } from '../hooks/ats-hook.mjs';
import { filterStream } from '../src/log-shield.mjs';
import { contextPack } from '../src/context-pack.mjs';
import { estimateTokens } from '../src/tokens.mjs';
import { searchCode } from '../src/code-intel.mjs';
import { handleMcpMessage } from '../src/mcp-server.mjs';

function sandbox(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ats تجربة '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function cli(home, args, input, script = 'bin/ats.mjs') {
  return spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, APEX_TOKEN_SHIELD_TEST_HOME: home, APEX_TOKEN_SHIELD_HOME: home },
    encoding: 'utf8', input, timeout: 15000,
  });
}

test('the selected agent bounds MCP and hook changes, including dry runs and reinstalls', t => {
  const homeDir = sandbox(t);
  for (const dir of ['.claude', '.codex', '.cursor']) fs.mkdirSync(path.join(homeDir, dir));
  const opts = { homeDir, scope: 'agents', agents: ['codex'], withHooks: true, withMcp: true };
  const preview = installApexShield({ ...opts, dryRun: true });
  assert.ok(preview.installedTargets.every(t => t.agent.startsWith('codex')));
  assert.deepEqual(fs.readdirSync(path.join(homeDir, '.codex')), []);
  assert.throws(() => installApexShield({ ...opts, agents: ['codex', 'typo'] }));
  assert.equal(fs.existsSync(path.join(homeDir, '.apex-token-shield')), false);
  installApexShield(opts);
  const file = path.join(homeDir, '.codex', 'hooks.json');
  const cfg = JSON.parse(fs.readFileSync(file));
  const custom = { type: 'command', command: 'node user-ats-hook.mjs' };
  cfg.hooks.PreToolUse[0].hooks.push(custom);
  fs.writeFileSync(file, JSON.stringify(cfg));
  installApexShield(opts);
  installApexShield({ ...opts, withHooks: false, withMcp: false });
  uninstallApexShield({ homeDir });
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).hooks.PreToolUse, [{ hooks: [custom] }]);
  for (const dir of ['.claude', '.cursor']) assert.deepEqual(fs.readdirSync(path.join(homeDir, dir)), []);
});

test('preview and install skip malformed and independently managed agent settings', t => {
  const homeDir = sandbox(t);
  const files = {
    '.codex/config.toml': '[mcp_servers."apex-token-shield"]\ncommand = "custom"\n',
    '.codex/hooks.json': '{"hooks":{"PreToolUse":"custom"}}',
    '.claude/settings.json': '{invalid',
    '.cursor/mcp.json': '{"mcpServers":{"apex-token-shield":{"command":"custom"}}}',
  };
  for (const [file, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(homeDir, file)), { recursive: true });
    fs.writeFileSync(path.join(homeDir, file), value);
  }
  for (const dryRun of [true, false]) {
    const result = installApexShield({ homeDir, dryRun, withHooks: true, withMcp: true });
    assert.equal(result.skipped.length, 4);
    assert.equal(result.installedTargets.some(t => ['hook', 'mcp'].includes(t.type)), false);
  }
  uninstallApexShield({ homeDir });
  for (const [file, value] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(homeDir, file), 'utf8'), value);
});

test('project install supports git worktrees and uninstall preserves custom skill files and backups', t => {
  const workspaceDir = sandbox(t);
  fs.writeFileSync(path.join(workspaceDir, '.git'), 'gitdir: /unavailable\n');
  fs.writeFileSync(path.join(workspaceDir, 'AGENTS.md'), 'my rules\n');
  const result = installApexShield({ scope: 'project', workspaceDir });
  const skill = path.join(workspaceDir, '.agents', 'skills', 'using-token-shield');
  fs.writeFileSync(path.join(skill, 'SKILL.md'), 'mine');
  fs.writeFileSync(path.join(skill, 'extra.txt'), 'mine');
  uninstallApexShield({ projectDir: workspaceDir });
  for (const file of ['SKILL.md', 'extra.txt']) assert.equal(fs.readFileSync(path.join(skill, file), 'utf8'), 'mine');
  assert.ok(fs.existsSync(result.backupRoot));
  assert.equal(fs.readFileSync(path.join(workspaceDir, 'AGENTS.md'), 'utf8'), 'my rules\n');
});

test('missing project values and uninstall previews never trigger global removal', t => {
  const home = sandbox(t);
  for (const flags of [['--uninstall', '--project'], ['--uninstall', '--dry-run'], ['--all', '--agent']]) {
    assert.notEqual(cli(home, flags, '', 'install.mjs').status, 0);
    assert.deepEqual(fs.readdirSync(home), []);
  }
});

test('hooks preserve shell syntax and never grant execution permission', () => {
  for (const cmd of ['npm test "$HOME"', 'npm test %TEMP%', 'git diff *.js', 'pytest test[1]', 'git diff HEAD~1', 'npm test && npm run build']) {
    assert.equal(suggestShellRewrite(cmd), null);
  }
  const response = evaluateHookPayload({tool_name:'Bash',tool_input:{command:'npm test'}}, {rewrite:true});
  assert.equal(response.hookSpecificOutput.permissionDecision, undefined);
});

test('log budgets account for giant lines, diagnostic position, exit code and vault notice', t => {
  const stateDir = sandbox(t);
  const input = 'س'.repeat(25000) + 'Error: broken build ' + '🚀'.repeat(20000);
  for (const budget of [128, 256, 1600, 32000]) {
    const { text } = filterStream(input, { stateDir, budget, exitCode: 7, vaultOnTruncate: true });
    assert.ok(estimateTokens(text + '\n') <= budget);
    assert.match(text, /Error: broken build/);
    assert.match(text, /Exit 7/);
    assert.match(text, /Vault: .*saved/);
    assert.equal(Buffer.from(text).toString(), text);
  }
});

test('private CLI and MCP filtering preserve the error without writing state', t => {
  const home = sandbox(t);
  const input = '✔ ok\n'.repeat(250) + 'not ok 251 - checkout\n' + 'info\n'.repeat(500);
  const res = cli(home, ['filter', '--private', '--budget', '128'], input);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /not ok 251/);
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
    name: 'ats_filter', arguments: { text: input, private: true, budget: 128 },
  }};
  const mcp = cli(home, ['mcp'], JSON.stringify(call) + '\n');
  assert.equal(JSON.parse(mcp.stdout).result.content[0].text + '\n', res.stdout);
  assert.deepEqual(fs.readdirSync(home), []);
  const failure = cli(home, ['run', 'node -e "console.log(123);process.exitCode=7"', '--private']);
  assert.equal(failure.status, 7, failure.stderr);
  assert.match(failure.stdout, /123/);
  assert.deepEqual(fs.readdirSync(home), []);
  const invalid = handleMcpMessage({ ...call, params: { name: 'ats_filter', arguments: { text: input, private: 'true' } } });
  assert.equal(invalid.result.isError, true);
});

test('a literal anchor selects one matching line with context, no double counting or silent guesses', t => {
  const root = sandbox(t);
  const file = path.join(root, 'notes #1.txt');
  fs.writeFileSync(file, 'top\nA\nB\nرسالة [1]\nA\nD\nend');
  const refs = ['~رسالة [1]', '3:4', '~A', '~absent'].map(s => file + '#' + s);
  const text = contextPack(refs, { stateDir: root, budget: 200 });
  assert.match(text, /L2-6/);
  assert.match(text, /#2 in #1 L3-4/);
  assert.match(text, /#3 ambiguous anchor/);
  assert.match(text, /#4 anchor not found/);
  assert.equal(text.split('رسالة').length, 2);
  assert.ok(estimateTokens(text + '\n') <= 200);
});

test('a search hit deep inside a generated line keeps the match in view', t => {
  const root = sandbox(t);
  const file = path.join(root, 'line.js');
  fs.writeFileSync(file, 'x'.repeat(3000) + 'deep_match');
  const output = searchCode('deep_match', file, { stateDir: root });
  assert.match(output, /-> .*deep_match/);
  assert.ok(output.length < 350);
});

test('reinstall and uninstall preserve user-owned rules byte for byte', t => {
  const workspaceDir = sandbox(t);
  const original = {
    'AGENTS.md': '   intro  \r\n\r\n\r\n\r\nMore  \r\n',
    'CLAUDE.md': 'no final newline',
    '.agents/rules/apex-token-shield.md': 'my rule',
    '.cursor/rules/apex-token-shield.mdc': 'custom instructions',
  };
  for (const [name, content] of Object.entries(original)) {
    const file = path.join(workspaceDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  for (const dryRun of [true, false, false]) {
    const result = installApexShield({ scope: 'project', workspaceDir, dryRun });
    assert.equal(result.skipped.length, 2);
  }
  uninstallApexShield({ projectDir: workspaceDir });
  for (const [name, content] of Object.entries(original)) {
    assert.equal(fs.readFileSync(path.join(workspaceDir, name), 'utf8'), content);
  }
});

test('MCP stays alive after malformed requests and ignores notifications without executing tools', t => {
  const root = sandbox(t);
  const messages = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: null },
    { jsonrpc: '2.0', method: 'tools/call', params: { name: 'ats_filter', arguments: { text: 'retry\nretry' } } },
    { jsonrpc: '2.0', id: 2, method: 'ping' },
  ];
  const result = cli(root, ['mcp'], messages.map(m => JSON.stringify(m)).join('\n') + '\n');
  assert.equal(result.status, 0);
  const replies = result.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(replies.length, 2);
  assert.equal(replies[0].error.code, -32602);
  assert.deepEqual(replies[1].result, {});
  assert.deepEqual(fs.readdirSync(root), []);
});

test('run validates its own budget before execution and can forward child options unchanged', t => {
  const root = sandbox(t);
  const forwarded = cli(root, ['run', '--private', '--', 'node -e "console.log(process.argv.slice(1))" -- --budget 42']);
  assert.equal(forwarded.status, 0, forwarded.stderr);
  assert.match(forwarded.stdout, /--budget.*42/);
  const invalid = cli(root, ['run', '--budget', '5', 'node -e "console.log(987654)"']);
  assert.notEqual(invalid.status, 0);
  assert.doesNotMatch(invalid.stdout, /987654/);
});

test('private session avoids ledger writes for source reads', t => {
  const root = sandbox(t);
  const proc = spawnSync(process.execPath, ['bin/ats.mjs', 'pack', 'package.json#1:3'], {
    encoding: 'utf8', env: { ...process.env, APEX_TOKEN_SHIELD_PRIVATE: '1', APEX_TOKEN_SHIELD_HOME: root },
  });
  assert.equal(proc.status, 0);
  assert.match(proc.stdout, /apex-token-shield/);
  assert.deepEqual(fs.readdirSync(root), []);
});
