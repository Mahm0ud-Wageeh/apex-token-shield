# Apex Token Shield (`ats`)

> A local CLI and MCP server for coding agents. Extract a function, filter a build log or inspect a diff before it enters the conversation. No runtime dependencies.

[![npm version](https://img.shields.io/npm/v/apex-token-shield.svg)](https://www.npmjs.com/package/apex-token-shield)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)
[![Node.js: >=18](https://img.shields.io/badge/node-%3E%3D18.0.0-success.svg)](./package.json)

**Languages:** **English** | **[العربية](./README.ar.md)**

![Apex Token Shield Demo](./assets/demo.svg)

---

## Why Apex Token Shield exists

Long tool responses can be sent back to the model on later turns. Apex estimates the size of that text. Actual charges depend on provider pricing, caching and what the client sends.

Try it from a checkout with Node.js 20 or 22. No install or API key is needed.

```sh
node bin/ats.mjs ctx src/tokens.mjs 1:5
npm test
npm run benchmark
```

The first command shows a numbered excerpt. The benchmark compares tool output and models session costs separately.

1. **Desktop & Chat Apps (Zero Terminal):** Built-in zero-dependency **MCP server (`ats mcp`)** for Claude Desktop, Cursor, Windsurf, and Antigravity — plus an ultra-compact **Desktop Custom Instructions Pack** (`templates/desktop-custom-instructions.md`) for ChatGPT, Claude Web/Projects, and Gemini App/Gems.
2. **IDE & Native-Tool Agents:** Sub-70-token universal kernel + progressive `SKILL.md` that uses 1-call bounded reads (native line ranges, MCP `ats_ctx`, or CLI `ats ctx`), parallel call batching, and prefix-cache hygiene.
3. **CLI & Terminal Agents:** Local offline CLI (`ats ctx`, `ats run`, `ats filter`, `ats diff`, `ats search`, `ats map`, `ats vault`) + optional **PreToolUse hook (`--with-hooks`)** for Claude Code.
4. **Multi-Model Playbook:** Concrete billing & routing guidance tailored to **Claude** (5× output cost, 90% prompt-cache prefix, Haiku triage), **Gemini** (Flash/Flash-Lite bulk scans, 200k tier discipline), and **OpenAI / Codex** (reasoning-token guard, stop-at-2-failures).
5. **Honest Cost Math:** Reports measured tool-output reduction and modelled multi-turn billed-session savings separately — never blending them into a fake marketing percentage.

```bash
ats ctx src/billing.ts settleInvoice,refund   # 1 call: multiple symbols + index (code, JSON, YAML, SQL, CSS, Vue)
ats run "npm test"                            # collapsed output, full log vaulted safely
ats diff                                      # lockfile and generated hunks suppressed
npm test 2>&1 | ats filter                    # hook-free pipe: works in any shell
ats handoff --note "finish auth fix"          # <=250-token brief to reset a long chat cleanly
ats mcp                                       # stdio MCP server (8 native tools, zero terminal)
ats doctor                                    # verify PATH, kernel budget, skill sync, usage
ats cost src/big.ts handler                   # honest per-file cost with and without the shield
```

---

## Works everywhere (Desktop Apps, IDE Agents, CLI)

| Environment | Integration | Terminal Required? |
|---|---|---|
| **Claude Desktop** | Built-in MCP (`--with-mcp`) + Desktop Custom Instructions | No |
| **ChatGPT Desktop/Web & Gemini App/Gems** | Ultra-compact Custom Instructions (`templates/desktop-custom-instructions.md`) | No |
| **Antigravity / Gemini** | Global Rule + `using-token-shield` Skill + optional MCP (`--with-mcp`) | Optional |
| **Cursor / Windsurf / Cline** | Workspace Rules + optional MCP (`--with-mcp`) | Optional |
| **Claude Code** | `CLAUDE.md` block + Skill + optional `PreToolUse` hook (`--with-hooks`) | Yes |
| **OpenAI Codex CLI / OpenCode / Copilot** | Global `AGENTS.md` / `copilot-instructions.md` + Skill | Yes |
| **Universal Agent Standard** | `~/.agents/skills/using-token-shield/` | Optional |

---

## Honest benchmarks (measured vs. modelled)

`npm run benchmark` prints measured tool output and modelled billed-session cost separately and never mixes them.

### Five real tasks on this repository — measured tool output

| Task | Baseline (no shield) | With `ats` | Cut |
|---|---:|---:|---:|
| Patch one function in a 600-line module | 5,500 tok | 1,100 tok | 79.1% |
| Orient in an unfamiliar 500-line module | 6,600 tok | 236 tok | 96.4% |
| Find one helper across `src/` | 22,400 tok | 443 tok | 98.0% |
| Review a real commit diff | ~37,000 tok | ~17,000 tok | 54% |
| Run one test file and read the result | 235 tok | 155 tok | 34.0% |
| **Total tool output** | **~72,000 tok** | **~19,000 tok** | **74%** |

The same five tasks billed the way an agent loop bills them (14,000-token context, six turns left): **~1.1M → ~692K (~35% less billed context)**. That is the real number that maps to your usage limit.

### Billed session — modelled (`src/cost.mjs`)

Context 14,000 tokens, six turns billed after the read. Every extra round-trip re-bills the entire context, which is why **one call (`ats ctx`) always beats two calls (`outline` + `slice`)**:

| Scenario | Baseline billed | Two-call (`outline`+`slice`) | One-call (`ats ctx`) |
|---|---:|---:|---:|
| Targeted edit read (375-line module) | 140.7K | 131.7K (6.5%) | **113.3K (19.5%)** |
| Failing test output (306 lines) | 142.9K | — | **112.6K (21.2%)** |
| Diff with `package-lock.json` | 264.0K | — | **112.8K (57.3%)** |
| Cold start, 13 modules | 973.9K | — | **115.6K (88.1%)** |

Token estimator bias: **+0.3% mean** (6.2% mean absolute error, calibrated against `o200k_base` in `benchmarks/tokenizer-calibration.json`).

---

## Install

```bash
npx -y apex-token-shield
```

*(Or from GitHub main: `npx -y github:Mahm0ud-Wageeh/apex-token-shield`)*

The installer **never** installs blind. It detects your installed tools and asks for your preferred scope:

1. **All AI tools on this machine** — `--all`
2. **One specific tool's global folder** — `--agent <antigravity|claude|codex|copilot|opencode|universal>`
3. **One project folder only (zero global changes)** — `--project "./app"`

Add optional desktop/hook integrations in the same command:

```bash
# Global install + register MCP server in detected desktop apps (Claude Desktop, Cursor, Windsurf, Antigravity)
npx -y apex-token-shield --all --with-mcp

# Also register Claude Code PreToolUse hook (auto-rewrites noisy `git diff` / `npm test` + nudges lockfiles)
npx -y apex-token-shield --all --with-mcp --with-hooks
```

Then verify your setup:

```bash
ats doctor
```

Installation is non-destructive: delimited markers, timestamped backups, existing `@RTK.md` or custom MCP/hook entries preserved. `--uninstall` cleanly removes only Apex Token Shield files and entries (never touching sibling files or directories).

---

## Command & MCP tool reference

| CLI Command | MCP Tool | Purpose |
|---|---|---|
| `ats ctx <file> [sym1,sym2\|s:e]` | `ats_ctx` | One call: exact block(s) + index (code, JSON, YAML, SQL, CSS, Vue/HTML) |
| `ats search <pattern> [dir]` | `ats_search` | Symbol-annotated search skipping build dirs & lockfiles |
| `ats diff [git-args...]` | `ats_diff` | Compact diff with lockfile/generated hunks suppressed |
| `ats map [dir]` | `ats_map` | <=60-line repo architecture map (`.git/info/apex-map.md`) |
| `ats run "<cmd>"` / `\| ats filter` | `ats_filter` | Compress noisy build/test logs, vault raw log safely |
| `ats vault <info\|grep\|tail\|head>` | `ats_vault` | Query raw log of the last run/filter without re-running |
| `ats handoff [dir] [--note "..."]` | `ats_handoff` | Ultra-compact (~200-tok) session handoff brief for fresh chats |
| `ats cost <file> [symbol]` | `ats_cost` | Honest multi-turn billed-token comparison for a file |
| `ats mcp` | — | Start zero-dependency stdio MCP server (8 tools) for desktop apps |
| `ats audit [dir]` | — | Audit per-turn rule tax, `@file` force-loads, MCP count |
| `ats doctor` | — | Check Node, PATH, usage, kernel budget, and skill sync |
| `ats gain [--reset\|--json]` | — | Measured CLI/MCP savings + modelled session savings |
| `ats compress-rule <file> [--write]` | — | Losslessly compress bloated Markdown rules (with backup) |

---

## Verification

```bash
npm test                # zero-dependency test suite (CLI, MCP, handoff, hooks, installer, cost)
npm run benchmark       # offline measured tool output + modelled session cost + calibration
npm run benchmark:api   # optional real Anthropic/Gemini/OpenAI API billing proof (see benchmarks/real-api-proof.md)
ats doctor
node install.mjs --status
```

## License

MIT © [Mahmoud Wageeh](https://github.com/Mahm0ud-Wageeh)
