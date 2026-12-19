import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens } from '../src/tokens.mjs';

const kernelRaw = () => fs.readFileSync(path.resolve('kernel/apex-kernel.md'), 'utf8');

test('Always-on kernel stays under 70 tokens even after binary path interpolation', () => {
  const rendered = kernelRaw().replaceAll('{{ATS_CMD}}', 'ats');
  const tokens = estimateTokens(rendered);
  assert.ok(tokens <= 70, `Kernel exceeded the 70-token budget: got ${tokens} tokens`);
  const local = kernelRaw().replaceAll('{{ATS_CMD}}', 'node ".agents/apex-token-shield/bin/ats.mjs"');
  for (const eol of ['\n', '\r\n']) {
    assert.ok(estimateTokens(local.replace(/\r?\n/g, eol)) <= 70, 'Project-relative CLI binding exceeds the budget');
  }
  for (const template of ['.clinerules', '.windsurfrules', 'copilot-instructions.md', 'cursor-apex-shield.mdc']) {
    const standalone = fs.readFileSync(path.resolve('templates', template), 'utf8');
    assert.ok(standalone.trim().replaceAll('\r\n', '\n').endsWith(rendered.trim().replaceAll('\r\n', '\n')), template + ' diverges from the installed kernel');
  }
  assert.match(rendered, /ctx/);
  assert.match(rendered, /\[eco\]/);
});

test('Kernel never tells an agent to outline and then slice (two calls where one would do)', () => {
  const rendered = kernelRaw().replaceAll('{{ATS_CMD}}', 'ats');
  assert.doesNotMatch(rendered, /ats outline|outline </i, 'The kernel must route reads through one ctx call');
  assert.match(rendered, /never outline-then-slice/i);
});

test('Skill stays concise and links to its bundled references', () => {
  const skillRaw = fs.readFileSync(path.resolve('skills/using-token-shield/SKILL.md'), 'utf8');
  const fmMatch = skillRaw.match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]+)$/);
  assert.ok(fmMatch, 'SKILL.md must have valid YAML frontmatter');

  const [, frontmatter, body] = fmMatch;
  assert.ok(frontmatter.length <= 1024, `Frontmatter exceeds 1024 chars: ${frontmatter.length}`);
  assert.match(frontmatter, /^name:\s*using-token-shield$/m);
  assert.match(frontmatter, /description:\s*Use when\b/);
  assert.doesNotMatch(body, /(?:^|\s)@[A-Za-z0-9_./-]+\.md\b/);

  const bodyWords = body.trim().split(/\s+/).length;
  assert.ok(bodyWords <= 420, `SKILL.md body should stay <=420 words, got ${bodyWords}`);
  const root = path.resolve('skills/using-token-shield');
  const links = Array.from(body.matchAll(/\]\(references\/([^)]+)\)/g), m => m[1]);
  assert.ok(links.length > 0);
  assert.deepEqual(links.sort(), fs.readdirSync(path.join(root, 'references')).sort());
});

test('Every advertised command exists in the CLI help text', () => {
  const help = fs.readFileSync(path.resolve('bin/ats.mjs'), 'utf8');
  for (const cmd of ['ctx', 'pack', 'filter', 'doctor', 'cost', 'run', 'diff', 'map', 'handoff', 'audit', 'gain', 'vault', 'search', 'mcp']) {
    assert.match(help, new RegExp(`case '${cmd}'`), `bin/ats.mjs is missing the "${cmd}" subcommand`);
  }
});

test('All cross-agent workspace templates and the hook script exist', () => {
  for (const rel of [
    'templates/copilot-instructions.md',
    'templates/cursor-apex-shield.mdc',
    'templates/.windsurfrules',
    'templates/.clinerules',
    'templates/desktop-custom-instructions.md',
    'assets/demo.svg',
    'benchmarks/real-api-proof.mjs',
    'benchmarks/real-api-proof.md',
    'hooks/ats-hook.mjs',
    'benchmarks/tokenizer-calibration.json',
  ]) {
    assert.ok(fs.existsSync(path.resolve(rel)), `Missing template/hook: ${rel}`);
  }
});
