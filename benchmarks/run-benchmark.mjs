#!/usr/bin/env node
/**
 * Apex Token Shield benchmark.
 *
 * Two different things get measured here, and they are never mixed:
 *
 *  1. TOOL OUTPUT  — measured. Real text through the real functions, counted
 *     with src/tokens.mjs. This is what the tool actually emits.
 *  2. BILLED SESSION — modelled. An agent re-sends its context every turn, so
 *     a token added to history is billed once per remaining turn. The model
 *     and its parameters are printed with the numbers. It is not a measurement.
 *
 * v1 published a single "98.8% saved" figure that was neither: it compared
 * filtered output against a baseline of dumping whole files, which a real
 * agent rarely does, and it ignored the round trips its own two-call design
 * added. This suite separates the two so the honest number can be read off.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { estimateTokens, formatCompactNumber } from '../src/tokens.mjs';
import { contextBundle, outlineTarget } from '../src/code-intel.mjs';
import { compressCommandOutput, parseAndCompactDiff } from '../src/log-shield.mjs';
import { generateRepoMap } from '../src/repo-map.mjs';
import { compareStrategies, billedTokens, breakEvenReadTokens, kernelTax, DEFAULT_SESSION } from '../src/cost.mjs';
import { searchCode } from '../src/code-intel.mjs';
import { contextPack } from '../src/context-pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function buildModule(functions) {
  const blocks = ["import crypto from 'node:crypto';", '', 'export class EnterpriseOrderService {'];
  for (let i = 1; i <= functions; i += 1) {
    blocks.push(
      `  async helperStep${i}(ctx) {`,
      `    const traceId = ctx?.traceId || "step-${i}";`,
      `    const normalized = String(traceId).trim().toLowerCase();`,
      `    if (!normalized) throw new Error("Missing traceId in step ${i}");`,
      `    const digest = crypto.createHash("sha256").update(normalized).digest("hex");`,
      `    return { step: ${i}, digest, ok: true };`,
      '  }',
      ''
    );
  }
  blocks.push(
    '  async settleInvoice(invoice) {',
    '    if (!invoice || typeof invoice.subtotalCents !== "number") {',
    '      throw new TypeError("Invalid invoice payload");',
    '    }',
    '    const discount = Math.min(invoice.subtotalCents, Math.max(0, invoice.discountCents || 0));',
    '    const netCents = invoice.subtotalCents - discount;',
    '    return { netCents, settledAt: new Date().toISOString() };',
    '  }',
    '}'
  );
  return blocks.join('\n');
}

function buildNoisyLog() {
  const lines = [];
  for (let i = 1; i <= 260; i += 1) lines.push(`\u001b[32m✔\u001b[0m integration suite :: case_${i} verified in ${(i % 9) + 1}ms`);
  for (let i = 0; i < 40; i += 1) lines.push('Warning: Connection pool nearing soft threshold (80%)');
  lines.push(
    '✖ EnterpriseOrderService.settleInvoice caps discount at subtotal',
    '  AssertionError [ERR_ASSERTION]: Expected -500 to be >= 0',
    '      at EnterpriseOrderService.settleInvoice (src/orders.js:371:12)',
    'ℹ tests 261',
    'ℹ pass 260',
    'ℹ fail 1'
  );
  return lines.join('\n');
}

function buildLockDiff() {
  const lock = Array.from(
    { length: 650 },
    (_, i) => `+    "node_modules/@pkg/module-${i}": { "version": "2.4.${i}", "resolved": "https://registry.npmjs.org/m-${i}.tgz" },`
  ).join('\n');
  return [
    'diff --git a/package-lock.json b/package-lock.json',
    'index 1111111..2222222 100644',
    '--- a/package-lock.json',
    '+++ b/package-lock.json',
    '@@ -10,2 +10,652 @@',
    lock,
    'diff --git a/src/orders.js b/src/orders.js',
    'index 3333333..4444444 100644',
    '--- a/src/orders.js',
    '+++ b/src/orders.js',
    '@@ -368,3 +368,4 @@',
    '-    const netCents = invoice.subtotalCents - invoice.discountCents;',
    '+    const discount = Math.min(invoice.subtotalCents, Math.max(0, invoice.discountCents || 0));',
    '+    const netCents = invoice.subtotalCents - discount;',
  ].join('\n');
}

// The kernel exactly as v1.1.0 shipped it. Held here rather than read from git
// so the comparison stays reproducible after v2 is committed.
const V1_KERNEL = `## Apex Token Shield
- **Reads:** No full reads >120L; use {{ATS_CMD}} outline, \`slice\`, or 40L ranges. Check \`.git/info/apex-map.md\` first.
- **Edits:** Verify bounds -> callers/types/edge-cases -> minimal diff (no reprints) -> 1 check.
- **Logs:** Use {{ATS_CMD}} run "<cmd>" (\`vault grep\` raw) & \`diff\`. Stop after 2 identical errors to trace root cause.
- **Modes:** Terse execution, deep design. \`[eco]\` <=4L, \`[max]\` rigor, \`[map]\` map, \`[audit]\` report. Skill: \`using-token-shield\`.`;

function previousKernelTokens() {
  return estimateTokens(V1_KERNEL.replaceAll('{{ATS_CMD}}', 'ats'));
}

function pad(text, width) {
  return String(text).padEnd(width);
}

/**
 * Tasks against this repository's own files. Same commands an agent
 * would run, measured on the actual text.
 */
