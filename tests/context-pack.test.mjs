import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contextPack } from '../src/context-pack.mjs';
import { estimateTokens } from '../src/tokens.mjs';
import { readLedger } from '../src/ledger.mjs';
import { handleMcpMessage } from '../src/mcp-server.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ats pack '));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'one #1.js');
  const content = [
    'function sum() {', '  return 1;', '}',
    'function same() {}', 'function same() {}',
    '// ' + 'ملف'.repeat(500),
  ].join('\r\n');
  fs.writeFileSync(file, content);
  return { root, file, content };
}

test('pack honors request priority, skips large blocks whole and admits later evidence', t => {
  const { root, file, content } = fixture(t);
  const refs = [file + '#1:6', file + '#sum', file + '#1:3'];
  const output = contextPack(refs, { budget: 180, stateDir: root });
  assert.match(output, /^#1 over budget L1-6/);
  assert.match(output, /#2 .*one #1.js L1-3\nL1: function sum/);
  assert.match(output, /L2:   return 1;\nL3: }/);
  assert.match(output, /#3 same as #2/);
  assert.doesNotMatch(output, /same\(\)|ملف/);
  assert.equal(readLedger(root).totalRawTokens, estimateTokens(content));
});

test('pack identifies ambiguous names, absent files, binary input and invalid ranges without guessing', t => {
  const { root, file } = fixture(t);
  const binary = path.join(root, 'bin');
  fs.writeFileSync(binary, Buffer.from([0, 1]));
  const refs = ['#su', '#same', '#6:2', '#0:1', '#1:40', '#SUM'].map(s => file + s);
  const output = contextPack([...refs, file + '.missing#x', binary + '#1:1'], { recordTelemetry: false });
  assert.deepEqual(output.split('\n'), ['#1 symbol not found', '#2 ambiguous symbol', '#3 invalid range',
    '#4 invalid range', '#5 invalid range', '#6 symbol not found', '#7 unreadable', '#8 skipped file']);
});

test('numbered results and final newline fit even a small mixed-language budget', t => {
  const { file } = fixture(t);
  const refs = Array.from({ length: 12 }, (_, i) => file + '#' + (i % 2 ? 'sum' : '6:6'));
  for (const budget of [128, 150, 220, 500, 880, 1200, 32000]) {
    const output = contextPack(refs, { budget, recordTelemetry: false });
    assert.ok(estimateTokens(output + '\n') <= budget);
    assert.equal(output.match(/^#\d+/gm).length, refs.length);
    if (budget === 32000) assert.ok(output.includes('ملف'.repeat(500)));
  }
});

test('pack rejects invalid requests and reports invalid MCP budgets', () => {
  for (const refs of [[], null, [false], ['x'], ['#fn'], ['a#'], Array(13).fill('a#b')]) {
    assert.throws(() => contextPack(refs), /file#/);
  }
  for (const budget of [0, -1, 127, 32001, 300.5, Infinity, '800']) {
    const message = handleMcpMessage({ id: 1, method: 'tools/call',
      params: { name: 'ats_pack', arguments: { refs: ['a#fn'], budget } } });
    assert.ok(message.result.isError);
    assert.match(message.result.content[0].text, /budget/);
  }
});

test('README two-file example works identically over CLI and stdio MCP', t => {
  const { root } = fixture(t);
  const refs = ['src/tokens.mjs#estimateTokens', 'src/cost.mjs#compareStrategies'];
  const options = { encoding: 'utf8', env: { ...process.env, APEX_TOKEN_SHIELD_HOME: root } };
  const command = spawnSync(process.execPath, ['bin/ats.mjs', 'pack', ...refs, '--budget', '500'], options);
  assert.equal(command.status, 0, command.stderr);
  assert.ok(estimateTokens(command.stdout) <= 500);
  assert.match(command.stdout, /function estimateTokens/);
  assert.match(command.stdout, /function compareStrategies/);
  const input = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'ats_pack', arguments: { refs, budget: 500 } } }) + '\n';
  const server = spawnSync(process.execPath, ['bin/ats.mjs', 'mcp'], { ...options, input, timeout: 10000 });
  assert.equal(server.status, 0, server.stderr);
  assert.equal(JSON.parse(server.stdout).result.content[0].text + '\n', command.stdout);
});

test('when either block fits alone the first requested block wins', () => {
  const refs = ['src/tokens.mjs#estimateTokens', 'src/cost.mjs#compareStrategies'];
  for (const order of [refs, refs.slice().reverse()]) {
    const result = contextPack(order, { budget: 320, recordTelemetry: false });
    assert.ok(result.startsWith('#1 ' + order[0].split('#')[0]));
    assert.match(result, /^#2 over budget/m);
    assert.ok(estimateTokens(result) <= 320);
  }
});
