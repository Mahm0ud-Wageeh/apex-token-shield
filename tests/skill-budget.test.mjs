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
  assert.match(rendered, /ctx/);
  assert.match(rendered, /\[eco\]/);
});

test('Kernel never tells an agent to outline and then slice (two calls where one would do)', () => {
  const rendered = kernelRaw().replaceAll('{{ATS_CMD}}', 'ats');
  assert.doesNotMatch(rendered, /ats outline|outline </i, 'The kernel must route reads through one ctx call');
  assert.match(rendered, /never outline-then-slice/i);
});

test('Progressive SKILL.md complies with agentskills.io SDO rules and states the one-call rule', () => {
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
  assert.match(body, /Rationalization/i);
  assert.match(body, /Red Flags/i);
  assert.match(body, /Substitute the call/i);
  assert.match(body, /ats ctx/);
  assert.ok(fs.existsSync(path.resolve('skills/using-token-shield/references/cli-playbook.md')));
  assert.ok(fs.existsSync(path.resolve('skills/using-token-shield/references/model-routing.md')));
  assert.ok(fs.existsSync(path.resolve('skills/using-token-shield/references/desktop-prompt-pack.md')));
});

test('Every advertised command exists in the CLI help text', () => {
  const help = fs.readFileSync(path.resolve('bin/ats.mjs'), 'utf8');
  for (const cmd of ['ctx', 'filter', 'doctor', 'cost', 'run', 'diff', 'map', 'handoff', 'audit', 'gain', 'vault', 'search', 'mcp']) {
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
