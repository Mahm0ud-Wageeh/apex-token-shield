// Run outside normal CI. See README.md for exact dependency versions.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fixtures } from './fixtures.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const work = path.resolve(process.argv[2]);
const rounds = Number(process.argv[3] || 5);
const requireTool = createRequire(path.join(work, 'package.json'));
const enc = requireTool('js-tiktoken').getEncoding('o200k_base');
const count = (text) => enc.encode(text, [], []).length;
const dep = (name) => path.join(work, 'node_modules', name);
const base = dep('apex-token-shield');
const rtk = process.env.RTK_EXE || path.join(work, 'rtk', process.platform === 'win32' ? 'rtk.exe' : 'rtk');
const temp = fs.mkdtempSync(path.join(work, 'case-'));
const cwd = path.join(temp, 'repo');
const home = path.join(temp, 'home');
for (const folder of [home, cwd]) fs.mkdirSync(folder);
const env = {
  PATH: process.env.PATH,
  HOME: home,
  USERPROFILE: home,
  APPDATA: home,
  LOCALAPPDATA: home,
  XDG_DATA_HOME: home,
  XDG_CONFIG_HOME: home,
  XDG_CACHE_HOME: home,
  APEX_TOKEN_SHIELD_HOME: home,
  CI: '1',
  NO_COLOR: '1',
  RTK_TELEMETRY_DISABLED: '1',
  DO_NOT_TRACK: '1',
  LANG: 'en_US.UTF-8',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'),
};
for (const k of ['SystemRoot', 'ComSpec', 'PATHEXT', 'TMP', 'TEMP', 'WINDIR', 'SHELL', 'PATH'])
  if (process.env[k]) env[k] = process.env[k];
const f = fixtures(cwd, base, env);
const node = process.execPath;
const tasks = [];
const cli = (id, tool, cmd, args, input = '', label = tool) =>
  tasks.push({
    id,
    tool,
    request: [label, ...args].join(' '),
    run() {
      const p = spawnSync(cmd[0], [...cmd.slice(1), ...args], {
        cwd,
        env,
        encoding: 'utf8',
        input,
        timeout: 30000,
        maxBuffer: 16 * 1024 * 1024,
      });
      if (p.error || p.status !== 0)
        throw new Error(tool + ' ' + id + ' ' + (p.error || p.stderr.slice(0, 400) || p.status));
      return p.stdout;
    },
  });
