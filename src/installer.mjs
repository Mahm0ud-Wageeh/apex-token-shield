import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateRepoMap } from './repo-map.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(__dirname, '..');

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

function tryInstallInstantPathShim(homeDir, atsMjsPath) {
  if (path.resolve(homeDir) !== path.resolve(os.homedir())) return [];

  const candidateDirs = [];
  if (process.platform === 'win32' && process.env.APPDATA) {
    candidateDirs.push(path.join(process.env.APPDATA, 'npm'));
  } else {
    candidateDirs.push(path.join(homeDir, '.local', 'bin'));
  }

  const pathEntries = (process.env.PATH || '')
    .split(path.delimiter)
    .map((p) => p.trim().toLowerCase());

  const createdShims = [];
  for (const dir of candidateDirs) {
    if (!fs.existsSync(dir)) continue;
    if (!pathEntries.includes(path.resolve(dir).toLowerCase())) continue;

    const cmdFile = path.join(dir, 'ats.cmd');
    const shFile = path.join(dir, 'ats');

    if (fs.existsSync(shFile) && !fs.readFileSync(shFile, 'utf8').includes('apex-token-shield')) {
      continue;
    }
    if (fs.existsSync(cmdFile) && !fs.readFileSync(cmdFile, 'utf8').includes('apex-token-shield')) {
      continue;
    }

    try {
      writeCliShims(dir, atsMjsPath);
      createdShims.push(cmdFile, shFile);
      break;
    } catch {
      // Directory not writable; skip silently
    }
  }
  return createdShims;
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
    fs.copyFileSync(path.join(PACKAGE_ROOT, 'templates', 'cursor-apex-shield.mdc'), cursorMdc);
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

  const instantShims = dryRun ? [] : tryInstallInstantPathShim(resolvedHome, installedAtsMjs);
  const atsCommand =
    instantShims.length > 0 || path.resolve(resolvedHome) !== path.resolve(os.homedir())
      ? 'ats'
      : `node "${installedAtsMjs.replace(/\\/g, '/')}"`;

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

  // 6. Optional additional workspace rules alongside global install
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
      version: '1.0.0',
      scope,
      atsCommand,
      instantShims,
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
    instantShims,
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
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      for (const shim of manifest.instantShims || []) {
        ownedPaths.push(shim);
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
  ];

  const activeTargets = [];
  for (const item of checkPaths) {
    if (!fs.existsSync(item.path)) continue;
    if (item.marker) {
      const content = fs.readFileSync(item.path, 'utf8');
      if (content.includes(MARKER_START)) activeTargets.push(item);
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