function realTaskRows() {
  const rows = [];
  const srcFiles = fs.readdirSync(path.join(ROOT, 'src'))
    .filter(name => name.endsWith('.mjs'))
    .map(name => path.join(ROOT, 'src', name));

  // 1. Patch one function in a large module.
  const big = path.join(ROOT, 'src', 'code-intel.mjs');
  const bigText = fs.readFileSync(big, 'utf8');
  rows.push({
    task: 'Patch one function in code-intel.mjs',
    baseline: [estimateTokens(bigText)],
    shielded: [estimateTokens(contextBundle(big, 'contextBundle', { recordTelemetry: false }))],
  });

  // Compare with both whole-file reads and a pair of already-targeted reads.
  const targets = [['src/tokens.mjs', 'estimateTokens'], ['src/cost.mjs', 'compareStrategies']]
    .map(([file, symbol]) => [path.relative(process.cwd(), path.join(ROOT, file)).replaceAll('\\', '/'), symbol]);
  const packed = contextPack(targets.map(t => t.join('#')), { budget: 500, recordTelemetry: false });
  if (!packed.includes('return Math.max(1, Math.ceil(rawEstimate))') || !packed.includes('saved: base - shield')) {
    throw new Error('Budgeted read lost required evidence');
  }
  const targeted = targets.map(([file, symbol]) => estimateTokens(contextBundle(file, symbol, { pad: 0, recordTelemetry: false })));
  rows.push({
    task: 'Read two functions in one pack',
    baseline: targets.map(([file]) => estimateTokens(fs.readFileSync(file, 'utf8'))),
    shielded: [estimateTokens(packed)],
    targeted,
  });

  // 2. Understand an unfamiliar module before changing it.
  const inst = path.join(ROOT, 'src', 'installer.mjs');
  rows.push({
    task: 'Orient in installer.mjs before editing',
    baseline: [estimateTokens(fs.readFileSync(inst, 'utf8'))],
    shielded: [estimateTokens(contextBundle(inst, null, { recordTelemetry: false }))],
  });

  // 3. Find where a helper is used across the source tree.
  let allSrc = '';
  for (const f of srcFiles) allSrc += fs.readFileSync(f, 'utf8');
  rows.push({
    task: 'Find recordSavings across src/',
    baseline: [estimateTokens(allSrc)],
    shielded: [estimateTokens(searchCode('recordSavings', path.join(ROOT, 'src'), { recordTelemetry: false }))],
  });

  // 4. Review a real commit diff. Uses HEAD~1..HEAD so it reproduces on any
  // clone instead of depending on uncommitted local changes.
  let rawDiff = '';
  try {
    rawDiff = execFileSync('git', ['diff', '--no-color', 'HEAD~1', 'HEAD'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  } catch {
    rawDiff = '';
  }
  if (rawDiff.trim()) {
    rows.push({
      task: 'Review the previous commit diff',
      baseline: [estimateTokens(rawDiff)],
      shielded: [estimateTokens(parseAndCompactDiff(rawDiff))],
    });
  }

  // 5. Run one test file and read the result.
  let testOut = '';
  try {
    testOut = execFileSync(process.execPath, ['--test', 'tests/code-intel.test.mjs'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  } catch (err) {
    testOut = String(err.stdout || '') + String(err.stderr || '');
  }
  if (testOut.trim()) {
    rows.push({
      task: 'Run tests/code-intel.test.mjs',
      baseline: [estimateTokens(testOut)],
      shielded: [estimateTokens(compressCommandOutput(testOut, { exitCode: 0, maxLines: 45 }).text)],
    });
  }
  return rows;
}

function run() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-bench-'));
  const S = DEFAULT_SESSION;
  try {
    fs.mkdirSync(path.join(tmp, '.git', 'info'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    const large = buildModule(45);
    const ordersPath = path.join(tmp, 'src', 'orders.js');
    fs.writeFileSync(ordersPath, large, 'utf8');
    for (let m = 1; m <= 12; m += 1) {
      fs.writeFileSync(path.join(tmp, 'src', `service_${m}.js`), large.replace(/EnterpriseOrderService/g, `DomainService${m}`), 'utf8');
    }

    const rows = [];

    // 1. Targeted read: one call, full file vs one call, exact block.
    const fullRead = estimateTokens(large);
    const block = estimateTokens(contextBundle(ordersPath, 'settleInvoice', { recordTelemetry: false }));
    rows.push({ scenario: 'Targeted edit read (375L module)', baseline: [fullRead], v1: [estimateTokens(outlineTarget(ordersPath, { recordTelemetry: false })), block], v2: [block] });

    // 2. Noisy test log: one call each.
    const rawLog = buildNoisyLog();
    const filtered = compressCommandOutput(rawLog, { exitCode: 1, maxLines: 45 }).text;
    rows.push({ scenario: 'Failing test output (306 lines)', baseline: [estimateTokens(rawLog)], v1: [estimateTokens(filtered)], v2: [estimateTokens(filtered)] });

    // 3. Lockfile diff: one call each.
    const rawDiff = buildLockDiff();
    const compact = parseAndCompactDiff(rawDiff);
    rows.push({ scenario: 'Diff with package-lock.json', baseline: [estimateTokens(rawDiff)], v1: [estimateTokens(compact)], v2: [estimateTokens(compact)] });

    // 4. Cold start: 13 reads vs one map call.
    const repoMap = generateRepoMap(tmp, { writeToFile: false, recordTelemetry: false }).content;
    const coldStart = Array.from({ length: 13 }, () => fullRead);
    rows.push({ scenario: 'Cold start, 13 modules', baseline: coldStart, v1: [estimateTokens(repoMap)], v2: [estimateTokens(repoMap)] });

    const out = [];
    out.push('=== Apex Token Shield :: benchmark ===');
    out.push('');
    out.push('PART 1 — TOOL OUTPUT (measured: real text through the real functions)');
    out.push('Baseline is the text the same step emits without the shield: a whole-file read, the raw log,');
    out.push('the raw diff. That is what the tool replaces. It is not a claim about what every agent does.');
    out.push(`${pad('Scenario', 34)} | ${pad('baseline', 18)} | ${pad('with ats', 18)} | cut`);
    out.push(`${'-'.repeat(34)}-+-${'-'.repeat(18)}-+-${'-'.repeat(18)}-+-${'-'.repeat(6)}`);
    let baseTotal = 0;
    let v2Total = 0;
    for (const r of rows) {
      const b = r.baseline.reduce((a, x) => a + x, 0);
      const s = r.v2.reduce((a, x) => a + x, 0);
      baseTotal += b;
      v2Total += s;
      const cut = (((b - s) / b) * 100).toFixed(1);
      out.push(
        `${pad(r.scenario, 34)} | ${pad(`${formatCompactNumber(b)} tok / ${r.baseline.length} call`, 18)} | ${pad(`${formatCompactNumber(s)} tok / ${r.v2.length} call`, 18)} | ${cut}%`
      );
    }
    out.push(`${'-'.repeat(34)}-+-${'-'.repeat(18)}-+-${'-'.repeat(18)}-+-${'-'.repeat(6)}`);
    out.push(
      `${pad('TOTAL', 34)} | ${pad(`${formatCompactNumber(baseTotal)} tok`, 18)} | ${pad(`${formatCompactNumber(v2Total)} tok`, 18)} | ${(((baseTotal - v2Total) / baseTotal) * 100).toFixed(1)}%`
    );

    const real = realTaskRows();
    if (real.length > 0) {
      out.push('');
      out.push('PART 1b — REPOSITORY TASKS (estimated tool tokens)');
      out.push(`${pad('Task', 40)} | ${pad('baseline', 18)} | ${pad('with ats', 18)} | cut`);
      out.push(`${'-'.repeat(40)}-+-${'-'.repeat(18)}-+-${'-'.repeat(18)}-+-${'-'.repeat(6)}`);
      let rb = 0;
      let rs = 0;
      for (const r of real) {
        const b = r.baseline.reduce((a, x) => a + x, 0);
        const s2 = r.shielded.reduce((a, x) => a + x, 0);
        rb += b;
        rs += s2;
        out.push(`${pad(r.task, 40)} | ${pad(`${formatCompactNumber(b)} tok`, 18)} | ${pad(`${formatCompactNumber(s2)} tok`, 18)} | ${(((b - s2) / b) * 100).toFixed(1)}%`);
      }
      out.push(`${'-'.repeat(40)}-+-${'-'.repeat(18)}-+-${'-'.repeat(18)}-+-${'-'.repeat(6)}`);
      out.push(`${pad('TOTAL', 40)} | ${pad(`${formatCompactNumber(rb)} tok`, 18)} | ${pad(`${formatCompactNumber(rs)} tok`, 18)} | ${(((rb - rs) / rb) * 100).toFixed(1)}%`);
      const pair = real.find(r => r.targeted);
      out.push('Two functions, estimated tokens: full files ' + pair.baseline.reduce((a, b) => a + b) +
        ', two ctx calls ' + pair.targeted.reduce((a, b) => a + b) + ', pack ' + pair.shielded[0] + ' (both checks passed).');
      out.push('(uncached replay model for the tasks above)');
      let rbBilled = 0;
      let rsBilled = 0;
      for (const r of real) {
        const base = billedTokens({ contextTokens: S.contextTokens, payloads: r.baseline, tailTurns: S.turnsRemaining });
        const sh = compareStrategies({ baseline: r.baseline, shielded: r.shielded, contextTokens: S.contextTokens, turnsRemaining: S.turnsRemaining });
        rbBilled += base;
        rsBilled += sh.shieldedBilled;
      }
      out.push(`  billed: ${formatCompactNumber(rbBilled)} -> ${formatCompactNumber(rsBilled)} tok (${(((rbBilled - rsBilled) / rbBilled) * 100).toFixed(1)}% less)`);
    }

    out.push('');
    out.push('PART 2 — BILLED SESSION (modelled)');
    out.push(`Model: context ${S.contextTokens} tok before the read, ${S.turnsRemaining} turns billed after it.`);
    out.push('Assumption: each turn replays the whole context without caching, each appended token is billed once per remaining turn.');
    out.push('"two-call" is outline followed by slice (2 calls). "one-call" is one ctx call.');
    out.push('');
    out.push(`${pad('Scenario', 34)} | ${pad('baseline billed', 16)} | ${pad('two-call billed', 16)} | ${pad('one-call billed', 16)} | cut`);
    out.push(`${'-'.repeat(34)}-+-${'-'.repeat(16)}-+-${'-'.repeat(16)}-+-${'-'.repeat(16)}-+-${'-'.repeat(6)}`);
    let bBilled = 0;
    let v1Billed = 0;
    let v2Billed = 0;
    for (const r of rows) {
      const base = billedTokens({ contextTokens: S.contextTokens, payloads: r.baseline, tailTurns: S.turnsRemaining });
      const one = compareStrategies({ baseline: r.baseline, shielded: r.v1, contextTokens: S.contextTokens, turnsRemaining: S.turnsRemaining });
      const two = compareStrategies({ baseline: r.baseline, shielded: r.v2, contextTokens: S.contextTokens, turnsRemaining: S.turnsRemaining });
      bBilled += base;
      v1Billed += one.shieldedBilled;
      v2Billed += two.shieldedBilled;
      out.push(
        `${pad(r.scenario, 34)} | ${pad(formatCompactNumber(base), 16)} | ${pad(`${formatCompactNumber(one.shieldedBilled)} (${one.savedPct}%)`, 16)} | ${pad(`${formatCompactNumber(two.shieldedBilled)} (${two.savedPct}%)`, 16)} | ${two.savedPct}%`
      );
    }
    out.push(`${'-'.repeat(34)}-+-${'-'.repeat(16)}-+-${'-'.repeat(16)}-+-${'-'.repeat(16)}-+-${'-'.repeat(6)}`);
    out.push(
      `${pad('TOTAL', 34)} | ${pad(formatCompactNumber(bBilled), 16)} | ${pad(`${formatCompactNumber(v1Billed)} (${(((bBilled - v1Billed) / bBilled) * 100).toFixed(1)}%)`, 16)} | ${pad(`${formatCompactNumber(v2Billed)} (${((bBilled - v2Billed) / bBilled * 100).toFixed(1)}%)`, 16)} | ${((bBilled - v2Billed) / bBilled * 100).toFixed(1)}%`
    );

    out.push('');
    out.push('PART 3 — WHERE THE TWO-CALL PATTERN LOSES');
    out.push('A full read must exceed this size before outline+slice beats one read:');
    const sizes = [100, 200, 400, 800, 1600, 3200];
    const be = breakEvenReadTokens({ contextTokens: S.contextTokens, turnsRemaining: S.turnsRemaining, outlineTokens: estimateTokens(outlineTarget(ordersPath, { recordTelemetry: false })), sliceTokens: block });
    for (const lines of sizes) {
      const tokens = Math.round(lines * 11.5);
      const verdict = tokens > be ? 'two calls win' : 'ONE read wins';
      out.push(`  ${pad(`${lines}L (~${formatCompactNumber(tokens)} tok)`, 24)} -> ${verdict}`);
    }
    out.push(`  break-even: ~${Math.round(be)} tok (~${Math.round(be / 11.5)} lines) at ${S.contextTokens} tok context and ${S.turnsRemaining} turns left.`);

    out.push('');
    out.push('PART 4 — ALWAYS-ON TAX (modelled)');
    const kernelV2 = estimateTokens(fs.readFileSync(path.join(ROOT, 'kernel', 'apex-kernel.md'), 'utf8').replaceAll('{{ATS_CMD}}', 'ats'));
    const kernelV1 = previousKernelTokens();
    out.push(`Kernel block: verbose ${kernelV1 ?? '?'} tok/turn -> compact ${kernelV2} tok/turn`);
    for (const turns of [30, 60, 120]) {
      out.push(`  ${pad(`${turns}-turn session`, 20)} verbose ${pad(formatCompactNumber(kernelTax({ kernelTokens: kernelV1 ?? 0, sessionTurns: turns })), 10)} compact ${formatCompactNumber(kernelTax({ kernelTokens: kernelV2, sessionTurns: turns }))} tok`);
    }

    const calibrationPath = path.join(ROOT, 'benchmarks', 'tokenizer-calibration.json');
    out.push('');
    out.push('PART 5 — TOKEN ESTIMATOR ACCURACY');
    if (fs.existsSync(calibrationPath)) {
      const cal = JSON.parse(fs.readFileSync(calibrationPath, 'utf8'));
      out.push(`Against tiktoken ${cal.tokenizer} over ${cal.files} files: mean error ${cal.mean_error_pct}%, mean absolute error ${cal.mean_abs_error_pct}%.`);
      out.push('Historical sample only. Individual errors can be larger.');
    } else {
      out.push('No calibration file found; run benchmarks/calibrate.py to measure estimator error.');
    }

    out.push('');
    out.push('PART 6 — WHAT IS MEASURED AND WHAT IS MODELLED');
    out.push('Measured : part 1 (text through the real functions, counted by the estimator), part 5.');
    out.push(`Modelled : parts 2 and 4, using context=${S.contextTokens} and turns=${S.turnsRemaining} from src/cost.mjs.`);
    out.push('Not measured: real API billing. No network call is made and no model is invoked.');

    process.stdout.write(out.join('\n') + '\n');
    return { rows, baseTotal, v2Total, bBilled, v1Billed, v2Billed, kernelV1, kernelV2 };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

run();
