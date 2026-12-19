// Run via npm run smoke:package. Exercise the real npm tarball without a registry
// connection, lifecycle scripts, global changes or access to the user's agent files.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ats release '));
const env = { ...process.env, APEX_TOKEN_SHIELD_TEST_HOME: path.join(root, 'home'),
  APEX_TOKEN_SHIELD_HOME: path.join(root, 'state') };
const run = (args, options = {}) => execFileSync(process.execPath, args,
  { encoding: 'utf8', env, timeout: 60000, ...options });
const npm = (...args) => run([process.env.npm_execpath, ...args, '--offline', '--ignore-scripts', '--no-audit', '--no-fund']);
try {
  const [pack] = JSON.parse(npm('pack', '--json', '--pack-destination', root));
  const version = JSON.parse(fs.readFileSync('package.json')).version;
  assert.equal(pack.version, version);
  for (const asset of ['templates/.clinerules', 'templates/.windsurfrules', 'hooks/ats-hook.mjs',
    'skills/using-token-shield/SKILL.md', 'src/context-pack.mjs', 'README.ar.md']) {
    assert.ok(pack.files.some(f => f.path === asset), 'Missing ' + asset);
  }
  npm('install', '--prefix', root, path.join(root, pack.filename));
  const base = path.join(root, 'node_modules', 'apex-token-shield');
  const cli = path.join(base, 'bin', 'ats.mjs');
  assert.ok(run([cli, '--version']).includes(version));
  const project = path.join(root, 'مثال project');
  fs.mkdirSync(project);
  const installer = path.join(base, 'install.mjs');
  run([installer, '--project', project, '--dry-run']);
  assert.deepEqual(fs.readdirSync(project), []);
  run([installer, '--project', project]);
  const local = path.join(project, '.agents', 'apex-token-shield', 'bin', 'ats.mjs');
  const refs = ['.agents/apex-token-shield/package.json#1:3'];
  const text = run([local, 'pack', ...refs], { cwd: project });
  assert.ok(text.includes(version));
  const input = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'ats_pack', arguments: { refs } } }) + '\n';
  const mcp = JSON.parse(run([local, 'mcp'], { cwd: project, input }));
  assert.equal(mcp.result.content[0].text, text.trimEnd());
  assert.equal(fs.existsSync(env.APEX_TOKEN_SHIELD_TEST_HOME), false);
  console.log('Verified npm tarball ' + version + ', isolated project installation, CLI and MCP.');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
