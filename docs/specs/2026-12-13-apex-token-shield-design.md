# Apex Token Shield (درع التوكنز الفائق) — Architectural Design Specification

- **Date:** 2026-12-13
- **Status:** Draft for User Review
- **Target Runtimes:** Antigravity / Gemini (`~/.gemini`), Universal Agent Skills (`~/.agents`), OpenAI Codex CLI (`~/.codex`), Claude Code (`~/.claude`), GitHub Copilot (`~/.copilot` & `.github`), Cursor (`.cursor/rules`), Windsurf (`.windsurfrules`)
- **Host OS Support:** Windows (PowerShell), macOS, Linux (Zero external npm dependencies; pure Node.js >= 18)

---

## 1. Problem Statement & Core Engineering Thesis

AI coding agents burn 70%–92% of session tokens on **non-productive context noise** rather than solution synthesis:
1. **Blind Full-File Reads:** Loading 800–3,000 lines into context to inspect or edit a 20-line function.
2. **Always-On Rule Bloat:** Injecting multi-kilobyte global prose rules into every single conversation turn.
3. **Unfiltered Terminal Logs:** Dumping hundreds of lines of build, test, spinner, and stack-trace noise directly into main context.
4. **Model-Tier Failure Asymmetry:**
   - **Low / Fast Tiers** skip structural verification, guess file locations or signatures, fail on edge cases, and loop 3–5 times—burning more total tokens in retries than a single disciplined pass.
   - **High / Reasoning Tiers** over-explore tangential files, over-narrate chain-of-thought plans in chat, and reprint large code blocks unnecessarily.
5. **Session Amnesia:** Re-scanning the entire repository tree and config files at the start of every new chat session.

**Thesis:** Maximum output quality and minimum token consumption are not opposing trade-offs when waste is eliminated from **I/O, retries, rule bloat, and conversational fluff** while enforcing **100% engineering rigor on edge cases and verification**.

---

## 2. Four-Layer Hybrid Architecture

```text
+-------------------------------------------------------------------------+
| LAYER 1: Always-On Micro-Kernel Rule (<= 145 tokens per turn)           |
| Auto-injected via safe markers into ~/.gemini, ~/.codex, ~/.claude,     |
| ~/.copilot, and workspace templates. Zero @mention required.            |
+------------------------------------+------------------------------------+
                                     | triggers automatically on task
                                     v
+-------------------------------------------------------------------------+
| LAYER 2: Dual-Tier Cognitive Equalizer & Progressive Skill              |
| skills/using-token-shield/SKILL.md (On-demand progressive disclosure)   |
| - Low-Tier Boost: Silent 4-point Pre-Edit Micro-Contract (0 retries)    |
| - High-Tier Restraint: Anti-wandering cap + 2-strike circuit breaker    |
| - Bracket Switches: [eco] | [max] | [map] | [audit]                     |
+------------------------------------+------------------------------------+
                                     | offloads heavy I/O outside LLM
                                     v
+-------------------------------------------------------------------------+
| LAYER 3: Zero-Token Local CLI Engine (bin/ats.mjs — 0 dependencies)     |
| - ats outline <path>   -> AST-like symbol & line skeleton (~95% saved)  |
| - ats slice <f> <sym>  -> Exact symbol/line window extraction           |
| - ats run "<cmd>"      -> Build/test log compressor (~90%+ saved)       |
| - ats map [dir]        -> <=60-line local project memory (.apex-map.md) |
| - ats audit            -> Global rule token auditor & savings ledger    |
+------------------------------------+------------------------------------+
                                     | deployed & maintained by
                                     v
+-------------------------------------------------------------------------+
| LAYER 4: Universal Non-Destructive Installer & Open-Source Package      |
| - install.mjs + install.ps1 + install.sh (idempotent, backed up)        |
| - Lossless compression of existing bloated global rules (with backup)   |
| - Bilingual GitHub documentation (README.md + README.ar.md)             |
+-------------------------------------------------------------------------+
```

---

## 3. Component Specifications

### 3.1 Layer 1: Always-On Micro-Kernel (`kernel/apex-kernel.md`)

**Hard Budget:** Strictly **<= 145 tokens** (measured by word/subword count, ~95–115 English words in ultra-dense imperative contract syntax).

**Core Directives Enforced Unconditionally:**
1. **Surgical Read Law:** Never read full files >120 lines. First locate symbols/lines via native search or `node "<ATS_BIN>" outline <file>`, then read only the target `[start, end]` range (±25 lines). Never re-read unchanged files already in context.
2. **Pre-Edit Micro-Contract (Tier Equalizer):** Before any edit, silently verify 4 invariants:
   - Exact target symbol, signature, and line bounds confirmed from source;
   - Imports, callers, types, and boundary/null/error edge cases checked;
   - Minimal surgical edit applied (never reprint full unchanged files in chat);
   - Single deterministic verification command selected.
