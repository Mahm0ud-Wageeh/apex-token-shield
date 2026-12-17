# Apex Token Shield (`ats`)

> Zero-dependency context control for AI coding agents. One call instead of two, smaller payloads, and a cost model that tells you the truth.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)
[![Node.js: >=18](https://img.shields.io/badge/node-%3E%3D18.0.0-success.svg)](./package.json)

**Languages:** **English** | **[العربية](./README.ar.md)**

---

## What it actually does

`ats` is a local CLI plus a 58-token instruction block. The agent reads code with one call, runs commands through a filter, and diffs without lockfile noise. Everything runs offline, with no dependencies, against any agent that can run a shell command: Codex, Claude Code, Antigravity, Copilot, Cursor, Windsurf, Cline, OpenCode.

```bash
ats ctx src/billing.ts settleInvoice   # one call: the exact block + an index of the rest of the file
ats run "npm test"                     # collapsed output, full log kept in the vault
ats diff                               # lockfile and generated hunks suppressed
npm test 2>&1 | ats filter             # hook-free: works anywhere a pipe works
ats doctor                             # why am I seeing no savings?
ats cost src/big.ts handler            # this file, with and without the shield
```

---

## Why v1 showed no savings

v1 shipped a 132-token always-on block and a headline of "98.8% saved". Users ran it and saw their limit drain exactly as before. Five causes, all still visible in the v1 tag:

1. **It measured the wrong thing.** `ats gain` counted tokens the CLI filtered against the CLI's own raw input. It never measured the session. When the agent did not call the CLI, it printed zero, which is indistinguishable from "the tool does nothing".
2. **The baseline was a straw man.** The old benchmark compared filtered output against dumping whole files and whole lockfile diffs. A real agent greps. Those 94-99% numbers were real arithmetic on a baseline that never happens.
3. **Two calls where one would do.** The instructions said `outline` then `slice`. In a chat-completion loop every round trip re-bills the entire context, so on ordinary files the second call cost more than it saved.
4. **The block taxed every turn.** 132 tokens per turn is ~7,900 tokens over a 60-turn session, paid whether or not any read was large.
5. **Nothing enforced it.** The hook shipped but was never wired into any agent config. Compliance was prose only, so a medium-tier model with an easy `shell` tool drifted back to `cat`.

And a small one: the estimator ran ~8% high, and the pass-line regex anchored a word boundary after `✔`, a non-word character, so the most common pass lines never matched and never collapsed. Fixing it took the failing-test scenario from 97.1% to 98.1%.

## What v2 changed

| | v1 | v2 |
|---|---|---|
| Read path | `outline` then `slice` (2 calls) | `ctx` (1 call: block + index) |
| Always-on block | 132 tok/turn | **58 tok/turn** |
| Savings report | CLI output only, unlabelled | measured CLI numbers + modelled session numbers, labelled |
| Benchmark | one blended percentage | tool output and billed session reported separately |
| Failure diagnosis | none | `ats doctor`, `ats cost` |
| Estimator bias | +8.1% | **+0.3%** (6.2% mean absolute, calibrated against `o200k_base`) |
| Hook-free path | none | `| ats filter` |
| PATH install | silently skipped | creates the shim dir, prints the fix, `doctor` verifies |

---

## The numbers, and what kind they are

`npm run benchmark` prints several parts. Measured and modelled are never added together.

### Five real tasks on this repository — measured

The commands an agent would actually run, on this repo's own files.

| Task | Baseline (no shield) | With `ats` | Cut |
|---|---:|---:|---:|
| Patch one function in a 600-line module | 5,500 tok | 1,100 tok | 79.1% |
| Orient in an unfamiliar 500-line module | 6,600 tok | 236 tok | 96.4% |
| Find one helper across `src/` | 22,400 tok | 443 tok | 98.0% |
| Review a real commit diff | ~37,000 tok | ~17,000 tok | 54% |
| Run one test file and read the result | 235 tok | 155 tok | 34.0% |
| **Total** | **~72,000 tok** | **~19,000 tok** | **74%** |

The same five tasks, billed the way an agent loop bills them (14,000-token context, six turns left): **1.1M → 692K, about 35% less**. That is the number that maps to your limit, and it is the one worth quoting.

The commit-diff row depends on this repository's own history, so it moves by a few hundred tokens between checkouts. `npm run benchmark` prints the exact figures for yours.

### Synthetic scenarios — measured tool output

| Scenario | Baseline (same step, no shield) | With `ats` | Cut |
|---|---:|---:|---:|
| Targeted edit read, 375-line module | 4,100 tok | 181 tok | 95.6% |
| Failing test output, 306 lines | 4,400 tok | 85 tok | 98.1% |
| Diff with `package-lock.json` | 21,700 tok | 112 tok | 99.5% |
| Cold start, 13 modules | 53,400 tok | 509 tok | 99.0% |
| **Total** | **83,600 tok** | **887 tok** | **98.9%** |

### Billed session — modelled

Context 14,000 tokens, six turns billed after the read. Each turn re-bills the whole context, so a token added to history is billed once per remaining turn.

| Scenario | Baseline billed | v1 (`outline`+`slice`) | v2 (`ctx`) |
|---|---:|---:|---:|
| Targeted edit read | 140.7K | 131.7K (6.5%) | 113.3K (19.5%) |
| Failing test output | 142.9K | 112.6K (21.2%) | 112.6K (21.2%) |
| Diff with lockfile | 264.0K | 112.8K (57.3%) | 112.8K (57.3%) |
| Cold start, 13 modules | 973.9K | 115.6K (88.1%) | 115.6K (88.1%) |

No model is invoked and no network call is made. The parameters live in `src/cost.mjs` and change the answer, which is why they are printed next to every number.

### Where the shield loses

`ats cost` answers this per file. At a 14k context with six turns left, the old two-call pattern only pays once a full read passes ~2,800 tokens (roughly 244 lines). Below that, one read is cheaper — the table above shows the cost on a 375-line file: 6.5% saved with two calls against 19.5% with one.

That is why v2 has one read command, and why no outline-then-slice recipe appears anywhere in its instructions.

---

## Install

```bash
npx -y github:Mahm0ud-Wageeh/apex-token-shield
```

It never installs blind. It detects your tools and asks for a scope:

1. **All AI tools on this machine** — `--all`
2. **One tool's global folder** — `--agent <codex|claude|antigravity|copilot|opencode|universal>`
3. **One project folder only, zero global changes** — `--project "./app"`

Then check it landed:

```bash
ats doctor
```

`doctor` is the first command to run when savings do not appear. It separates the three failures that look identical: the CLI never ran, the block is not installed, or `ats` does not resolve on PATH.

---

## Command reference

| Command | Purpose |
|---|---|
| `ats ctx <file> [symbol\|start:end]` | One call: exact block plus an index of the rest of the file |
| `ats ctx <file>` | One call: symbol map with line ranges |
| `ats run "<cmd>"` | Run with ANSI stripping, pass collapsing, warning dedup, raw log vaulted |
| `ats filter` | Same compressor over stdin, for any command and any agent |
| `ats vault <info\|grep\|tail\|head>` | Query the raw log of the last run without re-running it |
| `ats diff` | Semantic diff, lockfile and generated hunks suppressed |
| `ats search <pattern> [dir]` | Symbol-annotated search, skips build dirs |
| `ats map` | 60-line repo memory in `.git/info/apex-map.md`, no `git status` noise |
| `ats audit` | Per-turn rule tax, `@file` force-loads, MCP server count |
| `ats doctor` | Install, PATH and usage diagnosis |
| `ats gain` | Measured CLI savings, then modelled session savings |
| `ats cost <file> [symbol]` | What one read costs with and without the shield |
| `ats compress-rule <file> [--write]` | Lossless Markdown rule compression, with a timestamped backup |

`outline` and `slice` still exist for compatibility. Nothing new should use them.

## Supported agents

| Agent | Global target | Skill |
|---|---|---|
| Antigravity / Gemini | `~/.gemini/config/rules/apex-token-shield.md` | `~/.gemini/config/skills/using-token-shield/` |
| Universal agents standard | recognized automatically | `~/.agents/skills/using-token-shield/` |
| OpenAI Codex CLI | `~/.codex/AGENTS.md` (delimited block) | `~/.codex/skills/using-token-shield/` |
| Claude Code | `~/.claude/CLAUDE.md` (delimited block) | `~/.claude/skills/using-token-shield/` |
| GitHub Copilot | `~/.copilot/copilot-instructions.md` | `~/.agents/skills/` |
| Cursor | `.cursor/rules/apex-token-shield.mdc` | via rules |
| Windsurf / Cline | `.windsurfrules`, `.clinerules` | via rules |
| OpenCode | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/skills/` |

Installation is non-destructive: delimited markers, timestamped backups, and existing `@RTK.md` or custom hooks left alone. `--uninstall` restores shared files and keeps the backups.

## Verification

```bash
npm test            # 34 zero-dependency tests
npm run benchmark   # measured tool output, modelled session cost, break-even, calibration
ats doctor
node install.mjs --status
node install.mjs --uninstall
```

`benchmarks/tokenizer-calibration.json` records how far the built-in estimator is from a real BPE tokenizer, and `benchmarks/calibrate.py` regenerates it.

## License

MIT © [Mahmoud Wageeh](https://github.com/Mahm0ud-Wageeh)
