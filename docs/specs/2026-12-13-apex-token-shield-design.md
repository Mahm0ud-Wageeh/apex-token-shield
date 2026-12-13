# Apex Token Shield (درع التوكنز الفائق) — V2 World-Class Architectural Specification

- **Date:** 2026-12-13
- **Repository:** `https://github.com/Mahm0ud-Wageeh/apex-token-shield.git`
- **Status:** Approved & Upgraded post-Competitive Intelligence Audit
- **Target Runtimes (7 Ecosystems):**
  1. Antigravity / Gemini (`~/.gemini/config/rules` & `skills`)
  2. Universal Agent Skills (`~/.agents/skills` — Codex, Copilot CLI, Gemini CLI)
  3. OpenAI Codex CLI (`~/.codex/AGENTS.md` & `skills`)
  4. Claude Code (`~/.claude/CLAUDE.md` & `skills`)
  5. GitHub Copilot (`~/.copilot/copilot-instructions.md` & `.github/copilot-instructions.md`)
  6. Cursor (`.cursor/rules/apex-token-shield.mdc`)
  7. Windsurf & Cline (`.windsurfrules` & `.clinerules`)
- **Host OS & Runtime:** Windows, macOS, Linux — Pure Node.js `>=18` ESM with **ZERO external npm dependencies** (0 supply-chain risk, instant `npx github:Mahm0ud-Wageeh/apex-token-shield` execution).

---

## 1. Competitive Landscape & Why Apex Token Shield Stands Alone

| Capability | `rtk` (Rust Token Killer) | `context-mode` / Repo MCPs | `context-compress` | `mcp-compressor` | Prompt-Only Skills | **Apex Token Shield** |
|---|---|---|---|---|---|---|
| Terminal & Build Log Compression | Yes | Partial | No | No | No | **Yes (`ats run` + Vault)** |
| Overflow Log Vault (Zero Data Loss) | No | SQLite (C++ dep) | No | No | No | **Yes (`ats vault`)** |
| Surgical Symbol & End-Line Extraction | No | Requires MCP overhead | No | No | No | **Yes (`ats outline` & `slice`)** |
| Token-Budgeted Symbol Search | No | Partial | No | No | No | **Yes (`ats search`)** |
| Lockfile-Safe Semantic Git Diff | Partial | No | No | No | No | **Yes (`ats diff`)** |
| Zero-Git-Pollution Session Repo Map | No | Separate tool | No | No | No | **Yes (`ats map`)** |
| Global Rule & MCP Token Bloat Doctor | No | No | Static only | MCP only | No | **Yes (`ats audit` & `compress-rule`)** |
| Low-Model IQ Boost + High-Model Governor | No | No | No | No | Weak prose | **Yes (4-Point Micro-Contract)** |
| Zero Native/Compiled Dependencies | No (Rust bin) | No (SQLite/Tree-sitter) | Python/LLM | Node/Rust | Yes | **Yes (100% Pure Node ESM)** |
| Non-Destructive 7-Agent Auto-Installer | Partial | No | No | No | No | **Yes (`install.mjs` + Backups)** |

---

## 2. Seven-Pillar System Design

### Pillar 1: Always-On Micro-Kernel (`kernel/apex-kernel.md` — Strictly <= 140 Tokens)
Injected via idempotent `<!-- APEX-TOKEN-SHIELD:START --> ... <!-- APEX-TOKEN-SHIELD:END -->` markers across global agent files. Enforces:
1. **Surgical Read Law:** Never read full files >120 lines; run `ats outline` or `ats slice` (or targeted search + 40-line window) first. Never re-read unchanged in-context files.
2. **Pre-Edit Silent Micro-Contract (Tier Equalizer):** Verify exact symbol/bounds -> Check callers, types & null/boundary edge cases -> Apply minimal diff (never reprint full unchanged files) -> Verify with 1 deterministic check.
3. **Terminal & Diff Shield:** Route noisy builds/tests through `ats run "<cmd>"` and diffs through `ats diff`. Check local `.git/info/apex-map.md` (or `.agents/apex-map.md`) before scanning an unfamiliar repo. Delegate >5-file discovery to an isolated subagent when available.
4. **2-Strike Circuit Breaker:** After 2 consecutive failures on the same error, STOP speculative edits; inspect exact root cause (`ats slice` / `ats vault`) before edit #3.
5. **Adaptive Brevity & Inline Switches:** Concise executive replies during execution; thorough depth on architecture. Honor `[eco]`, `[max]`, `[map]`, `[audit]`.

