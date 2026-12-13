import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens } from '../src/tokens.mjs';

test('Always-On Micro-Kernel stays strictly under 145 tokens even after binary path interpolation', () => {
  const kernelRaw = fs.readFileSync(path.resolve('kernel/apex-kernel.md'), 'utf8');
  const rendered = kernelRaw.replaceAll('{{ATS_CMD}}', 'ats');
  const tokens = estimateTokens(rendered);
  assert.ok(tokens <= 145, `Kernel exceeded 145-token budget: got ${tokens} tokens`);
  assert.match(rendered, /outline/);
  assert.match(rendered, /\[eco\]/);
  assert.match(rendered, /\[max\]/);
});

test('Progressive SKILL.md complies with agentskills.io SDO rules and token budget', () => {
  const skillRaw = fs.readFileSync(path.resolve('skills/using-token-shield/SKILL.md'), 'utf8');
  const fmMatch = skillRaw.match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]+)$/);
  assert.ok(fmMatch, 'SKILL.md must have valid YAML frontmatter');

  const [, frontmatter, body] = fmMatch;
  assert.ok(frontmatter.length <= 1024, `Frontmatter exceeds 1024 chars: ${frontmatter.length}`);
  assert.match(frontmatter, /^name:\s*using-token-shield$/m);
  assert.match(frontmatter, /description:\s*Use when\b/);

  // Must not contain @path force-load links
  assert.doesNotMatch(body, /(?:^|\s)@[A-Za-z0-9_./-]+\.md\b/);

  const bodyWords = body.trim().split(/\s+/).length;
  assert.ok(bodyWords <= 360, `SKILL.md body should stay <=360 words for fast progressive loading, got ${bodyWords}`);
  assert.match(body, /Rationalization|Excuse/i);
  assert.match(body, /Red Flags/i);

  assert.ok(fs.existsSync(path.resolve('skills/using-token-shield/references/cli-playbook.md')));
});

test('All cross-agent workspace templates and non-destructive hook script exist', () => {
  for (const rel of [
    'templates/copilot-instructions.md',
    'templates/cursor-apex-shield.mdc',
    'templates/.windsurfrules',
    'templates/.clinerules',
    'hooks/ats-hook.mjs',
  ]) {
    assert.ok(fs.existsSync(path.resolve(rel)), `Missing template/hook: ${rel}`);
  }
});
