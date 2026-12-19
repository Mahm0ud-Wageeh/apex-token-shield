#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { contextBundle, outlineTarget, sliceFile, searchCode } from '../src/code-intel.mjs';
import { contextPack } from '../src/context-pack.mjs';
import { runFiltered, filterStream, compactGitDiff } from '../src/log-shield.mjs';
import { queryVault, resetLedger, readLedger } from '../src/ledger.mjs';
import { estimateTokens, formatCompactNumber } from '../src/tokens.mjs';
import { compareStrategies, breakEvenReadTokens, DEFAULT_SESSION, kernelTax } from '../src/cost.mjs';

const PKG_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
const VERSION = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8')).version;

const HELP_TEXT = `Apex Token Shield (ats) v${VERSION} — surgical context for AI coding agents & desktop apps

Read
  ats ctx <file> [sym1,sym2|s:e]      ONE call: exact block(s) + index (code, JSON, YAML, SQL, CSS, Vue/HTML)
  ats ctx <file> [--names]            Structural digest, or only detected symbol names
  ats ctx <dir>                       Structural digest of a directory
  ats pack <file#target>... [--compact] [--budget N]  Symbol, /json/pointer, 1:9 or ~literal (unique line ±2), 1200 estimated tokens total
  ats outline <file|dir>              Symbol skeleton (kept for compatibility)
  ats slice <file> <symbol|start:end> One block (kept for compatibility; prefer ctx)
  ats search <pattern> [dir] [--locations]  Symbol-annotated hits or just file:line

Run and diff
  ats run "command" [--private]       Preserve exit code, vault on truncation unless private
  ats filter [--private]              Compress stdin without a vault
  run/filter: --budget 128..32000 (default 1600), --max-lines N, --signals for diagnostics, --private skips ledger and vault
  ats vault <info|grep|tail|head> [x] Query the latest vaulted log (no re-run)
  ats diff [git-diff-args...]         Diff with lockfile/generated hunks suppressed

Desktop & MCP
  ats mcp                             Start zero-dependency stdio MCP server (Claude Desktop, Cursor, Windsurf, Antigravity)

Understand and audit
  ats map [dir] [--stdout]            Compact repo memory in .git/info/apex-map.md
  ats handoff [dir] [--note "..."]    Compact (~200-tok) session handoff brief for starting a fresh chat
  ats audit [dir] [--json]            Per-turn rule tax, force-loads, MCP count
  ats doctor                          Check PATH, install, kernel budget, skill sync, usage
  ats gain [--reset|--json]           Estimated CLI/MCP reduction + modelled session savings
  ats cost <file> [symbol]            What a read costs with and without the shield
  ats compress-rule <file> [--write]  Preview or apply edits to a bloated Markdown rule

  ats version | ats help
`;

function flagValue(args, flag, fallback) {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
}

function stripFlags(args, flagsWithValues = [], booleanFlags = []) {
  const clean = [];
  for (let i = 0; i < args.length; i += 1) {
    if (flagsWithValues.includes(args[i])) {
      i += 1;
      continue;
    }
    if (booleanFlags.includes(args[i])) continue;
    clean.push(args[i]);
  }
  return clean;
}

