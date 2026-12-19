import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateRepoMap } from './repo-map.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(__dirname, '..');
const PACKAGE_VERSION = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version;

export const MARKER_START = '<!-- APEX-TOKEN-SHIELD:START -->';
export const MARKER_END = '<!-- APEX-TOKEN-SHIELD:END -->';

const AGENT_ALIASES = {
  antigravity: 'antigravity',
  gemini: 'antigravity',
  'antigravity-gemini': 'antigravity',
  claude: 'claude',
  'claude-code': 'claude',
  codex: 'codex',
  'openai-codex': 'codex',
  copilot: 'copilot',
  'github-copilot': 'copilot',
  opencode: 'opencode',
  'open-code': 'opencode',
  universal: 'universal',
  agents: 'universal',
};

export function normalizeAgentName(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return AGENT_ALIASES[key] || null;
}

export function detectAvailableAgents(homeDir = os.homedir(), env = process.env) {
  const resolvedHome = path.resolve(homeDir);
  const installed = [];

  if (fs.existsSync(path.join(resolvedHome, '.gemini'))) installed.push('antigravity');
  if (fs.existsSync(path.join(resolvedHome, '.claude'))) installed.push('claude');
  if (fs.existsSync(path.join(resolvedHome, '.codex'))) installed.push('codex');
  if (fs.existsSync(path.join(resolvedHome, '.copilot'))) installed.push('copilot');
  if (fs.existsSync(path.join(resolvedHome, '.config', 'opencode'))) installed.push('opencode');
  if (fs.existsSync(path.join(resolvedHome, '.agents'))) installed.push('universal');

  let currentAgent = null;
  if (env.OPENCODE || env.OPENCODE_CLIENT || env.OPENCODE_CONFIG) {
    currentAgent = 'opencode';
  } else if (env.CLAUDECODE || env.CLAUDE_PROJECT_DIR) {
    currentAgent = 'claude';
  } else if (env.CODEX_SANDBOX || env.CODEX_HOME || env.OPENAI_CODEX) {
    currentAgent = 'codex';
  } else if (env.ANTIGRAVITY_AGENT || env.GEMINI_CLI) {
    currentAgent = 'antigravity';
  } else if (env.COPILOT_AGENT || env.GITHUB_COPILOT) {
    currentAgent = 'copilot';
  } else if (installed.length === 1 && installed[0] !== 'universal') {
    currentAgent = installed[0];
  }

  return { installed, currentAgent };
}

