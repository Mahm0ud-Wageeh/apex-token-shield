import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { handleMcpMessage, MCP_TOOLS } from '../src/mcp-server.mjs';

test('MCP server handles initialize, ping, and tools/list with all registered tools', () => {
  const init = handleMcpMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26' },
  });
  assert.equal(init.id, 1);
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'apex-token-shield');

  assert.equal(handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);

  const ping = handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'ping' });
  assert.deepEqual(ping.result, {});

  const listed = handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
  const names = listed.result.tools.map((t) => t.name);
  assert.deepEqual(names, [
    'ats_ctx',
    'ats_pack',
    'ats_search',
    'ats_diff',
    'ats_map',
    'ats_filter',
    'ats_vault',
    'ats_handoff',
    'ats_cost',
  ]);
  assert.equal(MCP_TOOLS.length, 9);
});

test('MCP tools/call executes ats_ctx, ats_filter, and returns structured errors safely', t => {
  const previous = process.env.APEX_TOKEN_SHIELD_HOME;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-mcp-state-'));
  process.env.APEX_TOKEN_SHIELD_HOME = dir;
  t.after(() => {
    if (previous == null) delete process.env.APEX_TOKEN_SHIELD_HOME;
    else process.env.APEX_TOKEN_SHIELD_HOME = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const ctxRes = handleMcpMessage({
    jsonrpc: '2.0',
    id: 10,
    method: 'tools/call',
    params: { name: 'ats_ctx', arguments: { path: 'src/tokens.mjs', target: 'estimateTokens' } },
  });
  assert.equal(ctxRes.result.isError, undefined);
  assert.match(ctxRes.result.content[0].text, /export function estimateTokens/);

  const filterRes = handleMcpMessage({
    jsonrpc: '2.0',
    id: 11,
    method: 'tools/call',
    params: {
      name: 'ats_filter',
      arguments: { text: '✔ pass 1\n✔ pass 2\n✖ fail here\nAssertionError: boom\n' },
    },
  });
  assert.match(filterRes.result.content[0].text, /Collapsed 2 passing/);
  assert.match(filterRes.result.content[0].text, /AssertionError: boom/);

  const vaultRes = handleMcpMessage({
    jsonrpc: '2.0',
    id: 111,
    method: 'tools/call',
    params: { name: 'ats_vault', arguments: { action: 'grep', pattern: 'boom' } },
  });
  assert.match(vaultRes.result.content[0].text, /AssertionError: boom/);

  const handoffRes = handleMcpMessage({
    jsonrpc: '2.0',
    id: 112,
    method: 'tools/call',
    params: { name: 'ats_handoff', arguments: { note: 'MCP handoff test' } },
  });
  assert.match(handoffRes.result.content[0].text, /Goal: MCP handoff test/);

  const errRes = handleMcpMessage({
    jsonrpc: '2.0',
    id: 12,
    method: 'tools/call',
    params: { name: 'ats_unknown', arguments: {} },
  });
  assert.equal(errRes.result.isError, true);
  assert.match(errRes.result.content[0].text, /Unknown tool/);
});

test('bin/ats.mjs mcp speaks newline-delimited JSON-RPC over stdio cleanly', () => {
  const cliPath = path.resolve('bin/ats.mjs');
  const input = [
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'ats_cost', arguments: { path: 'src/tokens.mjs', symbol: 'estimateTokens' } },
    }),
  ].join('\n') + '\n';

  const proc = spawnSync(process.execPath, [cliPath, 'mcp'], {
    input,
    encoding: 'utf8',
    timeout: 10000,
  });

  assert.equal(proc.status, 0, `stderr: ${proc.stderr}`);
  assert.equal(proc.stderr.trim(), '', 'MCP stdio server must not write noise to stderr');
  const lines = proc.stdout.trim().split(/\r?\n/).map((l) => JSON.parse(l));
  assert.equal(lines.length, 3);
  assert.equal(lines[0].result.serverInfo.name, 'apex-token-shield');
  assert.equal(lines[1].result.tools.length, MCP_TOOLS.length);
  assert.match(lines[2].result.content[0].text, /ats_cost :: tokens\.mjs/);
});
