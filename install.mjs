#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline/promises';
import {
  installApexShield,
  uninstallApexShield,
  getInstallStatus,
  detectAvailableAgents,
} from './src/installer.mjs';
import { auditEnvironment, doctorEnvironment } from './src/auditor.mjs';

const PKG_VERSION = JSON.parse(
  fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'package.json'), 'utf8')
).version;

function printHelp() {
  process.stdout.write(`Apex Token Shield Installer v${PKG_VERSION}

Usage:
  npx -y apex-token-shield
      Interactive mode (prompts you or instructs your AI agent to ask which scope you prefer)

Explicit Scope Flags:
  --all                        1) Install globally across ALL detected AI tools on this machine
  --agent <name[,name2]>       2) Install ONLY into the global folder of specific tool(s):
                                  antigravity (or gemini), claude, codex, copilot, opencode, universal
  --project <folder>           3) Install ONLY inside a specific project folder (zero global changes)
  --workspace <folder>         Add project-folder rules alongside --all or --agent

Optional Integrations:
  --with-mcp                   Register the MCP server for selected or detected clients
                               (Claude Desktop, Cursor, Windsurf, Antigravity, Codex)
  --with-hooks                 Register Claude Code rewrites and Codex reminders

Management Flags:
  --status                     Show active agent integrations
  --uninstall [--project <d>]  Cleanly remove global (or project-level) Apex Token Shield
  --dry-run                    Preview targets without writing files
  --doctor                     Diagnose PATH, install, kernel budget, skill sync, and usage
`);
}

function parseFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--') ? args[idx + 1] : null;
}

function printAgentScopeRequest(homeDir) {
  const { installed, currentAgent } = detectAvailableAgents(homeDir);
  const cwd = process.cwd();
  const suggestedAgent = currentAgent || installed.find((a) => a !== 'universal') || 'antigravity';

  process.stdout.write(`=== APEX-TOKEN-SHIELD :: SCOPE SELECTION REQUIRED ===

STOP — DO NOT INSTALL AUTOMATICALLY WITHOUT ASKING THE USER FIRST.

Detected AI Tools on Machine : ${installed.length > 0 ? installed.join(', ') : 'none yet'}
Current Active AI Tool       : ${currentAgent || 'auto-detect (' + suggestedAgent + ')'}
Current Working Directory    : ${cwd}

INSTRUCTION FOR AI AGENT:
Ask the user (in their language, using your interactive question UI if available) where they want to install Apex Token Shield:

  Option 1 — Global across ALL AI tools on this machine (${installed.join(', ') || 'all supported agents'})
             Run: npx -y apex-token-shield --all

  Option 2 — Global folder of THIS / ONE specific AI tool ONLY (e.g., ${suggestedAgent})
             Run: npx -y apex-token-shield --agent ${suggestedAgent}
             (Valid names: antigravity, claude, codex, copilot, opencode, universal)

  Option 3 — Specific project folder ONLY (no global folders touched; e.g., "${cwd}" or a path the user specifies)
             Run: npx -y apex-token-shield --project "${cwd}"

Wait for the user's answer, then execute the single matching command above.
`);
}

