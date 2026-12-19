# Apex Token Shield

[العربية](./README.ar.md) · [Quick start](#quick-start) · [Install](#install) · [MCP](#mcp) · [Benchmarks](#benchmarks) · [Troubleshooting](#troubleshooting)

**Give your coding agent the lines it needs.** Read functions across files under one token budget, find the failure in a long test run, and carry verified work into a fresh chat.

[![npm](https://img.shields.io/npm/v/apex-token-shield.svg)](https://www.npmjs.com/package/apex-token-shield)
[![CI](https://github.com/Mahm0ud-Wageeh/apex-token-shield/actions/workflows/ci.yml/badge.svg)](https://github.com/Mahm0ud-Wageeh/apex-token-shield/actions/workflows/ci.yml)
[![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-317048)](./package.json)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

Local CLI · 9 MCP tools · [Agent skill](./skills/using-token-shield/SKILL.md) · Zero runtime dependencies

## Quick start

Try this from the repository root with Node.js 18+. No install or API key required.

```sh
node bin/ats.mjs pack "src/tokens.mjs#estimateTokens" "src/cost.mjs#compareStrategies" --budget 500
```

**One request, two functions, 444 estimated tokens** in the [sample run](#benchmarks). Try `--budget 128` to see what happens when neither block fits.

```text
#1 over budget L62-91
#2 over budget L53-66
```

The numbers match input order. Ask for a smaller range such as `"src/cost.mjs#59:65"`, or raise the budget. A skipped block is never presented as a complete read.

![Two source files compared with targeted reads and a single budgeted pack](./assets/demo.svg)

## Install

**Choose one scope.** Preview the affected paths first. The commands below use the published npm release. For the code in this checkout, replace `npx -y apex-token-shield` with `node install.mjs`. Check `ats help` for `pack` when using an older release.

```sh
npx -y apex-token-shield --agent codex --dry-run
npx -y apex-token-shield --agent codex
ats doctor
```

| Where you work | Installer option | What changes |
|---|---|---|
| One project | `--project .` | Local engine, skill, workspace rules and repository map |
| One or more agents | `--agent codex,claude` | Selected global rules or skills and a shared CLI |
| All detected agents | `--all` | Detected integrations plus the universal skill |
| Chat without tools | [Copy the prompt](./templates/desktop-custom-instructions.md) | Only the instructions you paste |

Agent names include `codex`, `claude`, `antigravity`, `opencode`, `universal` and `copilot`. Copilot gets rules only. For a project install, run `node .agents/apex-token-shield/bin/ats.mjs help` from the project root.

Global options `--with-mcp` and `--with-hooks` apply to supported clients detected on the machine, even when `--agent` selects one. Preview them with `--dry-run`. Hooks can rewrite simple Claude Code commands and provide Codex reminders. Project-only installs skip these options.

## Use the skill

Try this in a coding agent after installation.

> [eco] Find the failing assertion, show the smallest relevant code block, and tell me what you verified.

`[eco]` aims for four lines. `[max]` asks for deeper verification, including edge cases. The skill can use native range reads when the CLI or MCP is unavailable.

| Task | CLI | MCP |
|---|---|---|
| Read a function or line range | `ats ctx src/tokens.mjs "estimateTokens,92:95" --pad 0` | `ats_ctx` |
| Read across files | `ats pack "a.ts#fn" "b.ts#8:14" --budget 800` | `ats_pack` |
| Find callers | `ats search "recordSavings" src --max 8` | `ats_search` |
| Review staged changes | `ats diff --staged` | `ats_diff` |
| Explore without saving a map | `ats map --stdout` | `ats_map` |
| Compress a supplied log | `npm test 2>&1 \| ats filter` | `ats_filter` |
| Inspect the latest saved run | `ats vault info` | `ats_vault` |
| Draft a handoff | `ats handoff --note "Verify the parser fix"` | `ats_handoff` |
| Model a read | `ats cost src/tokens.mjs estimateTokens` | `ats_cost` |

`pack` accepts 1–12 quoted targets, in priority order. Each takes an exact symbol or inclusive line range. Its budget defaults to 1,200 estimated tokens and accepts 128–32,000. Smaller later blocks can still fit. Symbol detection is heuristic. Use line ranges for ambiguous names.

`search` scans up to 250 eligible files. `diff` suppresses generated changes and lockfile hunks and previews large patches. Check `git status --short` for untracked files and inspect relevant omissions before signing off.

### Debug a noisy test run

```sh
ats run "npm test" --max-lines 25
ats vault info
ats vault grep "AssertionError" 5
```

`run` executes the command with CI enabled and preserves its exit code. Warnings and repeated passes can be collapsed. Check the vault notice and match the command and timestamp before querying a previous run. A pipe into `ats filter` can mask the original exit code.

**Local data.** The ledger stores estimates. `run` and MCP `ats_filter` may save raw output on truncation under `~/.apex-token-shield/vault`, with up to five history logs plus the latest copy. CLI `ats filter` skips the vault. Avoid sensitive logs and review handoffs before sharing. Set `APEX_TOKEN_SHIELD_HOME` to isolate runtime state, including in project installs.

## MCP

Start `ats mcp` through a stdio client. For manual setup, point the client's command at `node` and pass the absolute CLI path followed by `mcp`. [Client configuration and example tool calls](./skills/using-token-shield/references/desktop-prompt-pack.md).

For `ats_pack`, use these arguments from the repository root. Use absolute file paths if your client starts elsewhere.

```json
{
  "refs": ["src/tokens.mjs#estimateTokens", "src/cost.mjs#compareStrategies"],
  "budget": 500
}
```

## Benchmarks

Compare the same two functions from the quick start. The offline benchmark checks that the result contains both calculations.

| Read strategy | Calls | Estimated text tokens |
|---|---:|---:|
| Two complete files | 2 | 1,684 |
| Two `ctx` reads with `--pad 0` and indexes | 2 | 540 |
| One `pack` without indexes | 1 | **444** |

This sample used Node.js 24 on Windows. Results vary with source changes and line endings. Counts exclude agent instructions, tool wrappers and model output. Provider billing depends on actual usage and caching. [Measurement guide](./skills/using-token-shield/references/model-routing.md) · [Design comparisons](./benchmarks/field-notes.md)

```sh
npm test
npm run benchmark
```

`ats gain` shows net estimated text reduction, including expansions. `ats audit` lists rule sizes. `ats cost` models full replay without caching. [Optional live API benchmark](./benchmarks/real-api-proof.md) sends requests and can incur charges.

## Troubleshooting

- **No `ats` on PATH** — use the CLI binding printed by the installer or run `node bin/ats.mjs help` in this checkout.
- **Empty ledger** — run a real `ctx` or `pack` read, then `ats gain`. Native agent reads are outside the ledger.
- **Missing MCP tool** — check the configured engine path, restart the client and inspect its tools. See the [CLI guide](./skills/using-token-shield/references/cli-playbook.md) for fallback commands.

To inspect global integrations, run `npx -y apex-token-shield --status`. Remove project files with `npx -y apex-token-shield --uninstall --project .` or global integrations with `npx -y apex-token-shield --uninstall`. Keep any custom changes to managed files first. Project removal deletes its engine and backups. Global removal leaves the runtime data directory in place.

[MIT license](./LICENSE) · [Mahmoud Wageeh](https://github.com/Mahm0ud-Wageeh) · [Report an issue](https://github.com/Mahm0ud-Wageeh/apex-token-shield/issues)
