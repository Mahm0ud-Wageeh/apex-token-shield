#!/usr/bin/env node
/**
 * Reproducible real-provider API usage proof for Apex Token Shield.
 *
 * Calls a real provider API (Anthropic, Gemini, or OpenAI) on identical
 * 2-turn coding tasks — once with raw baseline payloads and once with
 * Apex Token Shield (`ats ctx` + `ats filter`) — and records the provider's
 * exact billed token usage (input, output, and cached tokens).
 *
 * Usage:
 *   ANTHROPIC_API_KEY=... node benchmarks/real-api-proof.mjs [--write]
 *   GEMINI_API_KEY=...    node benchmarks/real-api-proof.mjs [--write]
 *   OPENAI_API_KEY=...    node benchmarks/real-api-proof.mjs [--write]
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { contextBundle } from '../src/code-intel.mjs';
import { compressCommandOutput } from '../src/log-shield.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function buildTaskPayloads() {
  const targetFile = path.join(ROOT, 'src', 'code-intel.mjs');
  const fullFile = fs.readFileSync(targetFile, 'utf8');
  const shieldedFile = contextBundle(targetFile, 'contextBundle,parseJsonSymbols', { recordTelemetry: false });

  const noisyLogLines = [];
  for (let i = 1; i <= 180; i += 1) {
    noisyLogLines.push(`✔ suite :: test_case_${i} passed in ${(i % 7) + 1}ms`);
  }
  noisyLogLines.push(
    '✖ contextBundle handles missing symbols cleanly',
    '  AssertionError [ERR_ASSERTION]: Expected available symbols list',
    '      at src/code-intel.mjs:590:12',
    'ℹ tests 181 | pass 180 | fail 1'
  );
  const rawLog = noisyLogLines.join('\n');
  const shieldedLog = compressCommandOutput(rawLog, { exitCode: 1, maxLines: 45 }).text;

  return {
    question: 'In 2 concise sentences: what does contextBundle return when a symbol is missing, and which test failed?',
    baselinePrompt: `FILE:\n${fullFile}\n\nTEST LOG:\n${rawLog}\n\nQUESTION: `,
    shieldedPrompt: `FILE:\n${shieldedFile}\n\nTEST LOG:\n${shieldedLog}\n\nQUESTION: `,
  };
}

async function callAnthropic(prompt, apiKey) {
  const model = process.env.ATS_BENCH_MODEL || 'claude-3-5-haiku-latest';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 180,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${JSON.stringify(json)}`);
  return {
    provider: 'Anthropic',
    model,
    inputTokens: json.usage?.input_tokens || 0,
    outputTokens: json.usage?.output_tokens || 0,
    cachedTokens: json.usage?.cache_read_input_tokens || 0,
  };
}

async function callGemini(prompt, apiKey) {
  const model = process.env.ATS_BENCH_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 180 },
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${JSON.stringify(json)}`);
  const u = json.usageMetadata || {};
  return {
    provider: 'Google Gemini',
    model,
    inputTokens: u.promptTokenCount || 0,
    outputTokens: u.candidatesTokenCount || 0,
    cachedTokens: u.cachedContentTokenCount || 0,
  };
}

async function callOpenAI(prompt, apiKey) {
  const model = process.env.ATS_BENCH_MODEL || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      max_tokens: 180,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${JSON.stringify(json)}`);
  return {
    provider: 'OpenAI',
    model,
    inputTokens: json.usage?.prompt_tokens || 0,
    outputTokens: json.usage?.completion_tokens || 0,
    cachedTokens: json.usage?.prompt_tokens_details?.cached_tokens || 0,
  };
}

async function main() {
  const writeMd = process.argv.includes('--write');
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;

  const runner = anthropicKey
    ? (p) => callAnthropic(p, anthropicKey)
    : geminiKey
      ? (p) => callGemini(p, geminiKey)
      : openaiKey
        ? (p) => callOpenAI(p, openaiKey)
        : null;

  if (!runner) {
    process.stdout.write(
      [
        '=== Apex Token Shield :: Real API Proof Harness ===',
        'No provider API key found in environment (ANTHROPIC_API_KEY, GEMINI_API_KEY, or OPENAI_API_KEY).',
        'Set one key and re-run to record real provider-billed token usage:',
        '  GEMINI_API_KEY=... npm run benchmark:api -- --write',
        '  ANTHROPIC_API_KEY=... npm run benchmark:api -- --write',
        '  OPENAI_API_KEY=... npm run benchmark:api -- --write',
        'No fake numbers were generated.',
      ].join('\n') + '\n'
    );
    return;
  }

  const payloads = buildTaskPayloads();
  const baseRes = await runner(payloads.baselinePrompt + payloads.question);
  const shieldRes = await runner(payloads.shieldedPrompt + payloads.question);

  const inCut = baseRes.inputTokens > 0
    ? (((baseRes.inputTokens - shieldRes.inputTokens) / baseRes.inputTokens) * 100).toFixed(1)
    : '0.0';

  const report = [
    `## Recorded Live Run (${new Date().toISOString().slice(0, 10)})`,
    `- **Provider / Model:** ${baseRes.provider} (\`${baseRes.model}\`)`,
    '',
    '| Run | Provider Input Tokens | Provider Output Tokens | Cached Tokens | Input Reduction |',
    '|---|---:|---:|---:|---:|',
    `| Baseline (raw file + raw log) | ${baseRes.inputTokens} | ${baseRes.outputTokens} | ${baseRes.cachedTokens} | — |`,
    `| With Apex Token Shield (\`ats ctx\` + \`ats filter\`) | ${shieldRes.inputTokens} | ${shieldRes.outputTokens} | ${shieldRes.cachedTokens} | **${inCut}%** |`,
  ].join('\n');

  process.stdout.write(report + '\n');

  if (writeMd) {
    const mdPath = path.join(ROOT, 'benchmarks', 'real-api-proof.md');
    const existing = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8').trimEnd() : '# Real API Billing Proof';
    fs.writeFileSync(mdPath, `${existing}\n\n${report}\n`, 'utf8');
    process.stdout.write(`\nAppended verified live API run -> ${mdPath}\n`);
  }
}

main().catch((err) => {
  process.stderr.write(`[benchmark:api] Error: ${err.message}\n`);
  process.exit(1);
});