async function promptInteractiveTerminal(homeDir) {
  const { installed, currentAgent } = detectAvailableAgents(homeDir);
  const defaultAgent = currentAgent || installed.find((a) => a !== 'universal') || 'antigravity';
  const cwd = process.cwd();

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    process.stdout.write(`\n=== Apex Token Shield :: Choose Installation Scope ===\n`);
    process.stdout.write(`Detected tools on your machine: ${installed.join(', ') || 'none'}\n\n`);
    process.stdout.write(`  [1] All AI tools on my machine (Global: ${installed.join(', ') || 'all'})\n`);
    process.stdout.write(`  [2] Global folder of a specific AI tool ONLY (e.g., ${defaultAgent})\n`);
    process.stdout.write(`  [3] A specific project folder ONLY (zero global changes)\n`);
    process.stdout.write(`  [4] Cancel\n\n`);

    const choice = (await rl.question('Select an option [1-4]: ')).trim();
    if (choice === '1') {
      return { scope: 'all', agents: [], workspaceDir: null };
    }
    if (choice === '2') {
      const rawAgents = (
        await rl.question(
          `Enter tool name(s) comma-separated [antigravity, claude, codex, copilot, opencode, universal] (default: ${defaultAgent}): `
        )
      ).trim();
      const chosen = (rawAgents || defaultAgent)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return { scope: 'agents', agents: chosen, workspaceDir: null };
    }
    if (choice === '3') {
      const rawDir = (await rl.question(`Enter project folder path (default: ${cwd}): `)).trim();
      return { scope: 'project', agents: [], workspaceDir: path.resolve(rawDir || cwd) };
    }
    process.stdout.write('[Apex Token Shield] Installation cancelled.\n');
    return null;
  } finally {
    rl.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const homeDir = process.env.APEX_TOKEN_SHIELD_TEST_HOME || os.homedir();

  if (args.includes('--help') || args.includes('-h')) {
    printHelp();
    return;
  }

  if (args.includes('--doctor')) {
    const rep = doctorEnvironment({ homeDir, workspaceDir: process.cwd() });
    process.stdout.write(rep.formatted + '\n');
    return;
  }

  if (args.includes('--status')) {
    const status = getInstallStatus({ homeDir });
    process.stdout.write(`=== Apex Token Shield Status ===\n`);
    process.stdout.write(`Engine Installed : ${status.engineInstalled ? 'YES' : 'NO'} (${status.stateDir})\n`);
    process.stdout.write(`Active Targets   : ${status.activeTargets.length}\n`);
    for (const t of status.activeTargets) {
      process.stdout.write(`  + ${t.label} -> ${t.path}\n`);
    }
    return;
  }

  for (const flag of ['--agent', '--workspace', '--project']) {
    if (args.includes(flag) && !parseFlagValue(args, flag)?.trim()) throw new Error(flag + ' requires a value');
  }
  if (['--all', '--agent', '--project'].filter(flag => args.includes(flag)).length > 1 ||
      (args.includes('--project') && args.includes('--workspace'))) {
    throw new Error('Choose one installation scope. No changes made.');
  }
  if (args.includes('--uninstall')) {
    if (args.some(a => a !== '--uninstall' && a !== '--project' && a !== parseFlagValue(args, '--project'))) {
      throw new Error('Use --uninstall alone or --uninstall --project <folder>. No changes made.');
    }
    const projectDir = parseFlagValue(args, '--project');
    const res = uninstallApexShield({ homeDir, projectDir });
    process.stdout.write(`[Apex Token Shield] Uninstalled cleanly (${res.removed.length} target(s) cleaned).\n`);
    for (const p of res.removed) {
      process.stdout.write(`  - ${p}\n`);
    }
    return;
  }

  const dryRun = args.includes('--dry-run');
  const withMcp = args.includes('--with-mcp');
  const withHooks = args.includes('--with-hooks');
  const hasAll = args.includes('--all');
  const agentVal = parseFlagValue(args, '--agent');
  const projectVal = parseFlagValue(args, '--project');
  const workspaceVal = parseFlagValue(args, '--workspace');
  const localOnly = args.includes('--local-only');

  let plan = null;

  if (projectVal || (workspaceVal && localOnly)) {
    plan = { scope: 'project', agents: [], workspaceDir: projectVal || workspaceVal };
  } else if (agentVal) {
    plan = {
      scope: 'agents',
      agents: agentVal.split(',').map((s) => s.trim()).filter(Boolean),
      workspaceDir: workspaceVal,
    };
  } else if (hasAll) {
    plan = { scope: 'all', agents: [], workspaceDir: workspaceVal };
  } else if (workspaceVal) {
    plan = { scope: 'project', agents: [], workspaceDir: workspaceVal };
  } else {
    // No explicit scope flag passed -> Never install blindly!
    const isInteractiveHuman =
      Boolean(process.stdin.isTTY && process.stdout.isTTY) &&
      !process.env.APEX_TOKEN_SHIELD_TEST_HOME;

    if (isInteractiveHuman) {
      plan = await promptInteractiveTerminal(homeDir);
      if (!plan) return;
    } else {
      printAgentScopeRequest(homeDir);
      return;
    }
  }

  const res = installApexShield({
    homeDir,
    scope: plan.scope,
    agents: plan.agents,
    workspaceDir: plan.workspaceDir,
    withMcp,
    withHooks,
    dryRun,
  });

  process.stdout.write(
    `=== Apex Token Shield ${dryRun ? 'Preview (DRY RUN)' : res.skipped?.length ? 'Installed with skipped integrations' : 'Installed Successfully'} [scope=${res.scope}] ===\n`
  );
  process.stdout.write(`Engine Home : ${res.stateDir}\n`);
  process.stdout.write(`CLI Binding : ${res.atsCommand}${res.scope === 'project' ? ' (from project root)' : dryRun ? ' (preview)' : res.atsOnPath ? ' (on PATH)' : ' (absolute, ats not on PATH)'}\n`);
  if (res.pathHint) {
    process.stdout.write(`PATH Fix    : ${res.pathHint}\n`);
  }
  if (res.backupRoot) {
    process.stdout.write(`Safe Backup : ${res.backupRoot}\n`);
  }
  process.stdout.write(`Targets (${res.installedTargets.length}):\n`);
  for (const t of res.installedTargets) {
    process.stdout.write(`  + [${t.agent}] (${t.type}) -> ${t.path}\n`);
  }

  for (const item of res.skipped || []) {
    process.stderr.write('  Skipped ' + item.agent + ' (' + item.reason + '): ' + item.path + '\n');
  }
  if (!dryRun) {
    process.stdout.write('\n');
    const audit = auditEnvironment({
      homeDir,
      workspaceDir: plan.workspaceDir || process.cwd(),
      stateDir: res.stateDir,
    });
    process.stdout.write(audit.formatted + '\n');
    const doctor = doctorEnvironment({ homeDir, workspaceDir: plan.workspaceDir || process.cwd(), stateDir: res.stateDir });
    process.stdout.write('\n' + doctor.formatted + '\n');
  }
}

main().catch((err) => {
  process.stderr.write(`[Apex Token Shield] Error: ${err.message}\n`);
  process.exit(1);
});
