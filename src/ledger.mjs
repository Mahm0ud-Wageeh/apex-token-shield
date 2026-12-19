import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens, resolveStateDir } from './tokens.mjs';

const MAX_RECENT_EVENTS = 120;
const MAX_VAULT_HISTORY = 5;

function createEmptyLedger() {
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    totalCalls: 0,
    totalRawTokens: 0,
    totalOutTokens: 0,
    totalSavedTokens: 0,
    byCommand: {},
    recent: [],
  };
}

function getLedgerPath(stateDir) {
  return path.join(resolveStateDir(stateDir), 'ledger.json');
}

function getVaultDir(stateDir) {
  return path.join(resolveStateDir(stateDir), 'vault');
}

export function readLedger(stateDir) {
  const filePath = getLedgerPath(stateDir);
  if (!fs.existsSync(filePath)) return createEmptyLedger();
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    // Derive signed totals for older ledgers that discarded expansion costs.
    const ledger = { ...createEmptyLedger(), ...parsed };
    ledger.totalSavedTokens = ledger.totalRawTokens - ledger.totalOutTokens;
    for (const bucket of [...Object.values(ledger.byCommand), ...ledger.recent]) {
      bucket.savedTokens = bucket.rawTokens - bucket.outTokens;
    }
    return ledger;
  } catch {
    return createEmptyLedger();
  }
}

export function resetLedger(stateDir) {
  const dir = resolveStateDir(stateDir);
  fs.mkdirSync(dir, { recursive: true });
  const fresh = createEmptyLedger();
  fs.writeFileSync(getLedgerPath(stateDir), JSON.stringify(fresh, null, 2), 'utf8');
  return fresh;
}

export function recordSavings({ cmd, rawText = '', rawTokens = estimateTokens(rawText), outText = '', stateDir }) {
  const outTokens = estimateTokens(outText);
  const savedTokens = rawTokens - outTokens;
  if (process.env.APEX_TOKEN_SHIELD_PRIVATE === '1') return { rawTokens, outTokens, savedTokens };

  try {
    const dir = resolveStateDir(stateDir);
    fs.mkdirSync(dir, { recursive: true });
    const ledger = readLedger(stateDir);

    ledger.updatedAt = new Date().toISOString();
    ledger.totalCalls += 1;
    ledger.totalRawTokens += rawTokens;
    ledger.totalOutTokens += outTokens;
    ledger.totalSavedTokens += savedTokens;

    const bucket = ledger.byCommand[cmd] || {
      calls: 0,
      rawTokens: 0,
      outTokens: 0,
      savedTokens: 0,
    };
    bucket.calls += 1;
    bucket.rawTokens += rawTokens;
    bucket.outTokens += outTokens;
    bucket.savedTokens += savedTokens;
    ledger.byCommand[cmd] = bucket;

    ledger.recent.push({
      ts: ledger.updatedAt,
      cmd,
      rawTokens,
      outTokens,
      savedTokens,
    });
    if (ledger.recent.length > MAX_RECENT_EVENTS) {
      ledger.recent = ledger.recent.slice(-MAX_RECENT_EVENTS);
    }

    fs.writeFileSync(getLedgerPath(stateDir), JSON.stringify(ledger, null, 2), 'utf8');
  } catch {
    // Telemetry must never crash agent tool execution in read-only sandboxes
  }

  return { rawTokens, outTokens, savedTokens };
}

export function saveToVault({ command, rawOutput, exitCode = 0, stateDir }) {
  if (process.env.APEX_TOKEN_SHIELD_PRIVATE === '1') return { vaulted: false };
  const normalized = String(rawOutput ?? '').replace(/\r\n/g, '\n');
  const lines = normalized.length === 0 ? [] : normalized.split('\n');
  const meta = {
    ts: new Date().toISOString(),
    command,
    exitCode,
    totalLines: lines.length,
    totalBytes: Buffer.byteLength(normalized, 'utf8'),
    totalTokens: estimateTokens(normalized),
    vaulted: true,
  };

  try {
    const vaultDir = getVaultDir(stateDir);
    fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(vaultDir, 'latest.log'), normalized, 'utf8');
    fs.writeFileSync(path.join(vaultDir, 'latest.meta.json'), JSON.stringify(meta, null, 2), 'utf8');

    // Maintain compact ring buffer of recent runs
    const historyDir = path.join(vaultDir, 'history');
    fs.mkdirSync(historyDir, { recursive: true });
    const stamp = meta.ts.replace(/[:.]/g, '-');
    fs.writeFileSync(path.join(historyDir, `${stamp}.log`), normalized, 'utf8');

    const existing = fs
      .readdirSync(historyDir)
      .filter((f) => f.endsWith('.log'))
      .sort();
    while (existing.length > MAX_VAULT_HISTORY) {
      const oldest = existing.shift();
      if (oldest) fs.rmSync(path.join(historyDir, oldest), { force: true });
    }
  } catch {
    // Vault persistence must never crash agent commands in read-only/workspace sandboxes
    meta.vaulted = false;
  }

  return meta;
}

export function queryVault({ action = 'info', pattern = '', count = 30, stateDir } = {}) {
  const vaultDir = getVaultDir(stateDir);
  const logPath = path.join(vaultDir, 'latest.log');
  const metaPath = path.join(vaultDir, 'latest.meta.json');

  if (!fs.existsSync(logPath) || !fs.existsSync(metaPath)) {
    return '[Vault] Empty — no command output stored yet.';
  }

  let meta;
  try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); }
  catch { return '[Vault] Unreadable metadata. Verify the latest run before using it.'; }
  if (action === 'info') {
    return `[Vault] cmd="${meta.command}" | exit=${meta.exitCode} | lines=${meta.totalLines} | tokens~${meta.totalTokens} | ts=${meta.ts}`;
  }

  const lines = fs.readFileSync(logPath, 'utf8').split('\n');
  const safeCount = Math.max(1, Math.min(200, Number(count) || 30));

  if (action === 'head') {
    return lines
      .slice(0, safeCount)
      .map((line, idx) => `L${idx + 1}: ${line}`)
      .join('\n');
  }

  if (action === 'tail') {
    const startIdx = Math.max(0, lines.length - safeCount);
    return lines
      .slice(startIdx)
      .map((line, idx) => `L${startIdx + idx + 1}: ${line}`)
      .join('\n');
  }

  if (action === 'grep') {
    if (!pattern) return '[Vault] Error: grep requires a search pattern.';
    let regex;
    try {
      regex = new RegExp(pattern, 'i');
    } catch {
      const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      regex = new RegExp(escaped, 'i');
    }
    const matches = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (regex.test(lines[i])) {
        matches.push(`L${i + 1}: ${lines[i]}`);
        if (matches.length >= safeCount) break;
      }
    }
    return matches.length > 0
      ? matches.join('\n')
      : `[Vault] 0 matches for "${pattern}" across ${lines.length} lines.`;
  }

  return `[Vault] Unknown action "${action}". Valid: info, grep <pattern>, tail [N], head [N].`;
}