function logOptions(args, maxLines) {
  const budget = Number(flagValue(args, '--budget', args.includes('--budget') ? NaN : 1600));
  return { budget, maxLines, signals: args.includes('--signals'), privateMode: args.includes('--private') };
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function costReport(filePath, symbol, { contextTokens, turnsRemaining }) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`File not found: ${filePath}`);
  const content = fs.readFileSync(resolved, 'utf8');
  const fullTokens = estimateTokens(content);
  const digest = contextBundle(resolved, null, { recordTelemetry: false });
  const digestTokens = estimateTokens(digest);
  const block = contextBundle(resolved, symbol || undefined, { recordTelemetry: false });
  const blockTokens = estimateTokens(block);

  const oneCall = compareStrategies({
    baseline: [fullTokens],
    shielded: [blockTokens],
    contextTokens,
    turnsRemaining,
  });
  const twoCall = compareStrategies({
    baseline: [fullTokens],
    shielded: [digestTokens, blockTokens],
    contextTokens,
    turnsRemaining,
  });
  const breakEven = breakEvenReadTokens({
    contextTokens,
    turnsRemaining,
    outlineTokens: digestTokens,
    sliceTokens: blockTokens,
  });

  const lines = [
    `=== ats cost :: ${path.basename(resolved)}${symbol ? ` :: ${symbol}` : ''} ===`,
    `Uncached model: context ${contextTokens} tok, ${turnsRemaining} turns billed after the read (see src/cost.mjs)`,
    '',
    `Full read (what the agent does by default) : ${fullTokens} tok, 1 call`,
    `ats ctx (one call, exact block)            : ${blockTokens} tok, 1 call`,
    `outline + slice (two-call pattern)         : ${digestTokens} + ${blockTokens} tok, 2 calls`,
    '',
    `Billed with ats ctx        : ${oneCall.shieldedBilled} vs ${oneCall.baselineBilled}  ->  ${oneCall.saved >= 0 ? 'saves' : 'COSTS'} ${formatCompactNumber(Math.abs(oneCall.saved))} tok (${oneCall.savedPct}%)`,
    `Billed with outline+slice  : ${twoCall.shieldedBilled} vs ${twoCall.baselineBilled}  ->  ${twoCall.saved >= 0 ? 'saves' : 'COSTS'} ${formatCompactNumber(Math.abs(twoCall.saved))} tok (${twoCall.savedPct}%)`,
    '',
    Number.isFinite(breakEven)
      ? `Break-even for the two-call pattern: a full read must exceed ~${Math.round(breakEven)} tok (~${Math.round(breakEven * 3.85)} chars of source) before two calls beat one.`
      : 'Break-even: the two-call pattern cannot win at this turn horizon.',
  ];
  return lines.join('\n');
}

