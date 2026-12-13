#!/usr/bin/env node
import process from 'node:process';
import { installApexShield, uninstallApexShield, getInstallStatus } from './src/installer.mjs';
import { auditEnvironment } from './src/auditor.mjs';

function printHelp() {
  process.stdout.write(`Apex Token Shield Installer v1.0.0

Usage:
  node install.mjs                     Install globally across all detected AI agents
  node install.mjs --workspace <dir>   Also install repo-level rules (Copilot, Cursor, Windsurf, Cline)
  node install.mjs --status            Show active agent integrations
  node install.mjs --uninstall         Cleanly remove Apex Token Shield while preserving user configs
  node install.mjs --dry-run           Preview targets without writing files
`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    printHelp();
    return;
  }

  if (args.includes('--status')) {
    const status = getInstallStatus();
    process.stdout.write(`=== Apex Token Shield Status ===\n`);
    process.stdout.write(`Engine Installed : ${status.engineInstalled ? 'YES' : 'NO'} (${status.stateDir})\n`);
    process.stdout.write(`Active Targets   : ${status.activeTargets.length}\n`);
    for (const t of status.activeTargets) {
      process.stdout.write(`  + ${t.label} -> ${t.path}\n`);
    }
    return;
  }

  if (args.includes('--uninstall')) {
    const res = uninstallApexShield();
    process.stdout.write(`[Apex Token Shield] Uninstalled cleanly (${res.removed.length} target(s) cleaned).\n`);
    for (const p of res.removed) {
      process.stdout.write(`  - ${p}\n`);
    }
    return;
  }

  const dryRun = args.includes('--dry-run');
  const wsIdx = args.indexOf('--workspace');
  const workspaceDir = wsIdx !== -1 && args[wsIdx + 1] ? args[wsIdx + 1] : null;

  const res = installApexShield({ workspaceDir, dryRun });
  process.stdout.write(
    `=== Apex Token Shield ${dryRun ? '(DRY RUN) ' : ''}Installed Successfully ===\n`
  );
  process.stdout.write(`Engine Home : ${res.stateDir}\n`);
  process.stdout.write(`CLI Binding : ${res.atsCommand}\n`);
  if (res.backupRoot) {
    process.stdout.write(`Safe Backup : ${res.backupRoot}\n`);
  }
  process.stdout.write(`Targets (${res.installedTargets.length}):\n`);
  for (const t of res.installedTargets) {
    process.stdout.write(`  + [${t.agent}] (${t.type}) -> ${t.path}\n`);
  }

  if (!dryRun) {
    process.stdout.write('\n');
    const audit = auditEnvironment({ workspaceDir: workspaceDir || process.cwd() });
    process.stdout.write(audit.formatted + '\n');
  }
}

main();
