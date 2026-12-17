import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { estimateTokens, formatCompactNumber, resolveStateDir } from './tokens.mjs';
import { readLedger } from './ledger.mjs';

const FILLER_REPLACEMENTS = [
  [/\bPlease make sure that you always\b/gi, 'Always'],
  [/\bIt is important to note that you should never\b/gi, 'Never'],
  [/\bIt is important to note that\b/gi, 'Note:'],
  [/\bIn order to\b/g, 'To'],
  [/\bin order to\b/g, 'to'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\bat all times without any exception\b/gi, 'always'],
  [/\bcarefully without any exception\b/gi, 'strictly'],
  [/\bMake sure to always\b/gi, 'Always'],
  [/\bYou should always remember to\b/gi, 'Always'],
];

function collectRuleCandidates(homeDir, workspaceDir) {
  const candidates = [];
  const pushFile = (filePath, scope) => {
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      candidates.push({ filePath, scope });
    }
  };
  const pushDirMd = (dirPath, scope) => {
    if (!fs.existsSync(dirPath)) return;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (entry.isFile() && /\.(md|mdc)$/i.test(entry.name)) {
        candidates.push({ filePath: path.join(dirPath, entry.name), scope });
      }
    }
  };

  pushDirMd(path.join(homeDir, '.gemini', 'config', 'rules'), 'global:gemini');
  pushFile(path.join(homeDir, '.gemini', 'GEMINI.md'), 'global:gemini');
  pushFile(path.join(homeDir, '.codex', 'AGENTS.md'), 'global:codex');
  pushFile(path.join(homeDir, '.claude', 'CLAUDE.md'), 'global:claude');
  pushFile(path.join(homeDir, '.copilot', 'copilot-instructions.md'), 'global:copilot');
  pushFile(path.join(homeDir, '.config', 'opencode', 'AGENTS.md'), 'global:opencode');

  if (workspaceDir && path.resolve(workspaceDir) !== path.resolve(homeDir)) {
    const ws = path.resolve(workspaceDir);
    pushFile(path.join(ws, 'AGENTS.md'), 'workspace');
    pushFile(path.join(ws, 'CLAUDE.md'), 'workspace');
    pushFile(path.join(ws, 'GEMINI.md'), 'workspace');
    pushFile(path.join(ws, '.windsurfrules'), 'workspace');
    pushFile(path.join(ws, '.clinerules'), 'workspace');
    pushFile(path.join(ws, '.github', 'copilot-instructions.md'), 'workspace:copilot');
    pushDirMd(path.join(ws, '.agents', 'rules'), 'workspace:agents');
    pushDirMd(path.join(ws, '.cursor', 'rules'), 'workspace:cursor');
  }

  return candidates;
}