3. **Log & Exploration Shield:** Run noisy build/test commands through `node "<ATS_BIN>" run "<cmd>"` (or quiet flags). Delegate broad multi-area searches (>5 files) to an isolated subagent when available. If `.git/info/apex-map.md` or `.agents/apex-map.md` exists, read it first instead of re-scanning the repo.
4. **2-Strike Circuit Breaker:** After 2 consecutive failures on the same error, STOP blind retries—inspect exact root cause via targeted slice/trace before attempting edit #3.
5. **Adaptive Brevity & Mode Tags:** Default to concise executive output during execution (outcome + modified files + verification result; zero filler prose) and full depth only for architecture/design questions. Honor inline user tags:
   - `[eco]` — Ultra-lean output (<=4 lines), minimum viable tool calls.
   - `[max]` — Maximum architectural & edge-case rigor while preserving surgical file/log I/O.
   - `[map]` — Generate or refresh compact project memory via `ats map`.
   - `[audit]` — Report rule token footprint and cumulative `ats` token savings via `ats audit`.

### 3.2 Layer 2: Progressive Skill (`skills/using-token-shield/SKILL.md`)

Follows strict Skill Discovery Optimization (SDO):
- **YAML Frontmatter:**
  - `name: using-token-shield`
  - `description: Use when starting multi-file coding, debugging build or test failures, exploring unfamiliar repositories, operating under token budget constraints, or when [eco], [max], [map], or [audit] tags appear.` (Describes ONLY triggering conditions, never summarizing the workflow).
- **Body Budget:** <= 320 words. Uses **positive output contracts** and **observable conditionals** rather than soft guidance, plus a **Rationalization Counter-Table** and **Red Flags Checklist** covering common agent excuses ("I'll read the whole file just to be safe", "Let me run the full verbose test suite unfiltered", "Let me try one quick speculative fix").
- **Supporting Reference (`skills/using-token-shield/references/cli-and-memory.md`):** Detailed `ats` flags and compact memory format specification, loaded only when needed.

### 3.3 Layer 3: Zero-Token Local CLI Engine (`bin/ats.mjs`)

A single, standalone, zero-dependency Node.js ES module (`>=18`) installed to `~/.apex-token-shield/bin/ats.mjs` (with `ats.cmd` and `ats` shims):