const servers = [];
async function server(command) {
  const proc = spawn(node, command, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  servers.push(proc);
  let id = 0,
    pending;
  let errors = '';
  proc.stderr.on('data', (s) => {
    errors = (errors + s).slice(-500);
  });
  proc.on('exit', (code) => pending?.reject(Error('MCP exited ' + code + ' ' + errors)));
  createInterface({ input: proc.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    if (msg.id === id && pending) {
      if (msg.error || msg.result?.isError) pending.reject(Error(JSON.stringify(msg).slice(0, 400)));
      else pending.resolve(msg.result);
    }
  });
  const send = (msg) => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  async function rpc(method, params) {
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        pending = { resolve, reject };
        timer = setTimeout(() => reject(Error('timeout ' + errors)), 20000);
        send({ id: ++id, method, params });
      });
    } finally {
      clearTimeout(timer);
      pending = null;
    }
  }
  await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'codex', version: '1' },
  });
  send({ method: 'notifications/initialized' });
  return async (params) => (await rpc('tools/call', params)).content.map((x) => x.text).join('\n');
}
function addMcp(id, tool, call, name, args) {
  const params = { name, arguments: args };
  tasks.push({ id, tool, request: JSON.stringify(params), run: () => call(params) });
}
function assess(id, out) {
  if (!out.trim()) throw Error('empty ' + id);
  const text = out.replace(/\x1b\[[0-9;]*m/g, '').replace(/\r/g, '');
  if (id === 'bodies') {
    const lines = text
      .split('\n')
      .map((l) => l.replace(/^\s*L?\d+[:| ]\s*/, '').trim())
      .filter(Boolean)
      .join('\n');
    return f.bodies.map((body) => lines.includes(body.join('\n')));
  }
  if (id === 'search')
    return f.matches.map(([file, line]) =>
      text.split('\n').some((s) => s.includes(file) && new RegExp('[:(]' + line + '\\b').test(s)),
    );
  return f.checks[id].map((item) => text.includes(item));
}
function registerCli() {
  for (const [tool, src] of [
    ['Apex110', base],
    ['Apex', root],
  ]) {
    const next = tool === 'Apex';
    const c = [node, path.join(src, 'bin/ats.mjs')];
    const add = (id, args, input) => cli(id, tool, c, args, input, 'ats');
    add('bodies', [
      'pack',
      ...f.files.map((x, i) => x + '#' + f.functions[i]),
      ...(next ? ['--compact'] : []),
    ]);
    add('engines', [
      'pack',
      ...f.manifests.map((x) => x + (next ? '#/engines/node' : '#engines')),
      ...(next ? ['--compact'] : []),
    ]);
    add('exports', ['ctx', f.files[0], ...(next ? ['--names'] : [])]);
    add('exports2', ['ctx', f.files[1], ...(next ? ['--names'] : [])]);
    add('search', ['search', f.search, 'src', ...(next ? ['--locations'] : [])]);
    add('diff', ['diff', '--', 'cart.js', 'package-lock.json']);
    add('wide', ['diff', '--', 'policy.js']);
    for (const [id, text] of Object.entries(f.logs))
      add(id, next ? ['filter', '--signals'] : ['filter'], text + '\n');
  }
  for (const [id, files] of [
    ['bodies', f.files],
    ['engines', f.manifests],
    ['exports', [f.files[0]]],
    ['exports2', [f.files[1]]],
  ]) {
    const flags =
      id === 'bodies'
        ? ['read']
        : id === 'engines'
          ? ['rg', '"node" *:']
          : ['rg', '-o', '--no-filename', '--replace', '$1', '^export function (\\w+)'];
    cli(id, 'RTK', [rtk], [...flags, ...files], '', 'rtk');
    const options = [
      '--stdout',
      '--style',
      'plain',
      '--no-file-summary',
      '--no-directory-structure',
      '--remove-empty-lines',
      '--include',
      files.join(','),
    ];
    if (id.startsWith('exports')) options.push('--compress');
    cli(id, 'Repomix', [node, dep('repomix/bin/repomix.cjs')], options, '', 'repomix');
  }
  cli(
    'bodies',
    'RTK+rg',
    [rtk],
    [
      'rg',
      '-U',
      '--no-filename',
      '-o',
      '(?s)^export function (estimateTokens|compareStrategies)\\(.*?\\n\\}',
      ...f.files,
    ],
    '',
    'rtk',
  );
  for (const id of ['log', 'tap'])
    cli(
      id,
      'RTK+rg',
      [rtk],
      ['rg', '-i', 'fail|error|warn|assert|not ok|actual:|expected:|location:|passed in'],
      f.logs[id] + '\n',
      'rtk',
    );
  cli('search', 'RTK', [rtk], ['rg', '-n', '-o', '--replace', '', f.search, 'src'], '', 'rtk');
  cli('diff', 'RTK', [rtk], ['git', 'diff', '--', 'cart.js', 'package-lock.json'], '', 'rtk');
  cli('wide', 'RTK', [rtk], ['git', 'diff', '--', 'policy.js'], '', 'rtk');
  for (const [id, text] of Object.entries(f.logs))
    cli(
      id,
      'RTK',
      [rtk],
      ['pytest', 'ts'].includes(id) ? ['pipe', '-f', id === 'ts' ? 'tsc' : 'pytest'] : ['log'],
      text + '\n',
      'rtk',
    );
}
async function registerMcp() {
  for (const [label, src] of [
    ['Apex110 MCP', base],
    ['Apex MCP', root],
  ]) {
    const next = label === 'Apex MCP';
    const call = await server([path.join(src, 'bin/ats.mjs'), 'mcp']);
    addMcp('bodies', label, call, 'ats_pack', {
      ...(next && { compact: true }),
      refs: f.files.map((x, i) => x + '#' + f.functions[i]),
    });
    addMcp('engines', label, call, 'ats_pack', {
      ...(next && { compact: true }),
      refs: f.manifests.map((x) => x + (next ? '#/engines/node' : '#engines')),
    });
    for (const [i, file] of f.files.entries())
      addMcp(i ? 'exports2' : 'exports', label, call, 'ats_ctx', {
        path: file,
        ...(next && { names: true }),
      });
    for (const [id, text] of Object.entries(f.logs))
      addMcp(
        id,
        label,
        call,
        'ats_filter',
        next ? { path: id + '.txt', signals: true } : { text: text + '\n', private: true },
      );
  }
  const call = await server([dep('context-mode/cli.mjs'), 'server', '--agent', 'codex']);
  const js = (id, code, file) =>
    addMcp(id, 'Context Mode', call, 'ctx_execute', { language: 'javascript', code, ...(file && { file }) });
  const read = "const read=p=>require('fs').readFileSync(p,'utf8');";
  js(
    'engines',
    read +
      "for(const p of ['repomix.json','context-mode.json'])console.log(p,JSON.parse(read(p)).engines.node)",
  );
  js(
    'bodies',
    read +
      "for(const [p,n] of [['src/tokens.mjs','estimateTokens'],['src/cost.mjs','compareStrategies']]){let s=read(p),i=s.indexOf('export function '+n+'(');console.log(s.slice(i,s.indexOf('\\n}',i)+2))}",
  );
  for (const [i, file] of f.files.entries())
    js(
      i ? 'exports2' : 'exports',
      read +
        "console.log([...read(process.env.CTX_FILE).matchAll(/^export function (\\w+)/gm)].map(m=>m[1]).join('\\n'))",
      file,
    );
  for (const id of Object.keys(f.logs)) {
    js(
      id,
      read +
        "console.log(read(process.env.CTX_FILE).split('\\n').filter(x=>/fail|error|warn|assert|not ok|actual:|expected:|location:|passed in/i.test(x)).join('\\n'))",
      id + '.txt',
    );
  }
}
try {
  registerCli();
  const exportsOf = (file) =>
    [...fs.readFileSync(path.join(cwd, file), 'utf8').matchAll(/^export function (\w+)/gm)].map((m) => m[1]);
  f.checks.exports = exportsOf(f.files[0]);
  f.checks.exports2 = exportsOf(f.files[1]);
  await registerMcp();
  const results = [];
  for (let round = 0; round <= rounds; round++) {
    // Rotate tool order within a task, one process or request at a time.
    const byTask = Map.groupBy(tasks, (t) => t.id);
    const order = [...byTask.keys()].sort().flatMap((id) => {
      const group = byTask.get(id);
      const start = round % group.length;
      return [...group.slice(start), ...group.slice(0, start)];
    });
    for (const task of order) {
      const { id, tool, request } = task;
      const start = performance.now();
      const output = await task.run();
      const elapsed = performance.now() - start;
      const checks = assess(id, output);
      if (!task.row) {
        task.row = {
          id,
          tool,
          pass: checks.filter(Boolean).length,
          total: checks.length,
          input: count(request),
          output: count(output),
          ms: [],
          samples: [],
        };
        results.push(task.row);
        fs.writeFileSync(path.join(temp, tool + '-' + id + '.txt'), output);
        console.log(id, tool, task.row.pass + '/' + checks.length, task.row.output);
      } else {
        if (task.row.pass !== checks.filter(Boolean).length)
          throw Error('Variable check score: ' + id + ' ' + tool);
        task.row.samples.push(count(output));
        task.row.ms.push(Math.round(elapsed * 10) / 10);
        if (task.row.pass !== checks.filter(Boolean).length || task.row.output !== count(output))
          console.warn('variable result', id, tool, round);
      }
    }
  }
  for (const row of results) {
    row.median = row.ms.slice().sort((a, b) => a - b)[Math.floor(rounds / 2)];
    row.output = row.samples.slice().sort((a, b) => a - b)[Math.floor(rounds / 2)] ?? row.output;
  }
  fs.writeFileSync(
    path.join(work, 'result.json'),
    JSON.stringify(
      { node: process.version, platform: process.platform, arch: process.arch, rounds, results },
      null,
      2,
    ),
  );
} finally {
  for (const p of servers) p.stdin.end();
  console.log('Fixtures and captures:', temp);
}
