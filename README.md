# Apex Token Shield

[Ø§Ù„Ø¹Ø±Ø¨ÙŠØ©](./README.ar.md) Â· [Quick start](#quick-start) Â· [Install](#install) Â· [MCP](#mcp) Â· [Benchmarks](#benchmarks) Â· [Troubleshooting](#troubleshooting)

**Give your coding agent the lines it needs.** Read functions across files under one token budget, find the failure in a long test run, and carry verified work into a fresh chat.

[![npm](https://img.shields.io/npm/v/apex-token-shield.svg)](https://www.npmjs.com/package/apex-token-shield)
[![CI](https://github.com/Mahm0ud-Wageeh/apex-token-shield/actions/workflows/ci.yml/badge.svg)](https://github.com/Mahm0ud-Wageeh/apex-token-shield/actions/workflows/ci.yml)
[![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-317048)](./package.json)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

Local CLI Â· 9 MCP tools Â· [Agent skill](./skills/using-token-shield/SKILL.md) Â· Zero runtime dependencies

## Quick start

Try the CLI in a Node.js project without modifying agent settings. The example reads the start of your local package manifest and finds the line containing a unique field.

```sh
npx --yes --package=apex-token-shield ats pack "package.json#1:3" "package.json#~scripts" --budget 300
```

If the literal occurs on several lines, Apex reports an ambiguous anchor. Use a longer literal or a range. The literal is case sensitive and includes up to two lines on each side. A block already covered by a prior result points back to it.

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

`--agent` limits optional `--with-mcp` and `--with-hooks` integrations to the selected clients. Use `--all` for all detected integrations. Project-only installs skip both. Preview with `--dry-run`. Check any **Skipped** paths before restarting a client. Existing incompatible JSON and independently configured servers are left alone.

Hooks are optional. Claude Code can rewrite simple commands, subject to its permission checks. Codex receives reminders. Shell expressions and pipelines stay untouched. For a project uninstall use `npx -y apex-token-shield --uninstall --project .`. Global removal uses `--uninstall` alone. Backups, runtime data and edited skill files may remain.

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

`pack` accepts 1â€“12 quoted targets, in priority order. Each takes an exact symbol or inclusive line range. Its budget defaults to 1,200 estimated tokens and accepts 128â€“32,000. Smaller later blocks can still fit. Symbol detection is heuristic. Use line ranges for ambiguous names.

`search` scans up to 250 eligible files. `diff` suppresses generated changes and lockfile hunks and previews large patches. Check `git status --short` for untracked files and inspect relevant omissions before signing off.

### Debug a noisy test run

```sh
ats run "npm test" --max-lines 25
ats vault info
ats vault grep "AssertionError" 5
```

`run` executes the command with CI enabled and preserves its exit code. Warnings and repeated passes can be collapsed. Check the vault notice and match the command and timestamp before querying a previous run. A pipe into `ats filter` can mask the original exit code.

For a large build, use `ats run "npm test" --private --budget 400`. In MCP, pass `{"text":"FAIL checkout","budget":400,"private":true}` to `ats_filter`. The budget includes notices and defaults to 1,600 estimated tokens. Both routes accept 128â€“32,000. Long lines can be shortened around a failure.

**Privacy.** Private mode skips Apex ledger and vault writes for that log. Set `APEX_TOKEN_SHIELD_PRIVATE=1` to skip usage recording across commands and omit prior vault data from handoffs. Output still reaches your client. This does not redact secrets, isolate the child process or prevent explicit file writes.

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

## Targeted reads and diagnostics

- `ats pack "config.json#/engines/node" --compact` selects one JSON scalar with JSON Pointer. Scalar values keep `false`, `0`, `null`, and strings intact.
- `ats ctx src/file.ts --names` returns detected export names. `ats search "term" src --locations` returns only `path:line` matches.
- `ats filter --signals` keeps recognized failures, warnings, assertions, and nearby evidence. It also compresses repeated timestamped output and consecutive identical TypeScript diagnostics.
- `ats diff` samples the beginning, middle, and end of large additions and deletions. Lockfiles remain summarized.

The [offline competitive evaluation](evaluation/RESULTS.md) includes the fixture, reproduction steps, exact checks, and measured output. It is bounded evidence for these tasks and does not claim universal superiority or provider billing savings.
## Benchmarks

Compare the same two functions from the quick start. The offline benchmark checks that the result contains both calculations.

| Read strategy | Calls | Estimated text tokens |
|---|---:|---:|
| Two complete files | 2 | 1,684 |
| Two `ctx` reads with `--pad 0` and indexes | 2 | 540 |
| One `pack` without indexes | 1 | **444** |

This sample used Node.js 24 on Windows. Results vary with source changes and line endings. Counts exclude agent instructions, tool wrappers and model output. Provider billing depends on actual usage and caching. [Measurement guide](./skills/using-token-shield/references/model-routing.md) Â· [Design comparisons](./benchmarks/field-notes.md)

```sh
npm test
npm run smoke:package
npm run benchmark
```

`ats gain` shows net estimated text reduction, including expansions. `ats audit` lists rule sizes. `ats cost` models full replay without caching. [Optional live API benchmark](./benchmarks/real-api-proof.md) sends requests and can incur charges.

## Troubleshooting

- **No `ats` on PATH** â€” use the CLI binding printed by the installer or run `node bin/ats.mjs help` in this checkout.
- **Empty ledger** â€” run a real `ctx` or `pack` read, then `ats gain`. Native agent reads are outside the ledger.
- **Missing MCP tool** â€” check the configured engine path, restart the client and inspect its tools. See the [CLI guide](./skills/using-token-shield/references/cli-playbook.md) for fallback commands.

To inspect global integrations, run `npx -y apex-token-shield --status`. Remove project files with `npx -y apex-token-shield --uninstall --project .` or global integrations with `npx -y apex-token-shield --uninstall`. Keep any custom changes to managed files first. Project removal deletes its engine and backups. Global removal leaves the runtime data directory in place.

[MIT license](./LICENSE) Â· [Mahmoud Wageeh](https://github.com/Mahm0ud-Wageeh) Â· [Report an issue](https://github.com/Mahm0ud-Wageeh/apex-token-shield/issues)