function countConfiguredMcpServers(homeDir, workspaceDir) {
  const mcpConfigs = [
    path.join(homeDir, '.gemini', 'config', 'mcp_config.json'),
    path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'),
    path.join(homeDir, '.claude.json'),
    path.join(homeDir, '.claude', 'settings.json'),
    path.join(homeDir, '.cursor', 'mcp.json'),
    path.join(homeDir, '.codeium', 'windsurf', 'mcp_config.json'),
  ];
  if (process.platform === 'win32' && process.env.APPDATA) {
    mcpConfigs.push(path.join(process.env.APPDATA, 'Claude', 'claude_desktop_config.json'));
  } else if (process.platform === 'darwin') {
    mcpConfigs.push(path.join(homeDir, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'));
  } else {
    mcpConfigs.push(path.join(homeDir, '.config', 'Claude', 'claude_desktop_config.json'));
  }
  if (workspaceDir) {
    mcpConfigs.push(path.join(path.resolve(workspaceDir), '.mcp.json'));
  }

  const names = new Set();
  for (const cfgPath of mcpConfigs) {
    if (!fs.existsSync(cfgPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      const servers = parsed.mcpServers || parsed.servers || {};
      for (const key of Object.keys(servers)) names.add(key);
    } catch {
      // ignore invalid json
    }
  }

  // Also count [mcp_servers.<name>] entries in ~/.codex/config.toml
  const codexToml = path.join(homeDir, '.codex', 'config.toml');
  if (fs.existsSync(codexToml)) {
    try {
      const raw = fs.readFileSync(codexToml, 'utf8');
      for (const m of raw.matchAll(/^\[mcp_servers\.([^\]]+)\]/gm)) {
        names.add(m[1].trim());
      }
    } catch {
      // ignore
    }
  }

  return names.size;
}

export function auditEnvironment({ homeDir = os.homedir(), workspaceDir = process.cwd(), stateDir } = {}) {
  const candidates = collectRuleCandidates(homeDir, workspaceDir);
  const items = [];
  const warnings = [];
  let totalPerTurnTokens = 0;

  for (const { filePath, scope } of candidates) {
    const content = fs.readFileSync(filePath, 'utf8');
    let tokens = estimateTokens(content);

    // Check @file force-load references (e.g., @RTK.md in CLAUDE.md)
    const forceLoads = content.match(/(?:^|\s)@([A-Za-z0-9_./-]+\.md)\b/g) || [];
    for (const rawRef of forceLoads) {
      const refRel = rawRef.trim().slice(1);
      const refFull = path.resolve(path.dirname(filePath), refRel);
      let refTokens = 0;
      if (fs.existsSync(refFull) && fs.statSync(refFull).isFile()) {
        refTokens = estimateTokens(fs.readFileSync(refFull, 'utf8'));
        tokens += refTokens;
      }
      warnings.push(
        `Force-load "@${refRel}" in ${path.basename(filePath)} injects +${refTokens} tokens unconditionally every turn.`
      );
    }

    if (tokens > 600) {
      warnings.push(
        `High per-turn rule cost: ${filePath} (~${tokens} tok/turn). Consider: ats compress-rule "${filePath}" --write`
      );
    }

    totalPerTurnTokens += tokens;
    items.push({
      scope,
      filePath,
      bytes: Buffer.byteLength(content, 'utf8'),
      tokens,
    });
  }

  const mcpServerCount = countConfiguredMcpServers(homeDir, workspaceDir);
  if (mcpServerCount > 6) {
    warnings.push(
      `${mcpServerCount} MCP servers configured globally — prefer lazy-loaded or workspace-scoped MCP configs to avoid schema token tax.`
    );
  }

  const ledger = readLedger(stateDir);
  items.sort((a, b) => b.tokens - a.tokens);

  const lines = [
    '=== Apex Token Shield :: Context & Rule Audit ===',
    `Per-Turn Always-On Rule Tax : ~${formatCompactNumber(totalPerTurnTokens)} tokens/turn across ${items.length} file(s)`,
    `Configured MCP Servers      : ${mcpServerCount}`,
    `Cumulative CLI Tokens Saved : ~${formatCompactNumber(ledger.totalSavedTokens)} tokens (${ledger.totalCalls} intercepted calls)`,
    '',
    'Top Always-On Instruction Files:',
  ];

  if (items.length === 0) {
    lines.push('  (none detected)');
  } else {
    for (const item of items) {
      lines.push(`  - [${item.scope}] ${item.filePath} -> ~${item.tokens} tok (${item.bytes} B)`);
    }
  }

  if (warnings.length > 0) {
    lines.push('', 'Optimization Advisories:');
    for (const w of warnings) {
      lines.push(`  ! ${w}`);
    }
  }

  return {
    totalPerTurnTokens,
    mcpServerCount,
    items,
    warnings,
    ledger,
    formatted: lines.join('\n'),
  };
}

export function formatGainReport(stateDir) {
  const ledger = readLedger(stateDir);
  const ratio =
    ledger.totalRawTokens > 0
      ? ((ledger.totalSavedTokens / ledger.totalRawTokens) * 100).toFixed(1)
      : '0.0';

  const lines = [
    '=== Apex Token Shield :: Empirical Token Gain ===',
    `Intercepted Operations : ${ledger.totalCalls}`,
    `Raw Context Prevented  : ~${formatCompactNumber(ledger.totalRawTokens)} tokens`,
    `Compact Context Emitted: ~${formatCompactNumber(ledger.totalOutTokens)} tokens`,
    `Net Tokens Saved       : ~${formatCompactNumber(ledger.totalSavedTokens)} tokens (${ratio}% reduction)`,
  ];

  const cmds = Object.entries(ledger.byCommand);
  if (cmds.length > 0) {
    lines.push('', 'By Subcommand:');
    for (const [cmd, stats] of cmds.sort((a, b) => b[1].savedTokens - a[1].savedTokens)) {
      const pct = stats.rawTokens > 0 ? ((stats.savedTokens / stats.rawTokens) * 100).toFixed(1) : '0.0';
      lines.push(
        `  - ${cmd.padEnd(10)} : ${String(stats.calls).padStart(4)} calls | saved ~${formatCompactNumber(stats.savedTokens)} tok (${pct}%)`
      );
    }
  }

  return lines.join('\n');
}

export function compressMarkdownRule(filePath, { writeChanges = false, backupDir, stateDir } = {}) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Rule file not found: ${filePath}`);
  }

  const original = fs.readFileSync(resolved, 'utf8');
  const lines = original.replace(/\r\n/g, '\n').split('\n');

  const out = [];
  let inFence = false;
  let prevBlank = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      out.push(line);
      prevBlank = false;
      continue;
    }

    // Never touch a single character inside fenced code blocks
    if (inFence) {
      out.push(line);
      continue;
    }

    // Strip decorative horizontal dividers (---, ====, ****) outside code blocks
    if (/^(?:-{3,}|={3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      continue;
    }

    if (trimmed.length === 0) {
      if (!prevBlank && out.length > 0) {
        out.push('');
        prevBlank = true;
      }
      continue;
    }

    let compactLine = line.replace(/[ \t]+$/g, '');
    for (const [pattern, replacement] of FILLER_REPLACEMENTS) {
      compactLine = compactLine.replace(pattern, replacement);
    }

    out.push(compactLine);
    prevBlank = false;
  }

  const compressedContent = out.join('\n').trim() + '\n';
  const beforeTokens = estimateTokens(original);
  const afterTokens = estimateTokens(compressedContent);

  let backupPath = null;
  if (writeChanges) {
    const targetBackupDir =
      backupDir || path.join(resolveStateDir(stateDir), 'backups', 'compressed-rules');
    fs.mkdirSync(targetBackupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupPath = path.join(targetBackupDir, `${stamp}-${path.basename(resolved)}`);
    fs.writeFileSync(backupPath, original, 'utf8');
    fs.writeFileSync(resolved, compressedContent, 'utf8');
  }

  return {
    filePath: resolved,
    backupPath,
    beforeTokens,
    afterTokens,
    savedTokens: Math.max(0, beforeTokens - afterTokens),
    compressedContent,
  };
}

function commandOnPath(binName, envPath = process.env.PATH || '') {
  const exts = process.platform === 'win32' ? ['.cmd', '.exe', '.bat', ''] : [''];
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, `${binName}${ext}`);
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        // unreadable PATH entry
      }
    }
  }
  return null;
}

export function extractShieldBlock(content) {
  const normalized = String(content ?? '').replace(/\r\n/g, '\n');
  const startMarker = '<!-- APEX-TOKEN-SHIELD:START -->';
  const endMarker = '<!-- APEX-TOKEN-SHIELD:END -->';
  const startIdx = normalized.indexOf(startMarker);
  const endIdx = normalized.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return null;
  return normalized.slice(startIdx + startMarker.length, endIdx).trim();
}

/**
 * Diagnose why a user may see no token savings: CLI not on PATH, CLI never
 * invoked, kernel block missing or oversized, or stale skill copies.
 */
export function doctorEnvironment({ homeDir = os.homedir(), workspaceDir = process.cwd(), stateDir } = {}) {
  const checks = [];
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  checks.push({
    id: 'node',
    ok: nodeMajor >= 18,
    detail: `node ${process.versions.node}`,
    fix: nodeMajor >= 18 ? null : 'Upgrade Node to 18 or newer.',
  });

  const atsPath = commandOnPath('ats');
  checks.push({
    id: 'ats-on-path',
    ok: Boolean(atsPath),
    detail: atsPath || '`ats` is not on PATH',
    fix: atsPath
      ? null
      : 'Reinstall with `npx -y apex-token-shield --agent <tool>`, or add the shim directory to PATH. Until this passes CLI commands resolve via absolute node path or fail as "command not found".',
  });

  const ledger = readLedger(stateDir);
  checks.push({
    id: 'cli-actually-used',
    ok: ledger.totalCalls > 0,
    detail: ledger.totalCalls > 0 ? `${ledger.totalCalls} calls recorded` : 'ledger is empty — the CLI/MCP has never run on this machine',
    fix:
      ledger.totalCalls > 0
        ? null
        : 'No calls recorded yet. Verify the always-on block is installed, `ats` resolves, or connect the MCP server (`ats mcp`) in your desktop app.',
  });

  const audit = auditEnvironment({ homeDir, workspaceDir, stateDir });
  const kernelEntries = [];
  for (const item of audit.items) {
    if (!fs.existsSync(item.filePath)) continue;
    const raw = fs.readFileSync(item.filePath, 'utf8');
    const block = extractShieldBlock(raw);
    if (block !== null) {
      kernelEntries.push({
        filePath: item.filePath,
        blockTokens: estimateTokens(block),
        fileTokens: item.tokens,
      });
    }
  }

  checks.push({
    id: 'kernel-installed',
    ok: kernelEntries.length > 0,
    detail:
      kernelEntries.length > 0
        ? `${kernelEntries.length} file(s) (${kernelEntries[0].filePath}${kernelEntries.length > 1 ? `, +${kernelEntries.length - 1} more` : ''})`
        : 'no always-on block found in any agent instruction file',
    fix: kernelEntries.length > 0 ? null : 'Run the installer for your agent (--all / --agent <tool> / --project <dir>).',
  });

  const heaviest = kernelEntries.reduce((max, cur) => (cur.blockTokens > (max?.blockTokens ?? -1) ? cur : max), null);
  const kernelTokens = heaviest ? heaviest.blockTokens : 0;
  const inflatedByPath = kernelTokens > 70 && !atsPath;
  checks.push({
    id: 'kernel-budget',
    ok: kernelEntries.length > 0 && kernelTokens <= 70,
    detail:
      kernelEntries.length === 0
        ? 'not installed'
        : inflatedByPath
          ? `${kernelTokens} tokens/turn in shield block (includes absolute CLI path because \`ats\` is not on PATH)`
          : `${kernelTokens} tokens/turn in shield block (max across ${kernelEntries.length} file(s))`,
    fix:
      kernelEntries.length === 0
        ? 'Install Apex Token Shield first.'
        : kernelTokens <= 70
          ? null
          : inflatedByPath
            ? 'Add `ats` to PATH and reinstall so the block drops under 70 tokens/turn.'
            : `Reinstall to refresh the oversized block in ${heaviest.filePath} (budget: <=70 tokens/turn).`,
  });

  // Check if deployed skill copies match the engine's canonical SKILL.md
  const resolvedState = resolveStateDir(stateDir);
  const engineSkillPath = path.join(resolvedState, 'skills', 'using-token-shield', 'SKILL.md');
  const staleSkills = [];
  if (fs.existsSync(engineSkillPath)) {
    const canonical = fs.readFileSync(engineSkillPath, 'utf8').replace(/\r\n/g, '\n');
    const skillLocations = [
      path.join(homeDir, '.agents', 'skills', 'using-token-shield', 'SKILL.md'),
      path.join(homeDir, '.gemini', 'config', 'skills', 'using-token-shield', 'SKILL.md'),
      path.join(homeDir, '.claude', 'skills', 'using-token-shield', 'SKILL.md'),
      path.join(homeDir, '.codex', 'skills', 'using-token-shield', 'SKILL.md'),
      path.join(homeDir, '.config', 'opencode', 'skills', 'using-token-shield', 'SKILL.md'),
    ];
    for (const loc of skillLocations) {
      if (!fs.existsSync(loc)) continue;
      const cur = fs.readFileSync(loc, 'utf8').replace(/\r\n/g, '\n');
      if (cur !== canonical) staleSkills.push(loc);
    }
    checks.push({
      id: 'skill-sync',
      ok: staleSkills.length === 0,
      detail:
        staleSkills.length === 0
          ? 'all installed SKILL.md copies match engine'
          : `${staleSkills.length} stale copy(s): ${staleSkills.join(', ')}`,
      fix:
        staleSkills.length === 0
          ? null
          : 'Re-run the installer (--all or --agent <tool>) to sync outdated SKILL.md copies.',
    });
  }

  return { checks, kernelTokens, staleSkills, ledger, audit, formatted: formatDoctor(checks) };
}

export function formatDoctor(checks) {
  const lines = ['=== Apex Token Shield :: Doctor ==='];
  for (const c of checks) {
    lines.push(`${c.ok ? 'PASS' : 'FAIL'}  ${c.id.padEnd(18)} ${c.detail}`);
  }
  const failing = checks.filter((c) => !c.ok);
  if (failing.length === 0) {
    lines.push('', 'All checks passed.');
  } else {
    lines.push('', 'Fixes:');
    for (const c of failing) lines.push(`  - ${c.fix}`);
  }
  return lines.join('\n');
}
