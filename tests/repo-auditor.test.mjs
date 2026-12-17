import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateRepoMap } from '../src/repo-map.mjs';
import { auditEnvironment, compressMarkdownRule, formatGainReport, doctorEnvironment } from '../src/auditor.mjs';

test('generateRepoMap writes <=60-line architectural map into .git/info/apex-map.md without polluting git working tree', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-map-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.git', 'info'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'demo-api', scripts: { build: 'tsc', test: 'node --test' }, dependencies: { fastify: '^5.0.0' } }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src', 'server.ts'),
      'export async function startServer(port: number) {\n  return port;\n}\n',
      'utf8'
    );

    const result = generateRepoMap(tmpDir, { recordTelemetry: false });
    assert.ok(result.mapPath.endsWith(path.join('.git', 'info', 'apex-map.md')));
    assert.ok(fs.existsSync(result.mapPath));
    const lineCount = result.content.split('\n').length;
    assert.ok(lineCount <= 60, `Expected <=60 lines, got ${lineCount}`);
    assert.match(result.content, /demo-api/);
    assert.match(result.content, /startServer/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('auditEnvironment detects bloated global rules, @file force-loads, and MCP server count', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-audit-home-'));
  try {
    fs.mkdirSync(path.join(fakeHome, '.gemini', 'config', 'rules'), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true });

    fs.writeFileSync(
      path.join(fakeHome, '.gemini', 'config', 'rules', 'heavy.md'),
      '# Rule\n' + 'Always enforce strict architectural boundaries.\n'.repeat(120),
      'utf8'
    );
    fs.writeFileSync(
      path.join(fakeHome, '.gemini', 'config', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { figma: {}, github: {}, firebase: {}, stripe: {} } }),
      'utf8'
    );
    fs.writeFileSync(path.join(fakeHome, '.claude', 'CLAUDE.md'), '@RTK.md\n', 'utf8');
    fs.writeFileSync(path.join(fakeHome, '.claude', 'RTK.md'), 'RTK proxy instructions\n'.repeat(20), 'utf8');

    const report = auditEnvironment({ homeDir: fakeHome, workspaceDir: fakeHome, stateDir: fakeHome });
    assert.ok(report.totalPerTurnTokens > 800);
    assert.equal(report.mcpServerCount, 4);
    assert.ok(report.warnings.some((w) => w.includes('@RTK.md')));
    assert.match(report.formatted, /Per-Turn Always-On Rule Tax/i);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('compressMarkdownRule preserves fenced code blocks and Arabic BiDi markers byte-for-byte while reducing bloat', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-compress-'));
  try {
    const codeFence = '```bash\nnpm run dev -- --host 0.0.0.0\n```';
    const bloated = [
      '# Global Guide',
      '',
      '',
      '---',
      '',
      'Please make sure that you always follow these very important instructions carefully without any exception:',
      '',
      '- ‏يجب استخدام علامات الترقيم العربية الأصيلة مثل ، و ؟ و ؛ دائماً.',
      '- In order to run the development server, execute the command below:',
      '',
      codeFence,
      '',
      '',
      '--------------------------------------------------------------------------------',
      '',
      'It is important to note that you should never delete production tables without explicit confirmation.',
      '',
    ].join('\n');

    const ruleFile = path.join(tmpDir, 'rule.md');
    fs.writeFileSync(ruleFile, bloated, 'utf8');

    const res = compressMarkdownRule(ruleFile, { writeChanges: true, backupDir: path.join(tmpDir, 'backups') });
    assert.ok(res.afterTokens < res.beforeTokens, `Expected compression: ${res.afterTokens} < ${res.beforeTokens}`);
    assert.ok(res.compressedContent.includes(codeFence), 'Fenced code block must remain byte-for-byte intact');
    assert.ok(res.compressedContent.includes('‏يجب استخدام علامات الترقيم العربية الأصيلة مثل ، و ؟ و ؛ دائماً.'));
    assert.ok(fs.existsSync(res.backupPath));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('bin/ats.mjs CLI executes outline, gain, and help cleanly with exit code 0', () => {
  const cliPath = path.resolve('bin/ats.mjs');
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-cli-state-'));
  try {
    const helpProc = spawnSync(process.execPath, [cliPath, 'help'], {
      encoding: 'utf8',
      env: { ...process.env, APEX_TOKEN_SHIELD_HOME: tmpState },
    });
    assert.equal(helpProc.status, 0);
    assert.match(helpProc.stdout, /Apex Token Shield/i);

    const outlineProc = spawnSync(process.execPath, [cliPath, 'outline', 'src/tokens.mjs'], {
      encoding: 'utf8',
      env: { ...process.env, APEX_TOKEN_SHIELD_HOME: tmpState },
    });
    assert.equal(outlineProc.status, 0);
    assert.match(outlineProc.stdout, /estimateTokens/);

    const gainProc = spawnSync(process.execPath, [cliPath, 'gain'], {
      encoding: 'utf8',
      env: { ...process.env, APEX_TOKEN_SHIELD_HOME: tmpState },
    });
    assert.equal(gainProc.status, 0);
    assert.match(gainProc.stdout, /outline/);

    const formatted = formatGainReport(tmpState);
    assert.match(formatted, /Apex Token Shield/);
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('doctorEnvironment measures ONLY the delimited shield block for kernel-budget and detects stale SKILL.md copies', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-doc-home-'));
  const fakeState = path.join(fakeHome, '.apex-token-shield');
  try {
    fs.mkdirSync(path.join(fakeHome, '.claude', 'skills', 'using-token-shield'), { recursive: true });
    fs.mkdirSync(path.join(fakeState, 'skills', 'using-token-shield'), { recursive: true });

    const bigUserRules = '# My Personal Rules\n' + 'Keep code modular and well tested.\n'.repeat(60);
    const shieldBlock = [
      '<!-- APEX-TOKEN-SHIELD:START -->',
      '## Apex Token Shield',
      'Read bounded in 1 call (`ats ctx`). Filter logs (`ats run`/`diff`). Tags: `[eco]`, `[max]`.',
      '<!-- APEX-TOKEN-SHIELD:END -->',
    ].join('\n');
    fs.writeFileSync(path.join(fakeHome, '.claude', 'CLAUDE.md'), `${bigUserRules}\n\n${shieldBlock}\n`, 'utf8');

    fs.writeFileSync(path.join(fakeState, 'skills', 'using-token-shield', 'SKILL.md'), 'canonical skill\n', 'utf8');
    fs.writeFileSync(path.join(fakeHome, '.claude', 'skills', 'using-token-shield', 'SKILL.md'), 'old stale skill\n', 'utf8');

    const rep = doctorEnvironment({ homeDir: fakeHome, workspaceDir: fakeHome, stateDir: fakeState });
    const budget = rep.checks.find((c) => c.id === 'kernel-budget');
    const sync = rep.checks.find((c) => c.id === 'skill-sync');

    assert.equal(budget.ok, true, `Shield block alone is tiny, should pass budget: ${budget.detail}`);
    assert.ok(rep.kernelTokens <= 70);
    assert.equal(sync.ok, false, 'Stale SKILL.md copy should be flagged by skill-sync');
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});
