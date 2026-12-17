import os from 'node:os';
import path from 'node:path';

export const IGNORED_DIR_NAMES = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.turbo',
  '.cache',
  'coverage',
  '.nyc_output',
  'vendor',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
]);

export const LOCK_FILE_NAMES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'Cargo.lock',
  'poetry.lock',
  'uv.lock',
  'composer.lock',
  'Gemfile.lock',
  'go.sum',
]);

const GENERATED_SUFFIXES = [
  '.min.js',
  '.min.css',
  '.bundle.js',
  '.js.map',
  '.css.map',
  '.d.ts.map',
  '.snap',
];

const ASCII_CHARS_PER_TOKEN = 4.2;
const NON_ASCII_CHARS_PER_TOKEN = 1.85;

/**
 * Zero-dependency BPE estimate across mixed ASCII (code/English) and
 * multibyte scripts (Arabic, CJK, Cyrillic, symbols).
 *
 * The ASCII divisor is calibrated against tiktoken o200k_base over this
 * repository: +0.3% mean error, 6.2% mean absolute error across 27 files.
 * See benchmarks/tokenizer-calibration.json and benchmarks/calibrate.py.
 * v1 used 3.85, which overestimated by about 8% and inflated every number
 * the tool printed.
 */
export function estimateTokens(text) {
  if (!text) return 0;
  let asciiCount = 0;
  let nonAsciiCount = 0;
  let symbolClusters = 0;

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      asciiCount += 1;
      if (
        (code >= 33 && code <= 47) ||
        (code >= 58 && code <= 64) ||
        (code >= 91 && code <= 96) ||
        (code >= 123 && code <= 126)
      ) {
        symbolClusters += 0.18;
      }
    } else {
      nonAsciiCount += 1;
    }
  }

  const rawEstimate =
    asciiCount / ASCII_CHARS_PER_TOKEN +
    nonAsciiCount / NON_ASCII_CHARS_PER_TOKEN +
    symbolClusters;

  return Math.max(1, Math.ceil(rawEstimate));
}

export function formatCompactNumber(value) {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return `${Math.round(num)}`;
}

export function isIgnoredPath(segmentOrPath) {
  if (!segmentOrPath) return false;
  const base = path.basename(segmentOrPath);
  return IGNORED_DIR_NAMES.has(base);
}

export function isLockOrGeneratedFile(filePath) {
  if (!filePath) return false;
  const base = path.basename(filePath);
  if (LOCK_FILE_NAMES.has(base)) return true;
  const lower = base.toLowerCase();
  return GENERATED_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export function resolveStateDir(overrideDir) {
  if (overrideDir) return overrideDir;
  if (process.env.APEX_TOKEN_SHIELD_HOME) return process.env.APEX_TOKEN_SHIELD_HOME;
  return path.join(os.homedir(), '.apex-token-shield');
}