async function main() {
  const [, , subcmd = 'help', ...rest] = process.argv;

  try {
    switch (subcmd) {
      case 'ctx': {
        const pad = Number(flagValue(rest, '--pad', 2));
        const positional = stripFlags(rest, ['--pad'], ['--names']);
        if (positional.length < 1) throw new Error('Usage: ats ctx <file|dir> [symbol|start:end] [--pad N]');
        process.stdout.write(contextBundle(positional[0], positional[1], { pad, names: rest.includes('--names') }) + '\n');
        break;
      }

      case 'pack': {
        const budget = Number(flagValue(rest, '--budget', rest.includes('--budget') ? NaN : 1200));
        const refs = stripFlags(rest, ['--budget'], ['--compact']);
        process.stdout.write(contextPack(refs, { budget, compact: rest.includes('--compact') }) + '\n');
        break;
      }

      case 'outline': {
        const positional = stripFlags(rest, ['--max-files']);
        const maxFiles = Number(flagValue(rest, '--max-files', 60));
        process.stdout.write(outlineTarget(positional[0] || '.', { maxFiles }) + '\n');
        break;
      }

      case 'slice': {
        const pad = Number(flagValue(rest, '--pad', 2));
        const positional = stripFlags(rest, ['--pad']);
        if (positional.length < 2) throw new Error('Usage: ats slice <file> <symbol|start:end> [--pad N]');
        process.stdout.write(sliceFile(positional[0], positional[1], { pad }) + '\n');
        break;
      }

      case 'search': {
        const maxMatches = Number(flagValue(rest, '--max', 40));
        const positional = stripFlags(rest, ['--max'], ['--locations']);
        if (positional.length < 1) throw new Error('Usage: ats search <pattern> [dir] [--max N]');
        process.stdout.write(searchCode(positional[0], positional[1] || '.', { maxMatches, locations: rest.includes('--locations') }) + '\n');
        break;
      }

      case 'run': {
        const split = rest.indexOf('--');
        const options = split < 0 ? rest : rest.slice(0, split);
        const maxLines = Number(flagValue(options, '--max-lines', 45));
        const command = split < 0 ? stripFlags(rest, ['--max-lines', '--budget'], ['--private', '--signals']) : rest.slice(split + 1);
        const res = runFiltered(command.join(' '), logOptions(options, maxLines));
        if (res.output) process.stdout.write(res.output + '\n');
        process.exitCode = res.exitCode;
        break;
        break;
      }

      case 'filter': {
        const maxLines = Number(flagValue(rest, '--max-lines', 45));
        const input = readStdin();
        if (!input.trim()) {
          process.stderr.write('[ats filter] No stdin received. Pipe a command into it: npm test 2>&1 | ats filter\n');
          process.exit(2);
        }
        const res = filterStream(input, logOptions(rest, maxLines));
        process.stdout.write(res.text + '\n');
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
        const res = (await import('../src/repo-map.mjs')).generateRepoMap(positional[0] || '.', { writeToFile: !stdoutOnly });
        if (!stdoutOnly) process.stdout.write(`[ats map] Saved compact repo memory -> ${res.mapPath}\n`);
        process.stdout.write(res.content + '\n');
        break;
      }

      case 'handoff': {
        const writeFile = rest.includes('--write');
        const note = flagValue(rest, '--note', '');
        const positional = stripFlags(rest, ['--note'], ['--write', '--stdout']);
        const res = (await import('../src/handoff.mjs')).generateHandoff({ cwd: positional[0] || process.cwd(), note, writeToFile: writeFile });
        if (res.handoffPath) process.stdout.write(`[ats handoff] Saved (~${res.tokens} tok) -> ${res.handoffPath}\n`);
        process.stdout.write(res.content + '\n');
        break;
      }

      case 'audit': {
        const asJson = rest.includes('--json');
        const positional = stripFlags(rest, [], ['--json']);
        const rep = (await import('../src/auditor.mjs')).auditEnvironment({ workspaceDir: positional[0] || process.cwd() });
        process.stdout.write(asJson ? JSON.stringify(rep, null, 2) + '\n' : rep.formatted + '\n');
        break;
      }

      case 'doctor': {
        const asJson = rest.includes('--json');
        const rep = (await import('../src/auditor.mjs')).doctorEnvironment({ workspaceDir: process.cwd() });
        process.stdout.write(asJson ? JSON.stringify(rep.checks, null, 2) + '\n' : rep.formatted + '\n');
        break;
      }

      case 'cost': {
        const positional = stripFlags(rest, ['--ctx', '--turns']);
        if (!positional[0]) throw new Error('Usage: ats cost <file> [symbol] [--ctx N] [--turns N]');
        const contextTokens = Number(flagValue(rest, '--ctx', DEFAULT_SESSION.contextTokens));
        const turnsRemaining = Number(flagValue(rest, '--turns', DEFAULT_SESSION.turnsRemaining));
        process.stdout.write(costReport(positional[0], positional[1], { contextTokens, turnsRemaining }) + '\n');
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
        const ledger = readLedger();
        process.stdout.write((await import('../src/auditor.mjs')).formatGainReport() + '\n');
        // Modelled session saving, clearly separated from the measured CLI numbers above.
        const modelled = compareStrategies({
          baseline: [ledger.totalRawTokens],
          shielded: [ledger.totalOutTokens],
          contextTokens: DEFAULT_SESSION.contextTokens,
          turnsRemaining: DEFAULT_SESSION.turnsRemaining,
        });
        process.stdout.write(
          `\nModelled input reduction (one uncached batch): ~${formatCompactNumber(modelled.saved)} tok ` +
            `(context ${DEFAULT_SESSION.contextTokens}, ${DEFAULT_SESSION.turnsRemaining} turns). ` +
            'Model, not measurement — see src/cost.mjs.\n'
        );
        if (ledger.totalCalls === 0) {
          process.stdout.write(
            'No calls recorded in this ledger — run `ats doctor`.\n'
          );
        }
        break;
      }

      case 'compress-rule': {
        const writeChanges = rest.includes('--write');
        const positional = stripFlags(rest, [], ['--write']);
        if (!positional[0]) throw new Error('Usage: ats compress-rule <file> [--write]');
        const res = (await import('../src/auditor.mjs')).compressMarkdownRule(positional[0], { writeChanges });
        process.stdout.write(
          `[ats compress-rule] ${res.filePath}: ~${res.beforeTokens} -> ~${res.afterTokens} tok (saved ~${res.savedTokens} tok)${
            res.backupPath ? ` | backup: ${res.backupPath}` : ' [dry-run, pass --write to apply]'
          }\n`
        );
        break;
      }

      case 'mcp': {
        (await import('../src/mcp-server.mjs')).startMcpServer();
        break;
      }

      case 'version':
      case '--version':
      case '-v':
        process.stdout.write(`ats ${VERSION}\n`);
        break;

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
