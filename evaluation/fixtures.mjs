// Immutable input: the published 1.1.0 package, plus small reproducible stress cases.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function fixtures(dir, baseline, env) {
  const put = (f, body) => fs.writeFileSync(path.join(dir, f), body);
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  const git = (...args) => execFileSync('git', args, { cwd: dir, env, stdio: 'pipe' });
  const series = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('\n');
  fs.cpSync(path.join(baseline, 'src'), path.join(dir, 'src'), { recursive: true });
  const manifests = ['repomix', 'context-mode'].map((name) => {
    const file = name + '.json';
    fs.copyFileSync(path.join(baseline, '..', name, 'package.json'), path.join(dir, file));
    return file;
  });
  const files = ['src/tokens.mjs', 'src/cost.mjs'];
  const functions = ['estimateTokens', 'compareStrategies'];
  const bodies = files.map((file, i) => {
    const text = read(file);
    const start = text.indexOf('export function ' + functions[i] + '(');
    return text
      .slice(start, text.indexOf('\n}', start) + 2)
      .trim()
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  });
  const search = 'recordSavings';
  const matches = fs.readdirSync(path.join(dir, 'src')).flatMap((name) =>
    read('src/' + name)
      .split('\n')
      .flatMap((s, i) => (s.includes(search) ? [[name, i + 1]] : [])),
  );
  const pytest = [
    '================ test session starts ================',
    'collected 301 items',
    series(150, (i) => 'tests/test_orders.py::test_price[' + i + '] PASSED [ 33%]'),
    'tests/test_orders.py::test_checkout FAILED [ 50%]',
    series(150, (i) => 'tests/test_orders.py::test_vat[' + i + '] PASSED [ 73%]'),
    '================ FAILURES ================',
    '________________ test_checkout ________________',
    '>       assert order.total == 199',
    'E       assert 209 == 199',
    'tests/test_orders.py:87: AssertionError',
    '============== short test summary info ==============',
    'FAILED tests/test_orders.py::test_checkout - assert 209 == 199',
    '============== 1 failed, 300 passed in 2.31s ==============',
  ].join('\n');
  const tap =
    series(
      200,
      (i) =>
        '# Subtest: check ' +
        i +
        '\nok ' +
        (i + 1) +
        ' - check ' +
        i +
        '\n  ---\n  duration_ms: ' +
        (i + 1) +
        '.45\n  ...',
    ) +
    '\nnot ok 201 - checkout\n  ---\n  location: app/checkout.test.js:81:7\n  error: Payment total mismatch\n  expected: 199\n  actual: 209\n  ...\n1..201\n# tests 201\n# pass 200\n# fail 1\n';
  const log = series(
    260,
    (i) =>
      '2026-01-12T10:' +
      String(Math.floor(i / 60)).padStart(2, '0') +
      ':' +
      String(i % 60).padStart(2, '0') +
      'Z ' +
      (i === 123
        ? 'ERROR request 732 rejected E_CART_EMPTY'
        : i === 218
          ? 'WARN queue stalled E_RETRY_LATER'
          : 'INFO worker heartbeat'),
  );
  const ts =
    series(130, (i) => 'Building module ' + i) +
    '\n' +
    series(
      24,
      (i) => 'src/ui.ts(' + (20 + i) + ",8): error TS2322: Type 'string' is not assignable to type 'number'.",
    ) +
    "\nsrc/main.ts(7,12): error TS2304: Cannot find name 'config'.\nFound 25 errors in 2 files.";
  const logs = { pytest, tap, log, ts };
  for (const [id, body] of Object.entries(logs)) put(id + '.txt', body + '\n');
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  const lock = (v) =>
    JSON.stringify(
      { packages: Array.from({ length: 300 }, (_, i) => ({ name: 'pkg-' + i, version: v })) },
      null,
      2,
    );
  put('package-lock.json', lock('1.0.0'));
  put('policy.js', series(120, (i) => 'export const rule' + i + ' = ' + i + ';') + '\n');
  put('cart.js', 'export const tax = 0.15;\nexport const currency = "EGP";\n');
  git('add', 'package-lock.json', 'policy.js', 'cart.js');
  put('package-lock.json', lock('1.0.1'));
  put('cart.js', 'export const tax = 0.16;\nexport const currency = "EGP";\n');
  put('policy.js', series(120, (i) => 'export const rule' + i + ' = ' + (1000 + i) + ';') + '\n');
  return {
    files,
    functions,
    logs,
    search,
    matches,
    bodies,
    manifests,
    checks: {
      engines: manifests.map((name) => JSON.parse(read(name)).engines.node),
      diff: ['cart.js', 'package-lock.json', 'tax = 0.15', 'tax = 0.16'],
      wide: ['policy.js', 'rule0 = 1000', 'rule60 = 1060', 'rule119 = 1119'],
      pytest: ['test_checkout', '209 == 199', 'test_orders.py:87', '1 failed', '300 passed'],
      tap: [
        'not ok 201',
        'checkout.test.js:81',
        'Payment total mismatch',
        'expected: 199',
        'actual: 209',
        '# fail 1',
      ],
      log: ['E_CART_EMPTY', '732', 'E_RETRY_LATER'],
      ts: ['TS2322', 'src/ui.ts', 'TS2304', 'src/main.ts', 'config'],
    },
  };
}
