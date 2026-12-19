import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { estimateTokens, formatCompactNumber, isIgnoredPath, isLockOrGeneratedFile } from '../src/tokens.mjs';
import { recordSavings, readLedger, resetLedger, saveToVault, queryVault } from '../src/ledger.mjs';

test('estimateTokens distinguishes ASCII code/prose from multibyte Arabic UTF-8 accurately', () => {
  assert.equal(estimateTokens(''), 0);
  const english = 'Never read full files over 120 lines. Use surgical symbol outlines first.';
  const enTokens = estimateTokens(english);
  assert.ok(enTokens >= 12 && enTokens <= 26, `Unexpected English token count: ${enTokens}`);

  const arabic = 'درع التوكنز الفائق يوفر استهلاك السياق ويرفع كفاءة جميع النماذج تلقائياً';
  const arTokens = estimateTokens(arabic);
  // Arabic UTF-8 bytes are ~2 bytes per char; token estimator must not undercount or treat raw UTF-8 bytes/4 blindly
  assert.ok(arTokens >= 15 && arTokens <= 42, `Unexpected Arabic token count: ${arTokens}`);
});

test('formatCompactNumber and ignore helpers classify directories and lockfiles accurately', () => {
  assert.equal(formatCompactNumber(950), '950');
  assert.equal(formatCompactNumber(14500), '14.5K');
  assert.equal(formatCompactNumber(2300000), '2.3M');

  assert.equal(isIgnoredPath('node_modules'), true);
  assert.equal(isIgnoredPath('.git'), true);
  assert.equal(isIgnoredPath('src'), false);

  assert.equal(isLockOrGeneratedFile('package-lock.json'), true);
  assert.equal(isLockOrGeneratedFile('pnpm-lock.yaml'), true);
  assert.equal(isLockOrGeneratedFile('bundle.min.js'), true);
  assert.equal(isLockOrGeneratedFile('src/auth.ts'), false);
});

test('ledger records empirical savings and resets cleanly in isolated state dir', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-ledger-'));
  try {
    const entry1 = recordSavings({
      cmd: 'outline',
      rawText: 'x'.repeat(4000),
      outText: 'x'.repeat(200),
      stateDir: tmpDir,
    });
    assert.ok(entry1.savedTokens > 800);

    recordSavings({
      cmd: 'run',
      rawText: 'y'.repeat(8000),
      outText: 'y'.repeat(400),
      stateDir: tmpDir,
    });

    const ledger = readLedger(tmpDir);
    assert.equal(ledger.totalCalls, 2);
    assert.ok(ledger.totalSavedTokens > 2400);
    assert.equal(ledger.byCommand.outline.calls, 1);
    assert.equal(ledger.byCommand.run.calls, 1);

    resetLedger(tmpDir);
    const afterReset = readLedger(tmpDir);
    assert.equal(afterReset.totalCalls, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Overflow Vault stores full raw logs and supports grep, head, tail, and info queries', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-vault-'));
  try {
    const lines = [];
    for (let i = 1; i <= 100; i += 1) {
      lines.push(i === 42 ? `Line ${i}: FATAL_DB_TIMEOUT on connection pool` : `Line ${i}: routine progress ok`);
    }
    const vaultMeta = saveToVault({
      command: 'npm test',
      rawOutput: lines.join('\n'),
      exitCode: 1,
      stateDir: tmpDir,
    });
    assert.equal(vaultMeta.totalLines, 100);

    const grepOut = queryVault({ action: 'grep', pattern: 'FATAL_DB_TIMEOUT', stateDir: tmpDir });
    assert.match(grepOut, /L42:.*FATAL_DB_TIMEOUT/);

    const tailOut = queryVault({ action: 'tail', count: 3, stateDir: tmpDir });
    assert.match(tailOut, /L100:/);
    assert.doesNotMatch(tailOut, /L95:/);

    const infoOut = queryVault({ action: 'info', stateDir: tmpDir });
    assert.match(infoOut, /npm test/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('gain accounts for added text, including legacy totals that ignored expansion', t => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-net-'));
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));
  const event = recordSavings({ stateDir, cmd: 'ctx', rawText: 'a', outText: 'x'.repeat(120) });
  assert.ok(event.savedTokens < 0);
  const old = readLedger(stateDir);
  old.totalSavedTokens = old.recent[0].savedTokens = old.byCommand.ctx.savedTokens = 0;
  fs.writeFileSync(path.join(stateDir, 'ledger.json'), JSON.stringify(old));
  const current = readLedger(stateDir);
  assert.equal(current.totalSavedTokens, event.savedTokens);
  assert.equal(current.byCommand.ctx.savedTokens, event.savedTokens);
  assert.equal(current.recent[0].savedTokens, event.savedTokens);
});
