#!/usr/bin/env node
import process from 'node:process';
import { outlineTarget, sliceFile, searchCode } from '../src/code-intel.mjs';
import { runFiltered, compactGitDiff } from '../src/log-shield.mjs';
import { generateRepoMap } from '../src/repo-map.mjs';
import { auditEnvironment, formatGainReport, compressMarkdownRule } from '../src/auditor.mjs';
import { queryVault, resetLedger, readLedger } from '../src/ledger.mjs';

const HELP_TEXT = `Apex Token Shield (ats) v1.0.0 — Zero-Dependency Surgical Context & Token Engine

Usage:
  ats outline <file|dir>               Extract symbol & start-end line skeleton (~95% fewer tokens)
  ats slice <file> <symbol|start:end>  Extract exact function/class block or line window [--pad N]
  ats search <pattern> [dir]           Symbol-annotated code search (skips lockfiles & build dirs)
  ats run <command...>                 Execute command with ANSI/log compression + Overflow Vault
  ats vault <info|grep|tail|head> [x]  Query full raw output of last truncated command (0 re-runs)
  ats diff [git-diff-args...]          Semantic git diff with automatic lockfile hunk suppression
  ats map [dir] [--stdout]             Build <=60-line repo memory in .git/info/apex-map.md
  ats audit [dir] [--json]             Audit always-on global/workspace rule tax & MCP bloat
  ats gain [--reset | --json]          Display empirical cumulative token savings telemetry
  ats compress-rule <file> [--write]   Losslessly compress verbose Markdown rule (with backup)
  ats help                             Show this command reference
`;

function parseFlagValue(args, flagName, fallback) {
  const idx = args.indexOf(flagName);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
}

function stripFlags(args, flagsWithValues = [], booleanFlags = []) {
  const clean = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (flagsWithValues.includes(arg)) {
      i += 1;
      continue;
    }
    if (booleanFlags.includes(arg)) continue;
    clean.push(arg);
  }
  return clean;
}

async function main() {
  const [, , subcmd = 'help', ...rest] = process.argv;

  try {
    switch (subcmd) {
      case 'outline': {
        const positional = stripFlags(rest, ['--max-files']);
        const maxFiles = Number(parseFlagValue(rest, '--max-files', 60));
        const target = positional[0] || '.';
        process.stdout.write(outlineTarget(target, { maxFiles }) + '\n');
        break;
      }

      case 'slice': {
        const pad = Number(parseFlagValue(rest, '--pad', 2));
        const positional = stripFlags(rest, ['--pad']);
        if (positional.length < 2) {
          throw new Error('Usage: ats slice <file> <symbol|start:end> [--pad N]');
        }
        process.stdout.write(sliceFile(positional[0], positional[1], { pad }) + '\n');
        break;
      }

      case 'search': {
        const maxMatches = Number(parseFlagValue(rest, '--max', 40));
        const positional = stripFlags(rest, ['--max']);
        if (positional.length < 1) {
          throw new Error('Usage: ats search <pattern> [dir] [--max N]');
        }
        process.stdout.write(searchCode(positional[0], positional[1] || '.', { maxMatches }) + '\n');
        break;
      }

      case 'run': {
        const maxLines = Number(parseFlagValue(rest, '--max-lines', 55));
        const cmdParts = stripFlags(rest, ['--max-lines']);
        const cmdString = cmdParts.join(' ');
        const res = runFiltered(cmdString, { maxLines });
        if (res.output) process.stdout.write(res.output + '\n');
        process.exit(res.exitCode);
        break;
      }

      case 'vault': {
        const action = rest[0] || 'info';
        if (action === 'grep') {
          process.stdout.write(queryVault({ action: 'grep', pattern: rest[1] || '', count: Number(rest[2] || 40) }) + '\n');
        } else if (action === 'tail' || action === 'head') {
          process.stdout.write(queryVault({ action, count: Number(rest[1] || 30) }) + '\n');
        } else {
          process.stdout.write(queryVault({ action: 'info' }) + '\n');
        }
        break;
      }

      case 'diff': {
        process.stdout.write(compactGitDiff(rest) + '\n');
        break;
      }

      case 'map': {
        const stdoutOnly = rest.includes('--stdout');
        const positional = stripFlags(rest, [], ['--stdout']);
        const res = generateRepoMap(positional[0] || '.', { writeToFile: !stdoutOnly });
        if (!stdoutOnly) {
          process.stdout.write(`[ats map] Saved compact repo memory -> ${res.mapPath}\n`);
        }
        process.stdout.write(res.content);
        break;
      }

      case 'audit': {
        const asJson = rest.includes('--json');
        const positional = stripFlags(rest, [], ['--json']);
        const rep = auditEnvironment({ workspaceDir: positional[0] || process.cwd() });
        if (asJson) {
          process.stdout.write(JSON.stringify(rep, null, 2) + '\n');
        } else {
          process.stdout.write(rep.formatted + '\n');
        }
        break;
      }

      case 'gain': {
        if (rest.includes('--reset')) {
          resetLedger();
          process.stdout.write('[ats gain] Token savings ledger reset.\n');
          break;
        }
        if (rest.includes('--json')) {
          process.stdout.write(JSON.stringify(readLedger(), null, 2) + '\n');
          break;
        }
        process.stdout.write(formatGainReport() + '\n');
        break;
      }

      case 'compress-rule': {
        const writeChanges = rest.includes('--write');
        const positional = stripFlags(rest, [], ['--write']);
        if (!positional[0]) {
          throw new Error('Usage: ats compress-rule <file> [--write]');
        }
        const res = compressMarkdownRule(positional[0], { writeChanges });
        process.stdout.write(
          `[ats compress-rule] ${res.filePath}: ~${res.beforeTokens} -> ~${res.afterTokens} tok (saved ~${res.savedTokens} tok)${
            res.backupPath ? ` | backup: ${res.backupPath}` : ' [dry-run, pass --write to apply]'
          }\n`
        );
        break;
      }

      case 'help':
      case '--help':
      case '-h':
        process.stdout.write(HELP_TEXT);
        break;

      default:
        process.stderr.write(`[ats] Unknown subcommand "${subcmd}". Run "ats help".\n`);
        process.exit(1);
    }
  } catch (err) {
    process.stderr.write(`[ats] Error: ${err.message}\n`);
    process.exit(1);
  }
}

main();
