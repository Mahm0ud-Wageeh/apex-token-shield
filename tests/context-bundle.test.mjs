import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contextBundle } from '../src/code-intel.mjs';
import { filterStream } from '../src/log-shield.mjs';
import { estimateTokens } from '../src/tokens.mjs';

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-ctx-'));
  const file = path.join(dir, 'service.mjs');
  const body = [
    'export function alpha(x) {',
    '  return x + 1;',
    '}',
    '',
    'export function beta(x) {',
    '  return x * 2;',
    '}',
    '',
    'export function gamma(x) {',
    '  return x - 1;',
    '}',
  ].join('\n');
  fs.writeFileSync(file, body, 'utf8');
  return { dir, file };
}

test('ctx with a symbol returns that block, one call, plus an index of the rest', () => {
  const { file } = fixture();
  const out = contextBundle(file, 'beta', { recordTelemetry: false });
  assert.match(out, /function beta/);
  assert.match(out, /return x \* 2;/);
  assert.doesNotMatch(out, /return x \+ 1;/);
  assert.match(out, /rest of service\.mjs/);
  assert.match(out, /alpha/);
  assert.match(out, /gamma/);
});

test('ctx without a symbol returns a digest, not the whole file', () => {
  const { file } = fixture();
  const out = contextBundle(file, null, { recordTelemetry: false });
  assert.match(out, /symbols/);
  assert.match(out, /alpha/);
  assert.ok(estimateTokens(out) < estimateTokens(fs.readFileSync(file, 'utf8')) + 5);
});

test('ctx with a range honours the window', () => {
  const { file } = fixture();
  const out = contextBundle(file, '2:3', { pad: 0, recordTelemetry: false });
  assert.match(out, /L2:/);
  assert.match(out, /L3:/);
  assert.doesNotMatch(out, /L5:/);
});

test('ctx reports available symbols instead of dumping the file when a name is missing', () => {
  const { file } = fixture();
  const out = contextBundle(file, 'nonexistent', { recordTelemetry: false });
  assert.match(out, /not found/);
  assert.match(out, /alpha/);
  assert.ok(out.split('\n').length < 4);
});

test('filter compresses stdin noise and keeps the failure', () => {
  const raw = ['✔ case 1', '✔ case 2', '✖ settleInvoice failed', 'AssertionError: expected 0'].join('\n');
  const res = filterStream(raw, { recordTelemetry: false });
  assert.match(res.text, /settleInvoice failed/);
  assert.match(res.text, /AssertionError/);
  assert.match(res.text, /Collapsed 2 passing/);
});

test('ctx supports comma-separated multi-symbol reads in ONE call', () => {
  const { dir, file } = fixture();
  try {
    const out = contextBundle(file, 'alpha,gamma', { pad: 0, recordTelemetry: false });
    assert.match(out, /return x \+ 1;/);
    assert.match(out, /return x - 1;/);
    assert.doesNotMatch(out, /return x \* 2;/);
    assert.match(out, /rest of service\.mjs.*beta/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ctx parses JSON, YAML, SQL, CSS, and Vue files structurally', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-langs-'));
  try {
    const jsonFile = path.join(dir, 'config.json');
    fs.writeFileSync(
      jsonFile,
      '{\n  "name": "demo",\n  "mcpServers": {\n    "ats": { "command": "node" }\n  },\n  "scripts": {\n    "test": "node --test"\n  }\n}\n',
      'utf8'
    );
    const jsonOut = contextBundle(jsonFile, 'mcpServers', { pad: 0, recordTelemetry: false });
    assert.match(jsonOut, /"ats"/);
    assert.doesNotMatch(jsonOut, /"test": "node --test"/);

    const yamlFile = path.join(dir, 'ci.yml');
    fs.writeFileSync(
      yamlFile,
      'name: CI\non:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest\n',
      'utf8'
    );
    const yamlOut = contextBundle(yamlFile, 'jobs', { pad: 0, recordTelemetry: false });
    assert.match(yamlOut, /ubuntu-latest/);
    assert.doesNotMatch(yamlOut, /branches: \[main\]/);

    const sqlFile = path.join(dir, 'schema.sql');
    fs.writeFileSync(
      sqlFile,
      'CREATE TABLE users (\n  id INT PRIMARY KEY\n);\n\nCREATE TABLE orders (\n  id INT PRIMARY KEY,\n  user_id INT\n);\n',
      'utf8'
    );
    const sqlOut = contextBundle(sqlFile, 'orders', { pad: 0, recordTelemetry: false });
    assert.match(sqlOut, /user_id INT/);
    assert.match(sqlOut, /rest of schema\.sql.*users/);

    const cssFile = path.join(dir, 'app.css');
    fs.writeFileSync(
      cssFile,
      ':root {\n  --brand: #0B6E5C;\n}\n\n.card {\n  padding: 16px;\n}\n',
      'utf8'
    );
    const cssOut = contextBundle(cssFile, '.card', { pad: 0, recordTelemetry: false });
    assert.match(cssOut, /padding: 16px/);
    assert.doesNotMatch(cssOut, /--brand/);

    const vueFile = path.join(dir, 'App.vue');
    fs.writeFileSync(
      vueFile,
      '<template>\n  <div>Hello</div>\n</template>\n<script setup>\nfunction greet() {\n  return "hi";\n}\n</script>\n<style scoped>\n.x { color: red; }\n</style>\n',
      'utf8'
    );
    const vueOut = contextBundle(vueFile, 'greet', { pad: 0, recordTelemetry: false });
    assert.match(vueOut, /return "hi";/);
    assert.doesNotMatch(vueOut, /color: red/);

    const binFile = path.join(dir, 'image.bin');
    fs.writeFileSync(binFile, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x01]));
    const binOut = contextBundle(binFile, null, { recordTelemetry: false });
    assert.match(binOut, /Skipped binary file/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