function copyDirRecursive(srcDir, destDir) {
  if (path.resolve(srcDir) === path.resolve(destDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function backupFileIfExists(filePath, backupRoot, manifestList) {
  if (!fs.existsSync(filePath)) return;
  fs.mkdirSync(backupRoot, { recursive: true });
  const safeName = filePath.replace(/[:\\/]/g, '_');
  const dest = path.join(backupRoot, safeName);
  fs.copyFileSync(filePath, dest);
  manifestList.push({ original: filePath, backup: dest });
}

export function upsertDelimitedBlock(existingText, blockBody) {
  const normalized = String(existingText ?? '').replace(/\r\n/g, '\n');
  const wrapped = `${MARKER_START}\n${blockBody.trim()}\n${MARKER_END}`;

  const startIdx = normalized.indexOf(MARKER_START);
  const endIdx = normalized.indexOf(MARKER_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = normalized.slice(0, startIdx);
    const after = normalized.slice(endIdx + MARKER_END.length);
    return (before + wrapped + after).replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  const trimmedExisting = normalized.trimEnd();
  if (trimmedExisting.length === 0) {
    return wrapped + '\n';
  }
  return `${trimmedExisting}\n\n${wrapped}\n`;
}

export function removeDelimitedBlock(existingText) {
  const normalized = String(existingText ?? '').replace(/\r\n/g, '\n');
  const startIdx = normalized.indexOf(MARKER_START);
  const endIdx = normalized.indexOf(MARKER_END);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) return normalized;

  const before = normalized.slice(0, startIdx).trimEnd();
  const after = normalized.slice(endIdx + MARKER_END.length).trimStart();
  if (!before && !after) return '';
  if (!before) return `${after}\n`;
  if (!after) return `${before}\n`;
  return `${before}\n\n${after}\n`;
}

function writeCliShims(binDir, atsMjsPath) {
  fs.mkdirSync(binDir, { recursive: true });
  const cmdShimPath = path.join(binDir, 'ats.cmd');
  const shShimPath = path.join(binDir, 'ats');

  const winTarget = atsMjsPath.replace(/\//g, '\\');
  fs.writeFileSync(cmdShimPath, `@echo off\r\nnode "${winTarget}" %*\r\n`, 'utf8');
  fs.writeFileSync(
    shShimPath,
    `#!/usr/bin/env sh\nexec node "${atsMjsPath.replace(/\\/g, '/')}" "$@"\n`,
    'utf8'
  );
  try {
    fs.chmodSync(shShimPath, 0o755);
  } catch {
    // chmod may be a no-op on Windows NTFS
  }
  return { cmdShimPath, shShimPath };
}

/**
 * Put `ats` on PATH, or say clearly why it is not.
 *
 * v1 skipped this silently when no candidate directory already existed or was
 * already on PATH, then wrote an instruction block telling the agent to run a
 * command that did not resolve. The agent got "command not found", fell back to
 * full reads, and the user saw no savings with no way to find out why.
 */
function tryInstallInstantPathShim(homeDir, atsMjsPath) {
  const isHome = path.resolve(homeDir) === path.resolve(os.homedir());
  const candidates = [];
  if (process.platform === 'win32') {
    if (isHome && process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, 'npm'));
    candidates.push(path.join(homeDir, 'AppData', 'Roaming', 'npm'));
  } else {
    candidates.push(path.join(homeDir, '.local', 'bin'));
    candidates.push(path.join(homeDir, 'bin'));
  }

  const pathEntries = (process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)
    .map((p) => path.resolve(p));

  const onPath = [];
  const createdFiles = [];
  let pathHint = null;

  for (const dir of candidates) {
    const alreadyThere = fs.existsSync(dir);
    if (!alreadyThere && !isHome) continue;

    const cmdFile = path.join(dir, 'ats.cmd');
    const shFile = path.join(dir, 'ats');

    // Never overwrite a shim that belongs to something else.
    const foreign =
      (fs.existsSync(shFile) && !fs.readFileSync(shFile, 'utf8').includes('apex-token-shield')) ||
      (fs.existsSync(cmdFile) && !fs.readFileSync(cmdFile, 'utf8').includes('apex-token-shield'));
    if (foreign) continue;

    try {
      if (!alreadyThere) fs.mkdirSync(dir, { recursive: true });
      const { cmdShimPath, shShimPath } = writeCliShims(dir, atsMjsPath);
      createdFiles.push(cmdShimPath, shShimPath);
      if (pathEntries.includes(path.resolve(dir))) {
        onPath.push(dir);
      } else if (!pathHint) {
        pathHint =
          process.platform === 'win32'
            ? `Add ${dir} to your PATH (System Properties -> Environment Variables), then reopen the terminal.`
            : `Add this to your shell profile, then reopen the terminal: export PATH="${dir}:$PATH"`;
      }
      if (onPath.length > 0) break;
    } catch {
      // Directory not writable; try the next candidate.
    }
  }

  return { shims: createdFiles, onPath, pathHint };
}

function getDesktopMcpTargets(homeDir) {
  const targets = [
    { agent: 'cursor-mcp', configPath: path.join(homeDir, '.cursor', 'mcp.json'), detectDir: path.join(homeDir, '.cursor') },
    { agent: 'windsurf-mcp', configPath: path.join(homeDir, '.codeium', 'windsurf', 'mcp_config.json'), detectDir: path.join(homeDir, '.codeium', 'windsurf') },
    { agent: 'antigravity-mcp', configPath: path.join(homeDir, '.gemini', 'antigravity', 'mcp_config.json'), detectDir: path.join(homeDir, '.gemini', 'antigravity') },
  ];
  if (process.platform === 'win32' && process.env.APPDATA && path.resolve(homeDir) === path.resolve(os.homedir())) {
    const claudeDir = path.join(process.env.APPDATA, 'Claude');
    targets.unshift({ agent: 'claude-desktop-mcp', configPath: path.join(claudeDir, 'claude_desktop_config.json'), detectDir: claudeDir });
  } else if (process.platform === 'darwin') {
    const claudeDir = path.join(homeDir, 'Library', 'Application Support', 'Claude');
    targets.unshift({ agent: 'claude-desktop-mcp', configPath: path.join(claudeDir, 'claude_desktop_config.json'), detectDir: claudeDir });
  } else {
    const claudeDir = path.join(homeDir, '.config', 'Claude');
    targets.unshift({ agent: 'claude-desktop-mcp', configPath: path.join(claudeDir, 'claude_desktop_config.json'), detectDir: claudeDir });
  }
  return targets;
}

const TOML_MCP_START = '# APEX-TOKEN-SHIELD:MCP:START';
const TOML_MCP_END = '# APEX-TOKEN-SHIELD:MCP:END';

function upsertTomlBlock(existingText, blockBody) {
  const normalized = String(existingText ?? '').replace(/\r\n/g, '\n');
  const wrapped = `${TOML_MCP_START}\n${blockBody.trim()}\n${TOML_MCP_END}`;
  const startIdx = normalized.indexOf(TOML_MCP_START);
  const endIdx = normalized.indexOf(TOML_MCP_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = normalized.slice(0, startIdx);
    const after = normalized.slice(endIdx + TOML_MCP_END.length);
    return (before + wrapped + after).replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
  const trimmed = normalized.trimEnd();
  return trimmed ? `${trimmed}\n\n${wrapped}\n` : `${wrapped}\n`;
}

function removeTomlBlock(existingText) {
  const normalized = String(existingText ?? '').replace(/\r\n/g, '\n');
  const startIdx = normalized.indexOf(TOML_MCP_START);
  const endIdx = normalized.indexOf(TOML_MCP_END);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) return normalized;
  const before = normalized.slice(0, startIdx).trimEnd();
  const after = normalized.slice(endIdx + TOML_MCP_END.length).trimStart();
  if (!before && !after) return '';
  if (!before) return `${after}\n`;
  if (!after) return `${before}\n`;
  return `${before}\n\n${after}\n`;
}

function installDesktopMcpConfigs({ homeDir, atsMjsPath, backupRoot, backups, installedTargets, dryRun }) {
  const targets = getDesktopMcpTargets(homeDir);
  const normalizedAts = atsMjsPath.replace(/\\/g, '/');
  const serverEntry = {
    command: 'node',
    args: [normalizedAts, 'mcp'],
  };

  for (const t of targets) {
    if (!fs.existsSync(t.detectDir)) continue;
    if (!dryRun) {
      backupFileIfExists(t.configPath, backupRoot, backups);
      let cfg = {};
      if (fs.existsSync(t.configPath)) {
        try {
          cfg = JSON.parse(fs.readFileSync(t.configPath, 'utf8'));
        } catch {
          continue; // Never clobber malformed user JSON
        }
      }
      if (!cfg.mcpServers || typeof cfg.mcpServers !== 'object') cfg.mcpServers = {};
      cfg.mcpServers['apex-token-shield'] = serverEntry;
      fs.writeFileSync(t.configPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
    }
    installedTargets.push({ agent: t.agent, type: 'mcp', path: t.configPath });
  }

  // OpenAI Codex Desktop/CLI (~/.codex/config.toml)
  const codexDir = path.join(homeDir, '.codex');
  if (fs.existsSync(codexDir)) {
    const codexToml = path.join(codexDir, 'config.toml');
    const tomlBlock = [
      '[mcp_servers.apex-token-shield]',
      'command = "node"',
      `args = ["${normalizedAts}", "mcp"]`,
    ].join('\n');
    if (!dryRun) {
      backupFileIfExists(codexToml, backupRoot, backups);
      const existing = fs.existsSync(codexToml) ? fs.readFileSync(codexToml, 'utf8') : '';
      fs.writeFileSync(codexToml, upsertTomlBlock(existing, tomlBlock), 'utf8');
    }
    installedTargets.push({ agent: 'codex-mcp', type: 'mcp', path: codexToml });
  }
}

function removeDesktopMcpConfigs(homeDir, removed) {
  for (const t of getDesktopMcpTargets(homeDir)) {
    if (!fs.existsSync(t.configPath)) continue;
    try {
      const cfg = JSON.parse(fs.readFileSync(t.configPath, 'utf8'));
      if (cfg?.mcpServers && Object.prototype.hasOwnProperty.call(cfg.mcpServers, 'apex-token-shield')) {
        delete cfg.mcpServers['apex-token-shield'];
        fs.writeFileSync(t.configPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
        removed.push(`${t.configPath} (mcp:apex-token-shield)`);
      }
    } catch {
      // ignore invalid json
    }
  }

  const codexToml = path.join(homeDir, '.codex', 'config.toml');
  if (fs.existsSync(codexToml)) {
    const before = fs.readFileSync(codexToml, 'utf8');
    const after = removeTomlBlock(before);
    if (after !== before.replace(/\r\n/g, '\n')) {
      fs.writeFileSync(codexToml, after, 'utf8');
      removed.push(`${codexToml} (mcp:apex-token-shield)`);
    }
  }
}

function installClaudeHooks({ homeDir, hookMjsPath, backupRoot, backups, installedTargets, dryRun }) {
  const normalizedHook = hookMjsPath.replace(/\\/g, '/');

  // 1. Claude Code (~/.claude/settings.json)
  const claudeDir = path.join(homeDir, '.claude');
  if (fs.existsSync(claudeDir)) {
    const settingsPath = path.join(claudeDir, 'settings.json');
    const hookCommand = `node "${normalizedHook}" --rewrite`;

    if (!dryRun) {
      backupFileIfExists(settingsPath, backupRoot, backups);
      let cfg = {};
      if (fs.existsSync(settingsPath)) {
        try {
          cfg = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
        } catch {
          cfg = null;
        }
      }
      if (cfg) {
        if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};
        if (!Array.isArray(cfg.hooks.PreToolUse)) cfg.hooks.PreToolUse = [];
        cfg.hooks.PreToolUse = cfg.hooks.PreToolUse.filter(
          (entry) => !JSON.stringify(entry).includes('ats-hook.mjs')
        );
        cfg.hooks.PreToolUse.push({
          matcher: 'Read|Bash',
          hooks: [{ type: 'command', command: hookCommand }],
        });
        fs.writeFileSync(settingsPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
      }
    }
    installedTargets.push({ agent: 'claude-code-hook', type: 'hook', path: settingsPath });
  }

  // 2. OpenAI Codex Desktop/CLI (~/.codex/hooks.json)
  const codexDir = path.join(homeDir, '.codex');
  if (fs.existsSync(codexDir)) {
    const codexHooksPath = path.join(codexDir, 'hooks.json');
    const codexHookCmd = `node "${normalizedHook}"`;

    if (!dryRun) {
      backupFileIfExists(codexHooksPath, backupRoot, backups);
      let cfg = {};
      if (fs.existsSync(codexHooksPath)) {
        try {
          cfg = JSON.parse(fs.readFileSync(codexHooksPath, 'utf8'));
        } catch {
          cfg = null;
        }
      }
      if (cfg) {
        if (!cfg.hooks || typeof cfg.hooks !== 'object') cfg.hooks = {};
        if (!Array.isArray(cfg.hooks.PreToolUse)) cfg.hooks.PreToolUse = [];
        cfg.hooks.PreToolUse = cfg.hooks.PreToolUse.filter(
          (entry) => !JSON.stringify(entry).includes('ats-hook.mjs')
        );
        cfg.hooks.PreToolUse.push({
          hooks: [{ type: 'command', command: codexHookCmd, timeout: 5 }],
        });
        fs.writeFileSync(codexHooksPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
      }
    }
    installedTargets.push({ agent: 'codex-hook', type: 'hook', path: codexHooksPath });
  }
}

function removeClaudeHooks(homeDir, removed) {
  const hookFiles = [
    path.join(homeDir, '.claude', 'settings.json'),
    path.join(homeDir, '.codex', 'hooks.json'),
  ];
  for (const filePath of hookFiles) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const cfg = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (Array.isArray(cfg?.hooks?.PreToolUse)) {
        const before = cfg.hooks.PreToolUse.length;
        cfg.hooks.PreToolUse = cfg.hooks.PreToolUse.filter(
          (entry) => !JSON.stringify(entry).includes('ats-hook.mjs')
        );
        if (cfg.hooks.PreToolUse.length !== before) {
          fs.writeFileSync(filePath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
          removed.push(`${filePath} (hook:ats-hook)`);
        }
      }
    } catch {
      // ignore invalid json
    }
  }
}

export function renderKernelText(atsCommand = 'ats') {
  const templatePath = path.join(PACKAGE_ROOT, 'kernel', 'apex-kernel.md');
  const raw = fs.readFileSync(templatePath, 'utf8');
  return raw.replaceAll('{{ATS_CMD}}', atsCommand).trim();
}

function ensureGitExcludeEntry(projectDir, pattern) {
  const excludeFile = path.join(projectDir, '.git', 'info', 'exclude');
  if (!fs.existsSync(path.join(projectDir, '.git'))) return;
  fs.mkdirSync(path.dirname(excludeFile), { recursive: true });
  const cur = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
  if (!cur.split(/\r?\n/).includes(pattern)) {
    const prefix = cur && !cur.endsWith('\n') ? '\n' : '';
    fs.writeFileSync(excludeFile, `${cur}${prefix}${pattern}\n`, 'utf8');
  }
}

function deployProjectScope({ projectDir, kernelBody, skillSrcDir, backupRoot, backups, installedTargets, stateDir, dryRun }) {
  const ws = path.resolve(projectDir);

  // Self-contained project engine inside .agents/apex-token-shield
  const localEngineDir = path.join(ws, '.agents', 'apex-token-shield');
  const localAtsMjs = path.join(localEngineDir, 'bin', 'ats.mjs');

  if (!dryRun) {
    for (const folder of ['bin', 'src', 'kernel', 'skills', 'hooks', 'templates']) {
      copyDirRecursive(path.join(PACKAGE_ROOT, folder), path.join(localEngineDir, folder));
    }
    fs.copyFileSync(path.join(PACKAGE_ROOT, 'package.json'), path.join(localEngineDir, 'package.json'));
    writeCliShims(path.join(localEngineDir, 'bin'), localAtsMjs);
    ensureGitExcludeEntry(ws, '.agents/apex-token-shield/');
  }

  const localSkillDir = path.join(ws, '.agents', 'skills', 'using-token-shield');
  const localRuleFile = path.join(ws, '.agents', 'rules', 'apex-token-shield.md');
  if (!dryRun) {
    copyDirRecursive(skillSrcDir, localSkillDir);
    backupFileIfExists(localRuleFile, backupRoot, backups);
    fs.mkdirSync(path.dirname(localRuleFile), { recursive: true });
    fs.writeFileSync(localRuleFile, `${MARKER_START}\n${kernelBody}\n${MARKER_END}\n`, 'utf8');
  }
  installedTargets.push(
    { agent: 'project:agents-skill', type: 'project-skill', path: localSkillDir },
    { agent: 'project:agents-rule', type: 'project-rule', path: localRuleFile }
  );

  const wsDelimitedTargets = [
    { agent: 'project:agents-md', path: path.join(ws, 'AGENTS.md') },
    { agent: 'project:claude-md', path: path.join(ws, 'CLAUDE.md') },
    { agent: 'project:copilot', path: path.join(ws, '.github', 'copilot-instructions.md') },
    { agent: 'project:windsurf', path: path.join(ws, '.windsurfrules') },
    { agent: 'project:cline', path: path.join(ws, '.clinerules') },
  ];

  for (const target of wsDelimitedTargets) {
    if (!dryRun) {
      backupFileIfExists(target.path, backupRoot, backups);
      fs.mkdirSync(path.dirname(target.path), { recursive: true });
      const existing = fs.existsSync(target.path) ? fs.readFileSync(target.path, 'utf8') : '';
      fs.writeFileSync(target.path, upsertDelimitedBlock(existing, kernelBody), 'utf8');
    }
    installedTargets.push({ agent: target.agent, type: 'project-rule', path: target.path });
  }

  const cursorMdc = path.join(ws, '.cursor', 'rules', 'apex-token-shield.mdc');
  if (!dryRun) {
    backupFileIfExists(cursorMdc, backupRoot, backups);
    fs.mkdirSync(path.dirname(cursorMdc), { recursive: true });
    const template = fs.readFileSync(path.join(PACKAGE_ROOT, 'templates', 'cursor-apex-shield.mdc'), 'utf8');
    const frontmatter = template.split('## Apex Token Shield')[0];
    fs.writeFileSync(cursorMdc, frontmatter + kernelBody + '\n', 'utf8');
    generateRepoMap(ws, { stateDir });
  }
  installedTargets.push({ agent: 'project:cursor', type: 'project-rule', path: cursorMdc });
}

export function installApexShield({
  homeDir = os.homedir(),
  stateDir,
  scope = 'all', // 'all' | 'agents' | 'project'
  agents = [],
  workspaceDir = null,
  withMcp = false,
  withHooks = false,
  dryRun = false,
} = {}) {
  const resolvedHome = path.resolve(homeDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backups = [];
  const installedTargets = [];
  const skillSrcDir = path.join(PACKAGE_ROOT, 'skills', 'using-token-shield');

  // Mode 3: Strict Project-Folder-Only installation (touches ZERO global home folders!)
  if (scope === 'project') {
    if (!workspaceDir) {
      throw new Error('scope="project" requires workspaceDir (--project <folder>)');
    }
    const ws = path.resolve(workspaceDir);
    const projectStateDir = path.join(ws, '.agents', 'apex-token-shield');
    const backupRoot = path.join(projectStateDir, 'backups', stamp);
    const localAtsCommand = 'node ".agents/apex-token-shield/bin/ats.mjs"';
    const kernelBody = renderKernelText(localAtsCommand);

    deployProjectScope({
      projectDir: ws,
      kernelBody,
      skillSrcDir,
      backupRoot,
      backups,
      installedTargets,
      stateDir: projectStateDir,
      dryRun,
    });

    return {
      scope: 'project',
      stateDir: projectStateDir,
      atsCommand: localAtsCommand,
      instantShims: [],
      backupRoot: backups.length > 0 ? backupRoot : null,
      installedTargets,
    };
  }

  // Global Modes: scope === 'all' OR scope === 'agents'
  const resolvedState = path.resolve(stateDir || path.join(resolvedHome, '.apex-token-shield'));
  const backupRoot = path.join(resolvedState, 'backups', stamp);
  const installedAtsMjs = path.join(resolvedState, 'bin', 'ats.mjs');

  if (!dryRun) {
    for (const folder of ['bin', 'src', 'kernel', 'skills', 'hooks', 'templates']) {
      copyDirRecursive(path.join(PACKAGE_ROOT, folder), path.join(resolvedState, folder));
    }
    fs.copyFileSync(path.join(PACKAGE_ROOT, 'package.json'), path.join(resolvedState, 'package.json'));
    writeCliShims(path.join(resolvedState, 'bin'), installedAtsMjs);
  }

  const shimResult = dryRun
    ? { shims: [], onPath: [], pathHint: null }
    : tryInstallInstantPathShim(resolvedHome, installedAtsMjs);
  const instantShims = shimResult.shims;
  // Only promise `ats` when `ats` actually resolves. Otherwise the block carries
  // an absolute node invocation that works from any agent shell.
  const atsOnPath = shimResult.onPath.length > 0;
  const atsCommand = atsOnPath ? 'ats' : `node "${installedAtsMjs.replace(/\\/g, '/')}"`;

  const kernelBody = renderKernelText(atsCommand);

  const selectedSet = new Set(
    scope === 'agents'
      ? agents.map(normalizeAgentName).filter(Boolean)
      : ['universal', 'antigravity', 'codex', 'claude', 'copilot', 'opencode']
  );

  if (scope === 'agents' && selectedSet.size === 0) {
    throw new Error(
      'No valid agent specified for --agent. Valid names: antigravity (or gemini), claude, codex, copilot, opencode, universal'
    );
  }

  const shouldInstallAgent = (agentKey, rootDir) => {
    if (!selectedSet.has(agentKey)) return false;
    // When user explicitly selected an agent via --agent, create its config dir even if new
    if (scope === 'agents') return true;
    // In --all mode, always install universal ~/.agents, and install others if detected on disk
    return agentKey === 'universal' || fs.existsSync(rootDir);
  };

  // 1. Universal ~/.agents/skills
  const universalRoot = path.join(resolvedHome, '.agents');
  if (shouldInstallAgent('universal', universalRoot)) {
    const universalSkillDest = path.join(universalRoot, 'skills', 'using-token-shield');
    if (!dryRun) copyDirRecursive(skillSrcDir, universalSkillDest);
    installedTargets.push({ agent: 'universal-agents', type: 'skill', path: universalSkillDest });
  }

  // 2. Antigravity / Gemini (~/.gemini/config)
  const geminiRoot = path.join(resolvedHome, '.gemini');
  if (shouldInstallAgent('antigravity', geminiRoot)) {
    const geminiRule = path.join(geminiRoot, 'config', 'rules', 'apex-token-shield.md');
    const geminiSkill = path.join(geminiRoot, 'config', 'skills', 'using-token-shield');
    if (!dryRun) {
      backupFileIfExists(geminiRule, backupRoot, backups);
      fs.mkdirSync(path.dirname(geminiRule), { recursive: true });
      fs.writeFileSync(geminiRule, `${MARKER_START}\n${kernelBody}\n${MARKER_END}\n`, 'utf8');
      copyDirRecursive(skillSrcDir, geminiSkill);
    }
    installedTargets.push(
      { agent: 'antigravity-gemini', type: 'rule', path: geminiRule },
      { agent: 'antigravity-gemini', type: 'skill', path: geminiSkill }
    );
  }

  // 3. OpenAI Codex CLI (~/.codex)
  const codexRoot = path.join(resolvedHome, '.codex');
  if (shouldInstallAgent('codex', codexRoot)) {
    const codexAgentsMd = path.join(codexRoot, 'AGENTS.md');
    const codexSkill = path.join(codexRoot, 'skills', 'using-token-shield');
    if (!dryRun) {
      fs.mkdirSync(codexRoot, { recursive: true });
      backupFileIfExists(codexAgentsMd, backupRoot, backups);
      const existing = fs.existsSync(codexAgentsMd) ? fs.readFileSync(codexAgentsMd, 'utf8') : '';
      fs.writeFileSync(codexAgentsMd, upsertDelimitedBlock(existing, kernelBody), 'utf8');
      copyDirRecursive(skillSrcDir, codexSkill);
    }
    installedTargets.push(
      { agent: 'codex', type: 'rule', path: codexAgentsMd },
      { agent: 'codex', type: 'skill', path: codexSkill }
    );
  }

  // 4. Claude Code (~/.claude)
  const claudeRoot = path.join(resolvedHome, '.claude');
  if (shouldInstallAgent('claude', claudeRoot)) {
    const claudeMd = path.join(claudeRoot, 'CLAUDE.md');
    const claudeSkill = path.join(claudeRoot, 'skills', 'using-token-shield');
    if (!dryRun) {
      fs.mkdirSync(claudeRoot, { recursive: true });
      backupFileIfExists(claudeMd, backupRoot, backups);
      const existing = fs.existsSync(claudeMd) ? fs.readFileSync(claudeMd, 'utf8') : '';
      fs.writeFileSync(claudeMd, upsertDelimitedBlock(existing, kernelBody), 'utf8');
      copyDirRecursive(skillSrcDir, claudeSkill);
    }
    installedTargets.push(
      { agent: 'claude-code', type: 'rule', path: claudeMd },
      { agent: 'claude-code', type: 'skill', path: claudeSkill }
    );
  }

  // 5. GitHub Copilot (~/.copilot)
  const copilotRoot = path.join(resolvedHome, '.copilot');
  if (shouldInstallAgent('copilot', copilotRoot)) {
    const copilotMd = path.join(copilotRoot, 'copilot-instructions.md');
    if (!dryRun) {
      fs.mkdirSync(copilotRoot, { recursive: true });
      backupFileIfExists(copilotMd, backupRoot, backups);
      const existing = fs.existsSync(copilotMd) ? fs.readFileSync(copilotMd, 'utf8') : '';
      fs.writeFileSync(copilotMd, upsertDelimitedBlock(existing, kernelBody), 'utf8');
    }
    installedTargets.push({ agent: 'github-copilot', type: 'rule', path: copilotMd });
  }

  // 5b. OpenCode (~/.config/opencode)
  const opencodeRoot = path.join(resolvedHome, '.config', 'opencode');
  if (shouldInstallAgent('opencode', opencodeRoot)) {
    const opencodeAgentsMd = path.join(opencodeRoot, 'AGENTS.md');
    const opencodeSkill = path.join(opencodeRoot, 'skills', 'using-token-shield');
    if (!dryRun) {
      fs.mkdirSync(opencodeRoot, { recursive: true });
      backupFileIfExists(opencodeAgentsMd, backupRoot, backups);
      const existing = fs.existsSync(opencodeAgentsMd) ? fs.readFileSync(opencodeAgentsMd, 'utf8') : '';
      fs.writeFileSync(opencodeAgentsMd, upsertDelimitedBlock(existing, kernelBody), 'utf8');
      copyDirRecursive(skillSrcDir, opencodeSkill);
    }
    installedTargets.push(
      { agent: 'opencode', type: 'rule', path: opencodeAgentsMd },
      { agent: 'opencode', type: 'skill', path: opencodeSkill }
    );
  }

  // 6. Optional Desktop MCP registration (--with-mcp)
  if (withMcp) {
    installDesktopMcpConfigs({
      homeDir: resolvedHome,
      atsMjsPath: installedAtsMjs,
      backupRoot,
      backups,
      installedTargets,
      dryRun,
    });
  }

  // 7. Optional Claude Code PreToolUse hook registration (--with-hooks)
  if (withHooks) {
    installClaudeHooks({
      homeDir: resolvedHome,
      hookMjsPath: path.join(resolvedState, 'hooks', 'ats-hook.mjs'),
      backupRoot,
      backups,
      installedTargets,
      dryRun,
    });
  }

  // 8. Optional additional workspace rules alongside global install
  if (workspaceDir) {
    deployProjectScope({
      projectDir: workspaceDir,
      kernelBody,
      skillSrcDir,
      backupRoot,
      backups,
      installedTargets,
      stateDir: resolvedState,
      dryRun,
    });
  }

  if (!dryRun) {
    fs.mkdirSync(resolvedState, { recursive: true });
    const manifest = {
      installedAt: new Date().toISOString(),
      version: PACKAGE_VERSION,
      scope,
      atsCommand,
      atsOnPath,
      pathHint: shimResult.pathHint,
      instantShims,
      withMcp,
      withHooks,
      backupRoot: backups.length > 0 ? backupRoot : null,
      backups,
      installedTargets,
    };
    fs.writeFileSync(
      path.join(resolvedState, 'install-manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );
  }

  return {
    scope,
    stateDir: resolvedState,
    atsCommand,
    atsOnPath,
    instantShims,
    pathHint: shimResult.pathHint,
    backupRoot: backups.length > 0 ? backupRoot : null,
    installedTargets,
  };
}

export function uninstallApexShield({ homeDir = os.homedir(), stateDir, projectDir = null } = {}) {
  const removed = [];

  if (projectDir) {
    const ws = path.resolve(projectDir);
    for (const file of [
      path.join(ws, 'AGENTS.md'),
      path.join(ws, 'CLAUDE.md'),
      path.join(ws, '.github', 'copilot-instructions.md'),
      path.join(ws, '.windsurfrules'),
      path.join(ws, '.clinerules'),
    ]) {
      if (!fs.existsSync(file)) continue;
      const before = fs.readFileSync(file, 'utf8');
      const after = removeDelimitedBlock(before);
      if (after !== before.replace(/\r\n/g, '\n')) {
        if (after.trim().length === 0) {
          fs.rmSync(file, { force: true });
        } else {
          fs.writeFileSync(file, after, 'utf8');
        }
        removed.push(file);
      }
    }
    for (const p of [
      path.join(ws, '.agents', 'apex-token-shield'),
      path.join(ws, '.agents', 'skills', 'using-token-shield'),
      path.join(ws, '.agents', 'rules', 'apex-token-shield.md'),
      path.join(ws, '.cursor', 'rules', 'apex-token-shield.mdc'),
      path.join(ws, '.git', 'info', 'apex-map.md'),
    ]) {
      if (fs.existsSync(p)) {
        fs.rmSync(p, { recursive: true, force: true });
        removed.push(p);
      }
    }
    return { removed };
  }

  const resolvedHome = path.resolve(homeDir);
  const resolvedState = path.resolve(stateDir || path.join(resolvedHome, '.apex-token-shield'));

  const delimitedFiles = [
    path.join(resolvedHome, '.codex', 'AGENTS.md'),
    path.join(resolvedHome, '.claude', 'CLAUDE.md'),
    path.join(resolvedHome, '.copilot', 'copilot-instructions.md'),
    path.join(resolvedHome, '.config', 'opencode', 'AGENTS.md'),
  ];

  for (const file of delimitedFiles) {
    if (!fs.existsSync(file)) continue;
    const before = fs.readFileSync(file, 'utf8');
    const after = removeDelimitedBlock(before);
    if (after !== before.replace(/\r\n/g, '\n')) {
      fs.writeFileSync(file, after, 'utf8');
      removed.push(file);
    }
  }

  const ownedPaths = [
    path.join(resolvedHome, '.gemini', 'config', 'rules', 'apex-token-shield.md'),
    path.join(resolvedHome, '.gemini', 'config', 'skills', 'using-token-shield'),
    path.join(resolvedHome, '.agents', 'skills', 'using-token-shield'),
    path.join(resolvedHome, '.codex', 'skills', 'using-token-shield'),
    path.join(resolvedHome, '.claude', 'skills', 'using-token-shield'),
    path.join(resolvedHome, '.config', 'opencode', 'skills', 'using-token-shield'),
  ];

  const manifestPath = path.join(resolvedState, 'install-manifest.json');
  const shimFilesToUnlink = [];
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      for (const entry of manifest.instantShims || []) {
        if (!fs.existsSync(entry)) continue;
        const stat = fs.statSync(entry);
        // Safety guard: NEVER recursively delete a directory (e.g. AppData\Roaming\npm or ~/.local/bin).
        // If an older manifest recorded a directory, only target our own shim files inside it.
        const candidates = stat.isDirectory()
          ? [path.join(entry, 'ats.cmd'), path.join(entry, 'ats')]
          : [entry];
        for (const candidate of candidates) {
          if (!fs.existsSync(candidate)) continue;
          const base = path.basename(candidate).toLowerCase();
          if (base !== 'ats' && base !== 'ats.cmd') continue;
          if (!fs.statSync(candidate).isFile()) continue;
          const text = fs.readFileSync(candidate, 'utf8');
          if (text.includes('apex-token-shield')) {
            shimFilesToUnlink.push(candidate);
          }
        }
      }
    } catch {
      // ignore
    }
  }

  for (const p of ownedPaths) {
    if (fs.existsSync(p)) {
      fs.rmSync(p, { recursive: true, force: true });
      removed.push(p);
    }
  }

  for (const shimFile of shimFilesToUnlink) {
    if (fs.existsSync(shimFile)) {
      fs.rmSync(shimFile, { force: true });
      removed.push(shimFile);
    }
  }

  removeDesktopMcpConfigs(resolvedHome, removed);
  removeClaudeHooks(resolvedHome, removed);

  return { removed };
}

export function getInstallStatus({ homeDir = os.homedir(), stateDir } = {}) {
  const resolvedHome = path.resolve(homeDir);
  const resolvedState = path.resolve(stateDir || path.join(resolvedHome, '.apex-token-shield'));
  const engineInstalled = fs.existsSync(path.join(resolvedState, 'bin', 'ats.mjs'));

  const checkPaths = [
    { label: 'Universal Skill (~/.agents)', path: path.join(resolvedHome, '.agents', 'skills', 'using-token-shield', 'SKILL.md') },
    { label: 'Antigravity/Gemini Rule', path: path.join(resolvedHome, '.gemini', 'config', 'rules', 'apex-token-shield.md') },
    { label: 'Antigravity/Gemini Skill', path: path.join(resolvedHome, '.gemini', 'config', 'skills', 'using-token-shield', 'SKILL.md') },
    { label: 'Codex Global AGENTS.md', path: path.join(resolvedHome, '.codex', 'AGENTS.md'), marker: true },
    { label: 'Codex Skill', path: path.join(resolvedHome, '.codex', 'skills', 'using-token-shield', 'SKILL.md') },
    { label: 'Claude Code CLAUDE.md', path: path.join(resolvedHome, '.claude', 'CLAUDE.md'), marker: true },
    { label: 'Claude Code Skill', path: path.join(resolvedHome, '.claude', 'skills', 'using-token-shield', 'SKILL.md') },
    { label: 'GitHub Copilot Global', path: path.join(resolvedHome, '.copilot', 'copilot-instructions.md'), marker: true },
    { label: 'OpenCode Global AGENTS.md', path: path.join(resolvedHome, '.config', 'opencode', 'AGENTS.md'), marker: true },
    { label: 'OpenCode Skill', path: path.join(resolvedHome, '.config', 'opencode', 'skills', 'using-token-shield', 'SKILL.md') },
    { label: 'Antigravity MCP', path: path.join(resolvedHome, '.gemini', 'antigravity', 'mcp_config.json'), contains: 'apex-token-shield' },
    { label: 'Codex MCP', path: path.join(resolvedHome, '.codex', 'config.toml'), contains: 'apex-token-shield' },
    { label: 'Claude Code Hook', path: path.join(resolvedHome, '.claude', 'settings.json'), contains: 'ats-hook.mjs' },
    { label: 'Codex Hook', path: path.join(resolvedHome, '.codex', 'hooks.json'), contains: 'ats-hook.mjs' },
  ];

  const activeTargets = [];
  for (const item of checkPaths) {
    if (!fs.existsSync(item.path)) continue;
    if (item.marker) {
      const content = fs.readFileSync(item.path, 'utf8');
      if (content.includes(MARKER_START)) activeTargets.push(item);
    } else if (item.contains) {
      const content = fs.readFileSync(item.path, 'utf8');
      if (content.includes(item.contains)) activeTargets.push(item);
    } else {
      activeTargets.push(item);
    }
  }

  return {
    stateDir: resolvedState,
    engineInstalled,
    activeTargets,
  };
}
