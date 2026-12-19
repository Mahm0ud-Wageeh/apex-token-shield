import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { estimateTokens, isLockOrGeneratedFile, resolveStateDir } from './tokens.mjs';
import { queryVault } from './ledger.mjs';

function runGit(args, cwd) {
  const proc = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (proc.status !== 0) return '';
  return (proc.stdout || '').trim();
}

function readLatestVaultSignal(stateDir) {
  const vaultMetaPath = path.join(resolveStateDir(stateDir), 'vault', 'latest.meta.json');
  if (!fs.existsSync(vaultMetaPath)) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(vaultMetaPath, 'utf8'));
    if (!meta || !meta.command) return null;
    let hitLines = [];
    if (meta.exitCode !== 0) {
      const errHits = queryVault({
        action: 'grep',
        pattern: 'FAIL|ERROR|AssertionError|TypeError|SyntaxError|Exception|Traceback',
        count: 5,
        stateDir,
      });
      hitLines = errHits
        .split('\n')
        .slice(1)
        .filter((l) => l.trim() && !l.startsWith('  (no lines'))
        .slice(0, 4);
    }
    return {
      command: meta.command,
      exitCode: meta.exitCode,
      totalLines: meta.totalLines,
      hitLines,
    };
  } catch {
    return null;
  }
}

/**
 * Generate an ultra-compact (<= ~250-token) session handoff brief so a user
 * can start a brand-new desktop/IDE chat with zero dead context while keeping
 * exact repo state, changed files, recent commits, and the last failure trace.
 */
export function generateHandoff({
  cwd = process.cwd(),
  stateDir,
  note = '',
  writeToFile = false,
} = {}) {
  const root = path.resolve(cwd);
  const repoName = path.basename(root);
  const lines = [`# Session Handoff :: ${repoName}`];

  if (note && note.trim()) {
    lines.push(`Goal: ${note.trim()}`);
  }

  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], root);
  if (branch) {
    const recent = runGit(['log', '-n', '3', '--oneline'], root);
    lines.push(`Branch: ${branch}`);
    if (recent) {
      lines.push('Recent commits:');
      for (const c of recent.split('\n').slice(0, 3)) {
        lines.push(`  - ${c.trim().slice(0, 100)}`);
      }
    }

    const statusRaw = runGit(['status', '--short'], root);
    if (statusRaw) {
      const entries = statusRaw.split('\n').filter(Boolean);
      const sourceEntries = [];
      let lockCount = 0;
      for (const entry of entries) {
        const filePart = entry.slice(3).trim();
        if (isLockOrGeneratedFile(filePart)) {
          lockCount += 1;
        } else {
          sourceEntries.push(entry.trim());
        }
      }
      const shown = sourceEntries.slice(0, 12);
      const extra = sourceEntries.length - shown.length;
      lines.push(`Modified (${entries.length}${lockCount > 0 ? `, ${lockCount} lock/gen omitted` : ''}):`);
      for (const s of shown) lines.push(`  ${s}`);
      if (extra > 0) lines.push(`  ... +${extra} more files`);
    } else {
      lines.push('Working tree: clean');
    }

    const diffStat = runGit(['diff', '--stat', '--no-color'], root);
    if (diffStat) {
      const statLines = diffStat
        .split('\n')
        .filter((l) => !isLockOrGeneratedFile(l.split('|')[0]?.trim() || ''))
        .slice(0, 8);
      if (statLines.length > 0) {
        lines.push('Unstaged diff stat:');
        for (const sl of statLines) lines.push(`  ${sl.trim()}`);
      }
    }
  } else {
    lines.push('Git: not a git repository');
  }

  const vault = process.env.APEX_TOKEN_SHIELD_PRIVATE === '1' ? null : readLatestVaultSignal(stateDir);
  if (vault) {
    lines.push(`Last vaulted run: \`${vault.command}\` (exit=${vault.exitCode}, ${vault.totalLines}L)`);
    for (const hl of vault.hitLines) {
      lines.push(`  ${hl.trim().slice(0, 110)}`);
    }
  }

  lines.push('Next: read only target blocks with `ats ctx <file> <sym1,sym2>` (or MCP `ats_ctx`).');

  const content = lines.join('\n');
  const tokens = estimateTokens(content);
  let handoffPath = null;

  if (writeToFile && fs.statSync(path.join(root, '.git'), { throwIfNoEntry: false })?.isDirectory()) {
    const infoDir = path.join(root, '.git', 'info');
    fs.mkdirSync(infoDir, { recursive: true });
    handoffPath = path.join(infoDir, 'apex-handoff.md');
    fs.writeFileSync(handoffPath, content + '\n', 'utf8');
  }

  return { content, tokens, handoffPath };
}
