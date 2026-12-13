import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateRepoMap } from './repo-map.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(__dirname, '..');

export const MARKER_START = '<!-- APEX-TOKEN-SHIELD:START -->';
export const MARKER_END = '<!-- APEX-TOKEN-SHIELD:END -->';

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
  fs.writeFileSync(
    cmdShimPath,
    `@echo off\r\nnode "${winTarget}" %*\r\n`,
    'utf8'
  );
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
  // Only install into live user PATH dir when running on the actual user home directory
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

    // Do not overwrite an unrelated binary; only create or update our own shim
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

export function installApexShield({
  homeDir = os.homedir(),
  stateDir,
  workspaceDir = null,
  dryRun = false,
} = {}) {
  const resolvedHome = path.resolve(homeDir);
  const resolvedState = path.resolve(stateDir || path.join(resolvedHome, '.apex-token-shield'));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = path.join(resolvedState, 'backups', stamp);
  const backups = [];
  const installedTargets = [];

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
  const skillSrcDir = path.join(PACKAGE_ROOT, 'skills', 'using-token-shield');

  // 1. Universal ~/.agents/skills (recognized by Codex, Copilot CLI, Gemini CLI)
  const universalSkillDest = path.join(resolvedHome, '.agents', 'skills', 'using-token-shield');
  if (!dryRun) copyDirRecursive(skillSrcDir, universalSkillDest);
  installedTargets.push({ agent: 'universal-agents', type: 'skill', path: universalSkillDest });

  // 2. Antigravity / Gemini (~/.gemini/config)
  const geminiRoot = path.join(resolvedHome, '.gemini');
  if (fs.existsSync(geminiRoot)) {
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
  if (fs.existsSync(codexRoot)) {
    const codexAgentsMd = path.join(codexRoot, 'AGENTS.md');
    const codexSkill = path.join(codexRoot, 'skills', 'using-token-shield');
    if (!dryRun) {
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

  // 4. Claude Code (~/.claude) — carefully preserves @RTK.md or any user rules!
  const claudeRoot = path.join(resolvedHome, '.claude');
  if (fs.existsSync(claudeRoot)) {
    const claudeMd = path.join(claudeRoot, 'CLAUDE.md');
    const claudeSkill = path.join(claudeRoot, 'skills', 'using-token-shield');
    if (!dryRun) {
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
  if (fs.existsSync(copilotRoot)) {
    const copilotMd = path.join(copilotRoot, 'copilot-instructions.md');
    if (!dryRun) {
      backupFileIfExists(copilotMd, backupRoot, backups);
      const existing = fs.existsSync(copilotMd) ? fs.readFileSync(copilotMd, 'utf8') : '';
      fs.writeFileSync(copilotMd, upsertDelimitedBlock(existing, kernelBody), 'utf8');
    }
    installedTargets.push({ agent: 'github-copilot', type: 'rule', path: copilotMd });
  }

  // 6. Optional Workspace-level installation (Copilot repo instructions, Cursor, Windsurf, Cline, Repo Map)
  if (workspaceDir) {
    const ws = path.resolve(workspaceDir);
    const wsDelimitedTargets = [
      { agent: 'workspace:copilot', path: path.join(ws, '.github', 'copilot-instructions.md') },
      { agent: 'workspace:windsurf', path: path.join(ws, '.windsurfrules') },
      { agent: 'workspace:cline', path: path.join(ws, '.clinerules') },
    ];

    for (const target of wsDelimitedTargets) {
      if (!dryRun) {
        backupFileIfExists(target.path, backupRoot, backups);
        fs.mkdirSync(path.dirname(target.path), { recursive: true });
        const existing = fs.existsSync(target.path) ? fs.readFileSync(target.path, 'utf8') : '';
        fs.writeFileSync(target.path, upsertDelimitedBlock(existing, kernelBody), 'utf8');
      }
      installedTargets.push({ agent: target.agent, type: 'workspace-rule', path: target.path });
    }

    const cursorMdc = path.join(ws, '.cursor', 'rules', 'apex-token-shield.mdc');
    if (!dryRun) {
      backupFileIfExists(cursorMdc, backupRoot, backups);
      fs.mkdirSync(path.dirname(cursorMdc), { recursive: true });
      fs.copyFileSync(path.join(PACKAGE_ROOT, 'templates', 'cursor-apex-shield.mdc'), cursorMdc);
      generateRepoMap(ws, { stateDir: resolvedState });
    }
    installedTargets.push({ agent: 'workspace:cursor', type: 'workspace-rule', path: cursorMdc });
  }

  if (!dryRun) {
    fs.mkdirSync(resolvedState, { recursive: true });
    const manifest = {
      installedAt: new Date().toISOString(),
      version: '1.0.0',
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
    stateDir: resolvedState,
    atsCommand,
    instantShims,
    backupRoot: backups.length > 0 ? backupRoot : null,
    installedTargets,
  };
}

export function uninstallApexShield({ homeDir = os.homedir(), stateDir } = {}) {
  const resolvedHome = path.resolve(homeDir);
  const resolvedState = path.resolve(stateDir || path.join(resolvedHome, '.apex-token-shield'));
  const removed = [];

  const delimitedFiles = [
    path.join(resolvedHome, '.codex', 'AGENTS.md'),
    path.join(resolvedHome, '.claude', 'CLAUDE.md'),
    path.join(resolvedHome, '.copilot', 'copilot-instructions.md'),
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
