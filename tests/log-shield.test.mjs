import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compressCommandOutput, runFiltered, parseAndCompactDiff, filterStream } from '../src/log-shield.mjs';
import { queryVault } from '../src/ledger.mjs';

test('compressCommandOutput strips ANSI codes, deduplicates warnings, collapses passing tests, and keeps all failures', () => {
  const noisyLines = [
    '\u001b[32mDownloading packages... 10%\rDownloading packages... 100%\u001b[0m',
  ];
  for (let i = 1; i <= 120; i += 1) {
    noisyLines.push(`✔ test case #${i} passed (2ms)`);
  }
  for (let i = 0; i < 30; i += 1) {
    noisyLines.push('DeprecationWarning: Experimental feature XYZ is enabled');
  }
  noisyLines.push('✖ payment signature rejects negative cents');
  noisyLines.push('  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal');
  noisyLines.push('      at BillingEngine.processPayment (src/billing.ts:19:13)');
  noisyLines.push('ℹ pass 120');
  noisyLines.push('ℹ fail 1');

  const raw = noisyLines.join('\n');
  const compressed = compressCommandOutput(raw, { exitCode: 1, maxLines: 45 });

  assert.ok(compressed.text.length < raw.length * 0.35, 'Expected >=65% compression on noisy test log');
  assert.doesNotMatch(compressed.text, /\u001b\[/);
  assert.match(compressed.text, /\[x30\].*DeprecationWarning/);
  assert.match(compressed.text, /payment signature rejects negative cents/);
  assert.match(compressed.text, /src\/billing\.ts:19:13/);
});

test('runFiltered preserves non-zero exitCode and writes raw logs to Overflow Vault when truncated', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-run-'));
  try {
    const scriptPath = path.join(tmpDir, 'noisy build.mjs'); // Note: space in path tests Windows quoting!
    fs.writeFileSync(
      scriptPath,
      [
        'for (let i = 1; i <= 90; i++) console.log(`PASS suite_${i}`);',
        'console.error("ERROR: Missing env DATABASE_URL at src/db.ts:14:5");',
        'process.exit(2);',
      ].join('\n'),
      'utf8'
    );

    const res = runFiltered(`node "${scriptPath}"`, { stateDir: tmpDir, maxLines: 25 });
    assert.equal(res.exitCode, 2);
    assert.match(res.output, /DATABASE_URL/);
    assert.match(res.output, /\[Vault:/);

    const vaultHit = queryVault({ action: 'grep', pattern: 'PASS suite_77', stateDir: tmpDir });
    assert.match(vaultHit, /PASS suite_77/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseAndCompactDiff suppresses massive lockfile hunks while preserving source file diffs', () => {
  const lockHunkLines = Array.from({ length: 300 }, (_, i) => `+    "dep-${i}": "1.0.${i}",`).join('\n');
  const rawDiff = [
    'diff --git a/package-lock.json b/package-lock.json',
    'index 1111111..2222222 100644',
    '--- a/package-lock.json',
    '+++ b/package-lock.json',
    '@@ -1,3 +1,303 @@',
    lockHunkLines,
    'diff --git a/src/auth.ts b/src/auth.ts',
    'index 3333333..4444444 100644',
    '--- a/src/auth.ts',
    '+++ b/src/auth.ts',
    '@@ -10,4 +10,5 @@ export function verify(token: string) {',
    '-  return Boolean(token);',
    '+  if (!token || token.length < 16) return false;',
    '+  return true;',
  ].join('\n');

  const compact = parseAndCompactDiff(rawDiff);
  assert.match(compact, /package-lock\.json.*suppressed/i);
  assert.doesNotMatch(compact, /"dep-150"/);
  assert.match(compact, /src\/auth\.ts/);
  assert.match(compact, /token\.length < 16/);
});

test('compressCommandOutput collapses passing test lines even when test title mentions error or failure', () => {
  const raw = [
    '✔ filter compresses stdin noise and keeps the failure (4ms)',
    '✔ handles structured errors safely (5ms)',
    'ℹ tests 2',
    'ℹ pass 2',
  ].join('\n');
  const res = compressCommandOutput(raw, { exitCode: 0, maxLines: 20 });
  assert.match(res.text, /Collapsed 2 passing/);
  assert.doesNotMatch(res.text, /keeps the failure/);
});

test('a late failure survives warning floods and omitted signals are disclosed', () => {
  const raw = Array.from({ length: 95 }, (_, i) => 'warning: routine ' + i)
    .concat('FAIL checkout', 'Expected 10 received 1', 'Tests: 1 failed').join('\n');
  const res = compressCommandOutput(raw, { maxLines: 5, exitCode: 1 });
  assert.ok(res.text.split('\n').length <= 5);
  assert.match(res.text, /FAIL checkout/);
  assert.match(res.text, /Expected 10 received 1/);
  assert.match(res.text, /omitted \([1-9]\d* signals\)/);
  assert.match(res.text, /code 1/);
});

test('duplicate-only compression can be recovered and vault write failures are explicit', t => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-save-'));
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));
  const opts = { stateDir, vaultOnTruncate: true, recordTelemetry: false };
  const text = 'retry\nretry';
  assert.match(filterStream(text, opts).text, /Vault: .*saved/);
  assert.match(queryVault({ stateDir, action: 'tail' }), /L2: retry/);
  const failed = filterStream(text, { ...opts, stateDir: path.join(stateDir, 'vault', 'latest.log') });
  assert.match(failed.text, /Vault: save failed/);
  assert.doesNotMatch(failed.text, /lines saved/);
});