### Pillar 2: SDO-Optimized Progressive Skill (`skills/using-token-shield/`)
- `SKILL.md`: Third-person `Use when...` trigger description (no workflow summary shortcut), `<320` words core body, positive output contracts, rationalization counter-table, and red-flags stop list.
- `references/cli-playbook.md`: Comprehensive `ats` recipes, language support matrix, and subagent isolation patterns.

### Pillar 3: Surgical Code Intelligence (`src/code-intel.mjs`)
- **`ats outline <file|dir> [--max-depth N]`**: Multi-language structural parser (TS/JS/JSX/TSX, Python, Go, Rust, Java, C#, C/C++, PHP, Ruby, Markdown) that computes **both start AND end line numbers** (`L42-L88: export async function verifyToken(...)`) using brace/indent balancing while ignoring comments and string literals.
- **`ats slice <file> <symbol|start:end> [--pad N]`**: Extracts the exact function/class/method block by symbol name or line range with numbered lines, eliminating full-file reads.
- **`ats search <query> [dir] [--max N]`**: Fast regex/literal search auto-excluding `.git`, `node_modules`, `dist`, `build`, `.next`, `vendor`, `coverage`, and lockfiles/minified files, annotating each match with its enclosing symbol header!

### Pillar 4: Terminal, Vault & Git Proxy (`src/log-shield.mjs`)
- **`ats run <cmd...>`**: Executes command, strips ANSI sequences, `\r` spinners, and download/progress noise; collapses passing test suites into a 1-line summary; deduplicates repeated lines (`[x18] ...`); extracts all error/failure blocks with surrounding context; stores raw output in `~/.apex-token-shield/vault/latest.log` (plus history ring buffer of last 5 runs) whenever truncation occurs.
- **`ats vault [grep <pattern> | tail [N] | head [N] | info]`**: Queries the saved raw output of the last command with zero re-execution!
- **`ats diff [git-diff-args...]`**: Summarizes changed files (`+added/-removed`), automatically excludes massive lockfiles/generated bundles (reporting their stat line only), and caps per-file hunk noise cleanly.

### Pillar 5: Zero-Pollution Session Memory (`src/repo-map.mjs`)
- **`ats map [dir] [--stdout]`**: Generates a `<= 60-line` architectural digest (detected stack, scripts/entrypoints, directory topology, key exported symbols) and writes it to `.git/info/apex-map.md` (inside a git repo, so `git status` stays 100% clean!) or `.agents/apex-map.md` otherwise.

### Pillar 6: Token Bloat Doctor, Compressor & Savings Telemetry (`src/auditor.mjs` & `src/ledger.mjs`)
- **`ats audit [dir] [--json]`**: Audits all global & workspace instruction files (`~/.gemini`, `~/.claude`, `~/.codex`, `~/.copilot`, `~/.agents`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`) + MCP config files (`mcp_config.json`, `settings.json`, `.claude.json`), reporting per-turn token tax, `@file` force-load warnings, and high-cost files.
- **`ats gain [--reset | --json]`**: Displays empirical token savings dashboard from `~/.apex-token-shield/ledger.json` (total invocations, raw tokens intercepted, output tokens emitted, net tokens saved, compression ratio, breakdown by subcommand).
- **`ats compress-rule <file> [--write]`**: Deterministic lossless structural Markdown rule compressor (backs up original, strips redundant horizontal dividers, blank-line bloat, decorative callouts, and conversational filler while preserving 100% of code blocks, rules, lists, and BiDi/security invariants).

### Pillar 7: Universal 7-Agent Non-Destructive Installer (`src/installer.mjs` + `install.mjs` + `install.ps1` + `install.sh`)
- Automatic timestamped backups in `~/.apex-token-shield/backups/<timestamp>/` before any modification.
- Idempotent delimited marker updates (`<!-- APEX-TOKEN-SHIELD:START -->` / `<!-- APEX-TOKEN-SHIELD:END -->`) preserving `@RTK.md`, `TwoCode` hooks, and custom user rules.
- Installs `ats` shims (`~/.apex-token-shield/bin/ats.cmd` on Windows, `~/.apex-token-shield/bin/ats` on POSIX) and configures exact binary path inside the injected kernel.
- Supports `--install` (default), `--uninstall`, `--status`, `--dry-run`, and `--workspace <dir>` (for installing repo-level `.github/copilot-instructions.md`, `.cursor/rules/apex-token-shield.mdc`, `.windsurfrules`, `.clinerules`).
