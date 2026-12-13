# Apex Token Shield (`ats`)

> **Zero-Dependency Hybrid Token Shield, Surgical Code Slicer, Overflow Log Vault, and Model-Tier Cognitive Equalizer for AI Coding Agents.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Dependencies: 0](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)
[![Node.js: >=18](https://img.shields.io/badge/node-%3E%3D18.0.0-success.svg)](./package.json)
[![Workflow I/O Savings: 98.8%](https://img.shields.io/badge/I%2FO_Token_Savings-98.8%25-blueviolet.svg)](./benchmarks/run-benchmark.mjs)
[![Supported Agents: 7+](https://img.shields.io/badge/Agents-Claude_%7C_Codex_%7C_Gemini_%7C_Copilot_%7C_Cursor_%7C_Windsurf-orange.svg)](#supported-ai-agents)

**Languages:** **English** | **[العربية (Arabic Guide)](./README.ar.md)**

---

## Why Apex Token Shield Exists

AI coding agents routinely burn **70%–95% of your token quota** before writing a single useful line of code:
1. **Blind Full-File Reads:** Reading a 1,500-line module just to edit one 20-line method—and re-paying that context tax on every subsequent turn.
2. **Terminal & Lockfile Floods:** Dumping 1,000+ passing test lines, ANSI spinners, or a 20,000-token `package-lock.json` diff into the conversation.
3. **Always-On Rule & MCP Bloat:** Injecting multi-kilobyte instruction prose and `@file` force-loads on every single prompt.
4. **Model-Tier Failure Asymmetry:**
   - **Low / Fast Models** skip structural checks, guess signatures, miss boundary edge cases (`NaN`, `null`, negative inputs), and burn **3x–5x tokens in retry loops**.
   - **High / Reasoning Models** wander across 15 tangential files and write 600-word essays for 5-line fixes.
5. **Cold-Start Amnesia:** Re-discovering your stack, scripts, and folder topology from scratch in every new chat session.

**Apex Token Shield** solves all five leaks simultaneously—automatically, without needing `@mention`, with **zero external npm or compiled C++/Rust dependencies**.

---

## How It Compares to Existing Tools

| Capability | `rtk` (Rust Token Killer) | `context-mode` / Repo MCPs | `context-compress` | `mcp-compressor` | Prompt-Only Skills | **Apex Token Shield** |
|---|---|---|---|---|---|---|
| Terminal & Test Log Compression | Yes | Partial | No | No | No | **Yes (`ats run`)** |
| Overflow Log Vault (0% Data Loss) | No | SQLite (native C++) | No | No | No | **Yes (`ats vault`)** |
| Multi-Language Symbol & End-Line Slicer | No | MCP schema tax | No | No | No | **Yes (`ats outline` & `slice`)** |
| Symbol-Scoped Code Search | No | Partial | No | No | No | **Yes (`ats search`)** |
| Lockfile-Safe Semantic Git Diff | Partial | No | No | No | No | **Yes (`ats diff`)** |
| Zero-Git-Pollution Session Repo Map | No | Separate tool | No | No | No | **Yes (`ats map`)** |
| Global Rule & MCP Token Bloat Doctor | No | No | Static only | MCP only | No | **Yes (`ats audit` & `compress-rule`)** |
| Low-Model IQ Boost + High-Model Governor | No | No | No | No | Weak prose | **Yes (4-Point Micro-Contract)** |
| Zero Native / Compiled Dependencies | No (Rust binary) | No (Tree-sitter/SQLite) | Python/LLM | Node/Rust | Yes | **Yes (Pure Node ESM)** |
| Non-Destructive 7-Agent Auto-Installer | Partial (`rtk` coexists!) | No | No | No | No | **Yes (`install.mjs` + Backups)** |

> **Coexistence Note:** Already using `rtk` or custom agent hooks? Apex Token Shield uses non-destructive delimited markers (`<!-- APEX-TOKEN-SHIELD:START -->`) and timestamped backups—preserving `@RTK.md` and existing lifecycle hooks 100% intact.

---

## Architecture: Four-Layer Hybrid Engine

```mermaid
flowchart TD
    Kernel["Layer 1: Always-On Micro-Kernel (<= 140 tokens/turn)\nAuto-active across Claude, Codex, Gemini/Antigravity, Copilot, Cursor, Windsurf"]
    Equalizer["Layer 2: Dual-Tier Cognitive Equalizer & Progressive Skill\n4-Point Pre-Edit Gate + 2-Strike Circuit Breaker + [eco] [max] [map] [audit]"]
    Engine["Layer 3: Zero-Token Local CLI Engine (ats)\noutline | slice | search | run + vault | diff | map | audit | gain"]
    Installer["Layer 4: Non-Destructive Universal Installer\nTimestamped Backups + Delimited Markers + Lossless Rule Compressor"]

    Kernel --> Equalizer
    Equalizer --> Engine
    Installer --> Kernel
    Installer --> Equalizer
    Installer --> Engine
```

### The Dual-Tier Cognitive Equalizer
- **Overclocking Low / Fast Models:** Forces a silent **4-Point Pre-Edit Gate** (confirm exact symbol bounds from source -> verify callers, types & `null`/`NaN`/boundary edge cases -> apply minimal surgical diff -> run 1 deterministic filtered check). In live head-to-head subagent testing on a lightweight `flash` model, the shielded agent caught a subtle JavaScript `typeof NaN === "number"` billing bug that the unshielded baseline missed—while consuming **54.6% fewer total session bytes**.
- **Governing High / Reasoning Models:** Caps speculative file wandering, blocks full-file reprints, isolates >5-file discovery to subagents, and halts blind retries after **2 consecutive identical failures** to force root-cause tracing via `ats vault`.

---

## Reproducible Empirical Benchmarks

Run `npm run benchmark` locally anytime to verify on your own machine:

| Workflow Scenario | Raw Agent Baseline | With Apex Token Shield | Token Reduction |
|---|---:|---:|---:|
| **1. Targeted Function Read** (375-line module) | `4,439 tok` | `263 tok` | **94.1%** |
| **2. Failing Test Suite Log** (306 lines w/ ANSI & warnings) | `4,781 tok` | `138 tok` | **97.1%** |
| **3. Git Diff w/ `package-lock.json` Update** | `23,337 tok` | `121 tok` | **99.5%** |
| **4. Cold-Start 13-Module Repo Onboarding** | `57,707 tok` | `550 tok` | **99.0%** |
| **TOTAL WORKFLOW I/O CONTEXT** | **`90,264 tok`** | **`1,072 tok`** | **98.8%** |

Live End-to-End Subagent Session Benchmark (including full system prompt, skill load, tool calls, and verification): **54.6% smaller full session transcript** (`38,379 B` -> `17,436 B`) with **higher edge-case accuracy**.

---

## 1-Command Smart Interactive Install (Never Installs Blindly)

Paste one universal command into **your AI Agent's chat** or **your terminal** on Windows, macOS, or Linux:

```bash
npx -y github:Mahm0ud-Wageeh/apex-token-shield
```

**What happens next?** It **never modifies your system blindly**. Instead, it auto-detects the AI tools on your machine and asks you to choose your preferred scope:

1. **All AI Tools on Your Machine (Global)** — `npx -y github:Mahm0ud-Wageeh/apex-token-shield --all`
2. **Global Folder of a Specific Tool Only** — `npx -y github:Mahm0ud-Wageeh/apex-token-shield --agent <antigravity|claude|codex|copilot|universal>`
3. **A Specific Project Folder Only (Zero Global Changes)** — `npx -y github:Mahm0ud-Wageeh/apex-token-shield --project "./your-project"`
Deploys `.github/copilot-instructions.md`, `.cursor/rules/apex-token-shield.mdc`, `.windsurfrules`, `.clinerules`, and generates `.git/info/apex-map.md` (zero `git status` pollution!).

---

## Supported AI Agents

| AI Agent / IDE | Global Auto-Target Installed | Progressive Skill Installed |
|---|---|---|
| **Antigravity / Gemini** | `~/.gemini/config/rules/apex-token-shield.md` | `~/.gemini/config/skills/using-token-shield/` |
| **Universal Agents Standard** | Recognized automatically | `~/.agents/skills/using-token-shield/` |
| **OpenAI Codex CLI** | `~/.codex/AGENTS.md` (delimited block) | `~/.codex/skills/using-token-shield/` |
| **Claude Code** | `~/.claude/CLAUDE.md` (delimited block) | `~/.claude/skills/using-token-shield/` |
| **GitHub Copilot** | `~/.copilot/copilot-instructions.md` + `.github/` | `~/.agents/skills/using-token-shield/` |
| **Cursor** | `.cursor/rules/apex-token-shield.mdc` (`--workspace`) | Supported via rules |
| **Windsurf / Cline** | `.windsurfrules` & `.clinerules` (`--workspace`) | Supported via rules |

---

## `ats` CLI Command Reference

```bash
# 1. Extract structural skeleton with exact start & end line bounds (TS/JS/Py/Go/Rust/Java/C#/C++/PHP/MD)
ats outline src/
ats outline src/billing.ts

# 2. Slice an exact function, class, method, or line window without reading the rest of the file
ats slice src/billing.ts processPayment
ats slice src/billing.ts 140:185 --pad 2

# 3. Search code with automatic enclosing-function annotations (skips node_modules, dist, lockfiles)
ats search "createHmac" src/

# 4. Run noisy builds/tests with ANSI stripping, pass-collapsing, warning dedup & Overflow Vault
ats run "npm test"

# 5. Query the full raw log of the last command without re-running it
ats vault info
ats vault grep "AssertionError"
ats vault tail 40

# 6. Semantic git diff that automatically suppresses 20,000-line lockfile hunks
ats diff
ats diff --staged

# 7. Build <=60-line zero-git-pollution architectural memory (.git/info/apex-map.md)
ats map

# 8. Audit per-turn global rule tax, @file force-loads & MCP bloat
ats audit

# 9. View empirical cumulative token savings telemetry
ats gain

# 10. Losslessly compress a bloated Markdown rule file (creates timestamped backup automatically)
ats compress-rule ~/.gemini/config/rules/my-heavy-rule.md --write
```

---

## Inline Prompt Power Switches

Drop any tag anywhere in your chat message to steer any AI model on the fly:

- **`[eco]`** — Ultra-economy mode: `<= 4` lines of output, zero commentary, minimum surgical reads.
- **`[max]`** — Maximum rigor mode: exhaustive edge-case, type, security, and concurrency verification while keeping file/log I/O 100% surgical.
- **`[map]`** — Build or refresh the repository's compact architectural memory (`ats map`).
- **`[audit]`** — Run `ats audit` + `ats gain` and report your live context efficiency.

---

## Verification, Status & Clean Uninstall

```bash
npm test                        # Run all 19 zero-dependency automated tests
npm run benchmark               # Run reproducible token compression benchmark
node install.mjs --status       # Inspect active agent integrations
node install.mjs --uninstall    # Remove cleanly (restores shared files, preserves backups)
```

---

## License

Released under the [MIT License](./LICENSE) by [Mahmoud Wageeh](https://github.com/Mahm0ud-Wageeh).