| Subcommand | Input | Output Contract | Token Savings Mechanism |
|---|---|---|---|
| `outline <target>` | File or directory path | Compact `L<line>: <kind> <signature>` list (supports TS/JS/JSX/TSX, Python, Go, Rust, C#, Java, PHP, CSS, Markdown) | Replaces 500–3,000-line file reads with 15–40 lines (~92%–97% savings). |
| `slice <file> <query> [pad]` | File + symbol name or `start:end` | Exact matched symbol block or line window with line numbers | Prevents reading surrounding unrelated code. |
| `run <cmd...>` | Any shell command | Exit code + deduplicated errors/warnings + first 5 stack frames + summary line; strips ANSI codes, progress bars, and passing test noise | Compresses 1,000+ lines of `npm test` / `tsc` / `cargo` / `pytest` logs into <= 30 high-signal lines. |
| `map [dir]` | Workspace root (default `.`) | Writes & prints <= 60-line project digest (stack, scripts, top directories, entry points) to `.git/info/apex-map.md` (or `.agents/apex-map.md` if non-git) | Zero git pollution (`.git/info/` is local-only) + eliminates 10k+ token session cold-start discovery. |
| `audit [dir]` | Optional workspace root | Scans global & local rule files, estimates per-turn token cost (`bytes / 3.8` for Latin, `bytes / 2.2` for UTF-8 Arabic), and displays cumulative tokens saved from `~/.apex-token-shield/ledger.json` | Gives transparent, empirical visibility into real token overhead and savings. |

Every `outline`, `slice`, `run`, and `map` invocation appends `{ ts, cmd, rawBytes, outBytes, savedTokensEst }` to `~/.apex-token-shield/ledger.json` (capped/rolled safely) so `ats audit` reports real empirical savings.

### 3.4 Layer 4: Universal Non-Destructive Installer (`install.mjs`, `install.ps1`, `install.sh`)

**Safety & Idempotency Guarantees:**
1. **Timestamped Backup First:** Every modified target file is backed up to `~/.apex-token-shield/backups/<ISO-timestamp>/` with a `manifest.json` before any write occurs.
2. **Delimited Marker Injection:** For shared files (`~/.codex/AGENTS.md`, `~/.claude/CLAUDE.md`, `~/.copilot/copilot-instructions.md`), the installer ONLY replaces or appends text inside:
   ```markdown
   <!-- APEX-TOKEN-SHIELD:START -->
   ...kernel...
   <!-- APEX-TOKEN-SHIELD:END -->
   ```
   Existing content (such as `@RTK.md` in `~/.claude/CLAUDE.md` or `TwoCode` in `hooks.json`) remains **100% untouched**.
3. **Target Matrix Installed Automatically:**
   - **Core Engine:** `~/.apex-token-shield/bin/ats.mjs` (+ `ats` / `ats.cmd` shims)
   - **Antigravity / Gemini:**
     - Global Rule: `~/.gemini/config/rules/apex-token-shield.md`
     - Global Skill: `~/.gemini/config/skills/using-token-shield/`
   - **Universal Cross-Agent Skills (Codex, Copilot CLI, Gemini CLI):**
     - `~/.agents/skills/using-token-shield/`
   - **OpenAI Codex CLI:**
     - Global Rule: `~/.codex/AGENTS.md` (delimited block)
     - Global Skill: `~/.codex/skills/using-token-shield/`
   - **Claude Code:**
     - Global Rule: `~/.claude/CLAUDE.md` (delimited block appended cleanly after `@RTK.md`)
     - Global Skill: `~/.claude/skills/using-token-shield/`
   - **GitHub Copilot:**
     - Global Instructions: `~/.copilot/copilot-instructions.md`
   - **Project Templates (`templates/`):**
     - Drop-in `.github/copilot-instructions.md`, `.cursor/rules/apex-token-shield.mdc`, and `.windsurfrules` templates for repository-level sharing.
4. **Clean Uninstall (`node install.mjs --uninstall`):** Removes only the delimited marker blocks, standalone `apex-token-shield` files, and skill folders without touching user data.

### 3.5 Lossless Compression of Existing Machine Global Rules

On the user's machine, `~/.gemini/config/rules/` currently loads **11,137 bytes (~3,000+ tokens)** on every single turn:
- `agentos-orchestrator.md` (6,283 bytes)
- `rtl-bidi-rules.md` (4,854 bytes)

**Lossless Compression Specification:**
1. Copy both original files verbatim to `~/.apex-token-shield/backups/original-global-rules/`.
2. Rewrite both rules in dense, lossless operational contract form:
   - `agentos-orchestrator.md`: Preserve **all 11 trigger domains, all 13 specialist personas with traits, the 6-step DAG workflow, and all 4 security/backup/audit guardrails** while removing repetitive prose filler — targeting **<= 2,100 bytes** (~66% token reduction).
   - `rtl-bidi-rules.md`: Preserve **all 5 BiDi sections** (structural separation, no inline English/code inside Arabic sentences, `<div dir="rtl">` wrapper, native Arabic punctuation `، ؟ ؛`, `\u200F` protection, Arabic-first bullets, strict `ask_question` UI modal rules without Latin parentheses, LTR code blocks) while compressing verbose prose/duplicate markdown — targeting **<= 1,750 bytes** (~64% token reduction).
3. Net result: **Saves ~1,900+ tokens on EVERY SINGLE TURN automatically**, more than paying for the 145-token Apex Kernel 13x over before a single tool is even called!

---

## 4. Empirical Verification & TDD Strategy

1. **Automated CLI & Installer Test Suite (`tests/ats.test.mjs`):**
   - Verifies `outline` symbol extraction accuracy & >=85% byte reduction on a multi-hundred-line fixture.
   - Verifies `slice` exact symbol extraction.
   - Verifies `run` log compression >=85% reduction on simulated noisy build/test failures while retaining 100% of failing file:line assertions.
   - Verifies `map` creates <=60-line digest in local exclude path.
   - Verifies `install.mjs` idempotency (running twice produces zero duplicate blocks, preserves `@RTK.md`, and `--uninstall` cleanly restores).
   - Verifies `apex-kernel.md` stays strictly `<= 145` estimated tokens.
2. **RED vs. GREEN Live Subagent Pressure Benchmark (`tests/benchmark-report.md`):**
   - **RED (Baseline without Apex Token Shield):** Subagent solves a realistic multi-file bug + edge-case task on a realistic codebase fixture; record exact files/lines read, command output bytes pulled into context, total context bytes/tokens consumed, and edge-case pass rate.
   - **GREEN (With Apex Token Shield Kernel + Skill + `ats`):** Fresh subagent solves the exact same task under the same requirements; measure exact percentage reduction in context tokens consumed and verify 100% test & edge-case pass rate.

---

## 5. Repository Layout (GitHub-Ready Open Source Structure)

```text
apex-token-shield/
├── bin/
│   └── ats.mjs                       # Zero-dependency local token-shield CLI
├── kernel/
│   └── apex-kernel.md                # <=145-token Always-On Micro-Kernel template
├── skills/
│   └── using-token-shield/
│       ├── SKILL.md                  # SDO-optimized progressive skill
│       └── references/
│           └── cli-and-memory.md     # Deep CLI & project memory reference
├── templates/
│   ├── copilot-instructions.md       # Drop-in for .github/copilot-instructions.md
│   ├── cursor-apex-shield.mdc        # Drop-in for .cursor/rules/
│   └── .windsurfrules                # Drop-in for Windsurf workspaces
├── tests/
│   ├── ats.test.mjs                  # Node built-in test runner suite (node --test)
│   └── fixtures/                     # Multi-file realistic benchmark project
├── docs/
│   └── specs/
│       └── 2026-12-13-apex-token-shield-design.md
├── install.mjs                       # Cross-platform non-destructive installer
├── install.ps1                       # One-liner Windows PowerShell bootstrapper
├── install.sh                        # One-liner macOS/Linux POSIX bootstrapper
├── package.json                      # Metadata + `npx apex-token-shield` bin entry
├── README.md                         # English GitHub documentation + benchmarks
├── README.ar.md                      # Full RTL Arabic documentation + guide
└── LICENSE                           # MIT License
```
