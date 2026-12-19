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
  return Object.hasOwn(AGENT_ALIASES, key) ? AGENT_ALIASES[key] : null;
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

function assertLocalPath(root, file) {
  const relative = path.relative(root, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Outside installation root');
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('Refusing to modify a linked installation path: ' + current);
    }
  }
}

function copyDirRecursive(srcDir, destDir, backup) {
  if (path.resolve(srcDir) === path.resolve(destDir)) return;
  assertLocalPath(path.dirname(destDir), destDir);
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath, backup);
    } else if (entry.isFile()) {
      assertLocalPath(destDir, destPath);
      if (fs.existsSync(destPath) && fs.readFileSync(srcPath).equals(fs.readFileSync(destPath))) continue;
      if (backup) backupFileIfExists(destPath, backup.backupRoot, backup.backups);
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

function updateBlock(existing, body, start, end) {
  const text = String(existing ?? '');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const i = text.indexOf(start);
  const j = text.indexOf(end);
  const removing = body === null;
  const block = removing ? '' : [start, body.trim().replace(/\r?\n/g, eol), end].join(eol);
  if (i < 0 && j < 0) return removing ? text : text + (text ? eol : '') + block + eol;
  // Ambiguous or incomplete delimiters do not establish ownership.
  if (i < 0 || j < i || i !== text.lastIndexOf(start) || j !== text.lastIndexOf(end)) {
    if (removing) return text;
    throw new Error('Ambiguous Apex markers. Check existing rules before installing.');
  }
  const before = text.slice(0, i);
  const after = text.slice(j + end.length);
  if (!removing) return before + block + after;
  if (after === eol || !after) return before.replace(/\r?\n$/, '');
  return before + after.replace(/^\r?\n/, '');
}

export function upsertDelimitedBlock(text, body) {
  return updateBlock(text, body, MARKER_START, MARKER_END);
}

export function removeDelimitedBlock(text) {
  return updateBlock(text, null, MARKER_START, MARKER_END);
}

function writeCliShims(binDir, atsMjsPath) {
  for (const name of ['ats', 'ats.cmd']) assertLocalPath(binDir, path.join(binDir, name));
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
    const foreign = [shFile, cmdFile].some(f => {
      const stat = fs.lstatSync(f, { throwIfNoEntry: false });
      return stat && (!stat.isFile() || stat.size > 8192);
    }) ||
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

function upsertTomlBlock(text, body) {
  return updateBlock(text, body, TOML_MCP_START, TOML_MCP_END);
}

function removeTomlBlock(text) {
  return updateBlock(text, null, TOML_MCP_START, TOML_MCP_END);
}

function managedTargets(state) {
  try {
    const { installedTargets } = JSON.parse(fs.readFileSync(path.join(state, 'install-manifest.json'), 'utf8'));
    return Array.isArray(installedTargets) ? installedTargets.filter(t => typeof t?.path === 'string') : [];
  } catch { return []; }
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function updateIntegration(options, agent, type, file, transform) {
  const { installedTargets, skipped, dryRun, backups, backupRoot } = options;
  try {
    assertLocalPath(path.dirname(path.dirname(file)), file);
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const after = transform(before);
    if (after == null) throw new Error('existing configuration is incompatible or already managed elsewhere');
    if (!dryRun && after !== before) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      backupFileIfExists(file, backupRoot, backups);
      fs.writeFileSync(file, after, 'utf8');
    }
    installedTargets.push({ agent, type, path: file });
  } catch (err) {
    // JSON parser diagnostics may include fragments of private configuration.
    skipped.push({ agent, path: file, reason: err instanceof SyntaxError ? 'invalid JSON' : err.code || 'incompatible configuration' });
  }
}

function installDesktopMcpConfigs(options) {
  const { homeDir, atsMjsPath, selected } = options;
  const normalized = atsMjsPath.replace(/\\/g, '/');
  const server = { command: 'node', args: [normalized, 'mcp'] };
  for (const t of getDesktopMcpTargets(homeDir)) {
    if (selected && !selected.has(t.agent.split('-')[0])) continue;
    if (!fs.existsSync(t.detectDir)) continue;
    updateIntegration(options, t.agent, 'mcp', t.configPath, before => {
      const cfg = JSON.parse(before || '{}');
      if (!isObject(cfg) || ('mcpServers' in cfg && !isObject(cfg.mcpServers))) return null;
      cfg.mcpServers ??= {};
      const previous = cfg.mcpServers['apex-token-shield'];
      if (previous !== undefined && JSON.stringify(previous) !== JSON.stringify(server)) return null;
      if (previous) return before;
      cfg.mcpServers['apex-token-shield'] = server;
      return JSON.stringify(cfg, null, 2) + '\n';
    });
  }
  if (selected && !selected.has('codex')) return;
  const dir = path.join(homeDir, '.codex');
  if (!selected && !fs.existsSync(dir)) return;
  updateIntegration(options, 'codex-mcp', 'mcp', path.join(dir, 'config.toml'), before => {
    const block = '[mcp_servers.apex-token-shield]\ncommand = "node"\nargs = [' + JSON.stringify(normalized) + ', "mcp"]';
    const rest = removeTomlBlock(before);
    if (rest.includes(TOML_MCP_START) || rest.includes(TOML_MCP_END) ||
        /^\s*\[?\s*mcp_servers\s*\.\s*["']?apex-token-shield["']?\s*[\].=]/m.test(rest)) return null;
    return upsertTomlBlock(before, block);
  });
}

function removeDesktopMcpConfigs(homeDir, removed, managed, state) {
  for (const t of getDesktopMcpTargets(homeDir)) {
    if (!managed.has(t.configPath) || !fs.lstatSync(t.configPath, { throwIfNoEntry: false })?.isFile()) continue;
    try {
      const cfg = JSON.parse(fs.readFileSync(t.configPath, 'utf8'));
      const expected = { command: 'node', args: [path.join(state, 'bin', 'ats.mjs').replace(/\\/g, '/'), 'mcp'] };
      if (JSON.stringify(cfg?.mcpServers?.['apex-token-shield']) === JSON.stringify(expected)) {
        delete cfg.mcpServers['apex-token-shield'];
        fs.writeFileSync(t.configPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
        removed.push(`${t.configPath} (mcp:apex-token-shield)`);
      }
    } catch {
      // ignore invalid json
    }
  }

  const codexToml = path.join(homeDir, '.codex', 'config.toml');
  if (managed.has(codexToml) && fs.lstatSync(codexToml, { throwIfNoEntry: false })?.isFile()) {
    const before = fs.readFileSync(codexToml, 'utf8');
    const after = removeTomlBlock(before);
    if (after !== before) {
      fs.writeFileSync(codexToml, after, 'utf8');
      removed.push(`${codexToml} (mcp:apex-token-shield)`);
    }
  }
}

function hookTargets(home, hookPath) {
  const base = 'node "' + hookPath.replace(/\\/g, '/') + '"';
  return [
    ['claude', path.join(home, '.claude', 'settings.json'), base + ' --rewrite'],
    ['codex', path.join(home, '.codex', 'hooks.json'), base],
  ];
}

function withoutHook(groups, command) {
  return groups.flatMap(group => {
    if (!Array.isArray(group?.hooks)) return [group];
    const hooks = group.hooks.filter(h => h?.command !== command || h.type !== 'command');
    if (hooks.length === group.hooks.length) return [group];
    return hooks.length ? [{ ...group, hooks }] : [];
  });
}

function installClaudeHooks(options) {
  const { homeDir, hookMjsPath, selected } = options;
  for (const [owner, file, command] of hookTargets(homeDir, hookMjsPath)) {
    if (selected ? !selected.has(owner) : !fs.existsSync(path.dirname(file))) continue;
    if (/[\r\n"$%`]/.test(hookMjsPath)) {
      options.skipped.push({ agent: owner, path: file, reason: 'hook path needs shell escaping' });
      continue;
    }
    const claude = owner === 'claude';
    updateIntegration(options, claude ? 'claude-code-hook' : 'codex-hook', 'hook', file, before => {
      const cfg = JSON.parse(before || '{}');
      if (!isObject(cfg) || ('hooks' in cfg && !isObject(cfg.hooks))) return null;
      cfg.hooks ??= {};
      if ('PreToolUse' in cfg.hooks && !Array.isArray(cfg.hooks.PreToolUse)) return null;
      const groups = withoutHook(cfg.hooks.PreToolUse || [], command);
      groups.push(claude
        ? { matcher: 'Read|Bash', hooks: [{ type: 'command', command }] }
        : { hooks: [{ type: 'command', command, timeout: 5 }] });
      cfg.hooks.PreToolUse = groups;
      return JSON.stringify(cfg, null, 2) + '\n';
    });
  }
}

function removeClaudeHooks(homeDir, removed, managed, state) {
  for (const [, file, command] of hookTargets(homeDir, path.join(state, 'hooks', 'ats-hook.mjs'))) {
    if (!managed.has(file) || !fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    try {
      const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
      const groups = cfg?.hooks?.PreToolUse;
      if (!Array.isArray(groups)) continue;
      const kept = withoutHook(groups, command);
      if (JSON.stringify(kept) === JSON.stringify(groups)) continue;
      cfg.hooks.PreToolUse = kept;
      fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
      removed.push(file + ' (hook:ats-hook)');
    } catch { /* Leave unreadable settings alone. */ }
  }
}

export function renderKernelText(atsCommand = 'ats') {
  const raw = fs.readFileSync(path.join(PACKAGE_ROOT, 'kernel', 'apex-kernel.md'), 'utf8');
  return raw.replaceAll('{{ATS_CMD}}', () => atsCommand).trim();
}

function ensureGitExcludeEntry(projectDir, pattern) {
  const excludeFile = path.join(projectDir, '.git', 'info', 'exclude');
  if (!fs.statSync(path.join(projectDir, '.git'), { throwIfNoEntry: false })?.isDirectory()) return;
  assertLocalPath(projectDir, excludeFile);
  fs.mkdirSync(path.dirname(excludeFile), { recursive: true });
  const cur = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
  if (!cur.split(/\r?\n/).includes(pattern)) {
    const prefix = cur && !cur.endsWith('\n') ? '\n' : '';
    fs.writeFileSync(excludeFile, `${cur}${prefix}${pattern}\n`, 'utf8');
  }
}

function deployProjectScope({ projectDir, kernelBody, skillSrcDir, backupRoot, backups, installedTargets, skipped, dryRun }) {
  const ws = path.resolve(projectDir);

  // Self-contained project engine inside .agents/apex-token-shield
  const localEngineDir = path.join(ws, '.agents', 'apex-token-shield');
  for (const dir of ['.agents', '.cursor', '.github', '.git', '.agents/apex-token-shield', '.agents/skills', '.agents/rules', '.cursor/rules']) {
    assertLocalPath(ws, path.join(ws, dir));
  }
  const localAtsMjs = path.join(localEngineDir, 'bin', 'ats.mjs');

  if (!dryRun) {
    for (const folder of ['bin', 'src', 'kernel', 'skills', 'hooks', 'templates']) {
      copyDirRecursive(path.join(PACKAGE_ROOT, folder), path.join(localEngineDir, folder));
    }
    assertLocalPath(localEngineDir, path.join(localEngineDir, 'package.json'));
    fs.copyFileSync(path.join(PACKAGE_ROOT, 'package.json'), path.join(localEngineDir, 'package.json'));
    writeCliShims(path.join(localEngineDir, 'bin'), localAtsMjs);
    ensureGitExcludeEntry(ws, '.agents/apex-token-shield/');
  }

  const localSkillDir = path.join(ws, '.agents', 'skills', 'using-token-shield');
  const localRuleFile = path.join(ws, '.agents', 'rules', 'apex-token-shield.md');
  if (!dryRun) copyDirRecursive(skillSrcDir, localSkillDir, { backupRoot, backups });
  installedTargets.push({ agent: 'project:agents-skill', type: 'project-skill', path: localSkillDir });
  const options = { installedTargets, skipped, dryRun, backups, backupRoot };
  const standalone = (file, agent, content) => updateIntegration(options, agent, 'project-rule', file,
    before => before && before !== content ? null : content);
  standalone(localRuleFile, 'project:agents-rule', [MARKER_START, kernelBody, MARKER_END, ''].join('\n'));

  const wsDelimitedTargets = [
    { agent: 'project:agents-md', path: path.join(ws, 'AGENTS.md') },
    { agent: 'project:claude-md', path: path.join(ws, 'CLAUDE.md') },
    { agent: 'project:copilot', path: path.join(ws, '.github', 'copilot-instructions.md') },
    { agent: 'project:windsurf', path: path.join(ws, '.windsurfrules') },
    { agent: 'project:cline', path: path.join(ws, '.clinerules') },
  ];

  for (const target of wsDelimitedTargets) {
    updateIntegration(options, target.agent, 'project-rule', target.path, before => upsertDelimitedBlock(before, kernelBody));
  }
  const cursorMdc = path.join(ws, '.cursor', 'rules', 'apex-token-shield.mdc');
  const template = fs.readFileSync(path.join(PACKAGE_ROOT, 'templates', 'cursor-apex-shield.mdc'), 'utf8');
  standalone(cursorMdc, 'project:cursor', template.split('## Apex Token Shield')[0] + kernelBody + '\n');
  if (!dryRun) generateRepoMap(ws, { stateDir: localEngineDir });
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
  const skipped = [];
  if (!['all', 'agents', 'project'].includes(scope)) throw new Error('Invalid install scope');
  if (scope === 'agents' && (!agents.length || agents.some(a => !normalizeAgentName(a)))) {
    throw new Error('No valid agent specified for --agent. Check every agent name before installing.');
  }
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
      skipped, dryRun,
    });

    return {
      scope: 'project',
      stateDir: projectStateDir,
      atsCommand: localAtsCommand,
      instantShims: [],
      backupRoot: backups.length > 0 ? backupRoot : null,
      installedTargets, skipped,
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

  const shouldInstallAgent = (agentKey, rootDir) => {
    if (!selectedSet.has(agentKey)) return false;
    // When user explicitly selected an agent via --agent, create its config dir even if new
    if (scope === 'agents') return true;
    // In --all mode, always install universal ~/.agents, and install others if detected on disk
    return agentKey === 'universal' || fs.existsSync(rootDir);
  };

  const options = { installedTargets, skipped, dryRun, backups, backupRoot };
  const clients = [
    ['universal', 'universal-agents', '.agents', null],
    ['antigravity', 'antigravity-gemini', '.gemini', 'config/rules/apex-token-shield.md'],
    ['codex', 'codex', '.codex', 'AGENTS.md'],
    ['claude', 'claude-code', '.claude', 'CLAUDE.md'],
    ['copilot', 'github-copilot', '.copilot', 'copilot-instructions.md'],
    ['opencode', 'opencode', '.config/opencode', 'AGENTS.md'],
  ];
  for (const [key, agent, folder, rule] of clients) {
    const root = path.join(resolvedHome, folder);
    if (!shouldInstallAgent(key, root)) continue;
    if (rule) {
      updateIntegration(options, agent, 'rule', path.join(root, rule), before => {
        if (key === 'antigravity' && before && !before.includes(MARKER_START)) return null;
        return upsertDelimitedBlock(before, kernelBody);
      });
    }
    if (key === 'copilot') continue;
    const skill = path.join(root, key === 'antigravity' ? 'config' : '', 'skills', 'using-token-shield');
    try {
      assertLocalPath(root, skill);
      if (!dryRun) copyDirRecursive(skillSrcDir, skill, options);
      installedTargets.push({ agent, type: 'skill', path: skill });
    } catch (err) {
      skipped.push({ agent, path: skill, reason: err.code || 'linked or inaccessible skill' });
    }
  }

  // 6. Optional Desktop MCP registration (--with-mcp)
  if (withMcp) {
    installDesktopMcpConfigs({
      selected: scope === "agents" ? selectedSet : null, skipped,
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
      selected: scope === "agents" ? selectedSet : null, skipped,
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
      projectDir: workspaceDir, skipped,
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
    const previous = managedTargets(resolvedState);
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
      installedTargets: [...previous.filter(old => !installedTargets.some(t => t.path === old.path)), ...installedTargets],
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
    installedTargets, skipped,
  };
}

// Never recursively erase an installation directory. It may also contain user
// notes, custom references, backups, or an edited copy of a bundled file.
function removeMatchingTree(source, target, removed) {
  if (!fs.lstatSync(target, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const original = path.join(source, entry.name);
    const file = path.join(target, entry.name);
    if (entry.isDirectory()) removeMatchingTree(original, file, removed);
    else if (entry.isFile()) removeMatchingFile(original, file, removed);
  }
  if (!fs.readdirSync(target).length) fs.rmdirSync(target);
}

function removeMatchingFile(original, file, removed) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size !== fs.statSync(original).size) return;
  if (!fs.readFileSync(file).equals(fs.readFileSync(original))) return;
  fs.unlinkSync(file);
  removed.push(file);
}

export function uninstallApexShield({ homeDir = os.homedir(), stateDir, projectDir = null } = {}) {
  const removed = [];

  if (projectDir) {
    const ws = path.resolve(projectDir);
    for (const dir of ['.agents/apex-token-shield/bin', '.agents/skills', '.agents/rules', '.cursor/rules', '.github']) assertLocalPath(ws, path.join(ws, dir));
    for (const file of [
      path.join(ws, 'AGENTS.md'),
      path.join(ws, 'CLAUDE.md'),
      path.join(ws, '.github', 'copilot-instructions.md'),
      path.join(ws, '.windsurfrules'),
      path.join(ws, '.clinerules'),
    ]) {
      if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
      const before = fs.readFileSync(file, 'utf8');
      const after = removeDelimitedBlock(before);
      if (after !== before) {
        if (after.length === 0) {
          fs.rmSync(file, { force: true });
        } else {
          fs.writeFileSync(file, after, 'utf8');
        }
        removed.push(file);
      }
    }
    const engine = path.join(ws, '.agents', 'apex-token-shield');
    const localSkill = path.join(ws, '.agents', 'skills', 'using-token-shield');
    const kernel = renderKernelText('node ".agents/apex-token-shield/bin/ats.mjs"');
    const cursor = fs.readFileSync(path.join(PACKAGE_ROOT, 'templates', 'cursor-apex-shield.mdc'), 'utf8');
    const exact = [
      [path.join(ws, '.agents', 'rules', 'apex-token-shield.md'), [MARKER_START, kernel, MARKER_END, ''].join('\n')],
      [path.join(ws, '.cursor', 'rules', 'apex-token-shield.mdc'), cursor.split('## Apex Token Shield')[0] + kernel + '\n'],
    ];
    for (const [file, expected] of exact) {
      if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() || fs.readFileSync(file, 'utf8') !== expected) continue;
      fs.unlinkSync(file);
      removed.push(file);
    }
    removeMatchingTree(path.join(PACKAGE_ROOT, 'skills', 'using-token-shield'), localSkill, removed);
    if (fs.lstatSync(engine, { throwIfNoEntry: false })?.isDirectory()) {
      for (const name of ['ats', 'ats.cmd']) {
        const shim = path.join(engine, 'bin', name);
        if (fs.lstatSync(shim, { throwIfNoEntry: false })?.isFile() &&
            fs.readFileSync(shim, 'utf8').replace(/\\/g, '/').includes(path.join(engine, 'bin', 'ats.mjs').replace(/\\/g, '/'))) {
          fs.unlinkSync(shim);
          removed.push(shim);
        }
      }
      for (const folder of ['bin', 'src', 'kernel', 'skills', 'hooks', 'templates']) {
        removeMatchingTree(path.join(PACKAGE_ROOT, folder), path.join(engine, folder), removed);
      }
      removeMatchingFile(path.join(PACKAGE_ROOT, 'package.json'), path.join(engine, 'package.json'), removed);
      if (!fs.readdirSync(engine).length) fs.rmdirSync(engine);
    }
    return { removed };
  }

  const resolvedHome = path.resolve(homeDir);
  const resolvedState = path.resolve(stateDir || path.join(resolvedHome, '.apex-token-shield'));

  const managed = new Set(managedTargets(resolvedState).map(t => t.path));
  const delimitedFiles = [
    path.join(resolvedHome, '.gemini', 'config', 'rules', 'apex-token-shield.md'),
    path.join(resolvedHome, '.codex', 'AGENTS.md'),
    path.join(resolvedHome, '.claude', 'CLAUDE.md'),
    path.join(resolvedHome, '.copilot', 'copilot-instructions.md'),
    path.join(resolvedHome, '.config', 'opencode', 'AGENTS.md'),
  ];

  for (const file of delimitedFiles) {
    if (!managed.has(file)) continue;
    if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    const before = fs.readFileSync(file, 'utf8');
    const after = removeDelimitedBlock(before);
    if (after !== before) {
      if (!after && path.basename(file) === 'apex-token-shield.md') fs.unlinkSync(file);
      else fs.writeFileSync(file, after, 'utf8');
      removed.push(file);
    }
  }

  const ownedPaths = [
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
    if (!managed.has(p)) continue;
    removeMatchingTree(path.join(PACKAGE_ROOT, 'skills', 'using-token-shield'), p, removed);
  }

  for (const shimFile of shimFilesToUnlink) {
    if (fs.existsSync(shimFile)) {
      fs.rmSync(shimFile, { force: true });
      removed.push(shimFile);
    }
  }

  removeDesktopMcpConfigs(resolvedHome, removed, managed, resolvedState);
  removeClaudeHooks(resolvedHome, removed, managed, resolvedState);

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
