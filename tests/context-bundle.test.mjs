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
