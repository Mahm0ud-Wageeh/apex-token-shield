import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { compressCommandOutput, parseAndCompactDiff } from '../src/log-shield.mjs';

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-probe-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('../bin/ats.mjs', import.meta.url));
  const state = path.join(cwd, 'state');
  const run = (args, input = '') => execFileSync(process.execPath, [cli, ...args], {
    cwd, input, encoding: 'utf8', env: { ...process.env, APEX_TOKEN_SHIELD_HOME: state },
  }).trim();
  const rpc = calls => run(['mcp'], calls.map(([name, args], id) => JSON.stringify({
    jsonrpc: '2.0', id: id + 1, method: 'tools/call', params: { name, arguments: args },
  })).join('\n') + '\n').split('\n').map(s => JSON.parse(s)).sort((a,b) => a.id - b.id);
  return { run, rpc, state, put: (file, data) => fs.writeFileSync(path.join(cwd, file), data) };
}

test('log paths are private by default and limited to bounded local UTF-8 files', t => {
  const { put, rpc, state } = fixture(t);
  put('build.log', 'normal\nWARN café\nERROR تعذر\n');
  put('raw', Buffer.from([0, 1]));
  put('invalid', Buffer.from([255]));
  put('large', Buffer.alloc(5242881, 65));
  const calls = [{ path: 'build.log', signals: true }, { path: 'raw' }, { path: 'invalid' },
    { path: 'large' }, { path: '.' }, { path: '../missing' }, { path: 'build.log', text: 'x' }, {}];
  const [ok, ...bad] = rpc(calls.map(args => ['ats_filter', args]));
  const text = ok.result.content[0].text;
  assert.match(text, /WARN café\nERROR تعذر/);
  assert.doesNotMatch(text, /normal/);
  assert.equal(bad.length, calls.length - 1);
  for (const item of bad) assert.ok(item.error || item.result.isError);
  assert.match(JSON.stringify(bad[4]), /working directory/);
  assert.ok(!fs.existsSync(state) || !fs.readdirSync(state).length);
});

test('CLI and MCP can select names, exact locations and compact blocks', t => {
  const { run, rpc, put } = fixture(t);
  put('list.js', 'export function list() {\n  return "pear";\n}\n');
  const refs = ['list.js#1:3'];
  const calls = [['ats_ctx', { path: 'list.js', names: true }],
    ['ats_search', { pattern: 'pear', locations: true }], ['ats_pack', { refs, compact: true }]];
  const results = rpc(calls).map(msg => msg.result.content[0].text.trim());
  assert.equal(results[0], 'list');
  assert.match(results[1], /list.js:2$/);
  assert.match(results[2], /L1-3\nexport function list\(\) \{\n  return "pear";\n}/);
  assert.deepEqual(results, [run(['ctx','list.js','--names']),run(['search','pear','--locations']),
    run(['pack', ...refs, '--compact'])]);
});

test('JSON pointers preserve falsy scalars and reject inherited keys and partial values', t => {
  const { put, run } = fixture(t);
  put('conf.json', JSON.stringify({ 'a/b': { '~': [false, null, 0, 'a\nb'] }, big: 'x'.repeat(2000) }));
  put('broken.json', '{');
  const result = run(['pack', ...[0,1,2,3].map(i => 'conf.json#/a~1b/~0/'+i),
    'conf.json#/constructor','conf.json#/a~1b','conf.json#/big','broken.json#/x','--budget','128']);
  assert.match(result, /^#1 false\n#2 null\n#3 0\n#4 "a\\nb"\n#5 invalid/);
  assert.match(result, /#6 expected JSON.*\n#7 over budget\n#8 invalid JSON/);
});

test('timestamped warning floods leave space for an error', () => {
  const prefix = '2025-11-03T08:20:45Z ';
  const warnings = Array.from({length:90}, (_,i) => prefix+'WARN retry '+i);
  const { text } = compressCommandOutput([...warnings, prefix+'ERROR storage offline'].join('\n'), {maxLines:5});
  assert.match(text, /WARN retry/);
  assert.match(text, /ERROR storage offline/);
  const repeated = compressCommandOutput(prefix+'INFO waiting\n2025-11-03T08:20:47Z INFO waiting');
  assert.match(repeated.text, /x2.*45Z….*47Z INFO waiting/);
});

test('diagnostic ranges never bridge a gap, different column, message or path', () => {
  const input = ['a(1,2)','a(2,2)','a(4,2)','a(5,1)','b(6,1)','b(7,1)']
    .map((loc,i) => loc+': error TS123: '+(i === 5 ? 'other' : 'problem')).join('\n');
  const { text } = compressCommandOutput(input);
  assert.equal(text, input.replace('a(1,2): error TS123: problem\na(2,2)', 'a(1-2,2)'));
});

test('signals keep failed assertions and fall back when diagnostics are unknown', () => {
  const filter = s => compressCommandOutput(s, {signals:true}).text;
  assert.equal(filter('alpha\nbeta'), 'alpha\nbeta');
  const text = filter('# Subtest: fine\nok 1 - fine\n  ---\n  duration_ms: 2\n  ...\na.py::test_x PASSED\nnot ok 2 - bad\n  actual: true\n  expected: false\na.py::test_y FAILED');
  assert.match(text, /not ok 2 - bad\n  actual: true\n  expected: false\na.py::test_y FAILED/);
  assert.doesNotMatch(text, /fine|duration|test_x/);
});

test('sample both sides of a replacement and flag gaps', () => {
  const lines = sign => Array.from({ length: 100 }, (_, i) => sign + 'row' + i);
  const text = parseAndCompactDiff(['diff --git a/a b/a','--- a/a','+++ b/a','@@ -1,100 +1,100 @@',
    ...lines('-'), ...lines('+')].join('\n'), {maxHunkLinesPerFile:15});
  for (const sign of ['-', '+']) for (const i of [0,50,99]) assert.ok(text.includes(sign+'row'+i));
  assert.match(text, /skipped/);
  assert.match(text, /\(\+100\/-100\)/);
});
