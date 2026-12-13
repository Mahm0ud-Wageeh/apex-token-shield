# Apex Token Shield Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task with strict TDD (`node --test`). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build, verify, benchmark, globally deploy, and publish **Apex Token Shield (`Mahm0ud-Wageeh/apex-token-shield`)** — a zero-dependency, 7-agent hybrid token optimization and model-tier cognitive equalization system.

**Architecture:** Modular Node.js ESM core (`src/` + `bin/ats.mjs`) with zero external dependencies, paired with a `<=140`-token Always-On Micro-Kernel (`kernel/apex-kernel.md`), an SDO-compliant Progressive Skill (`skills/using-token-shield/SKILL.md`), workspace templates (`templates/`), and a non-destructive cross-agent installer (`install.mjs`, `install.ps1`, `install.sh`).

**Tech Stack:** Pure Node.js `>=18` ES Modules (`node:fs`, `node:path`, `node:os`, `node:child_process`, `node:test`, `node:assert/strict`), PowerShell 5.1+, POSIX `sh`, GitHub Flavored Markdown.

**Spec:** `docs/specs/2026-12-13-apex-token-shield-design.md`

## Global Constraints

- Zero external `npm` runtime or dev dependencies (`dependencies: {}`, `devDependencies: {}`).
- `kernel/apex-kernel.md` rendered text MUST stay strictly `<= 140` estimated tokens.
- All file paths and shell invocations MUST work on Windows (paths with spaces/backslashes, PowerShell/cmd) AND POSIX (macOS/Linux).
- Installer MUST take timestamped backups before modifying any file and MUST preserve existing content outside `<!-- APEX-TOKEN-SHIELD:START -->` / `<!-- APEX-TOKEN-SHIELD:END -->` markers (including `@RTK.md` and `TwoCode` hooks).
- Zero secrets, zero hardcoded machine usernames in repository source files (`os.homedir()` dynamic resolution only).

## Review Focus

1. **Braces/keywords inside strings or comments during `ats outline` & `ats slice`:** Functions containing `"{}"` in string literals or `// } comment` must not prematurely close symbol end-line tracking; tested in `tests/code-intel.test.mjs`.
2. **Python indentation-based block end detection in `ats outline` & `ats slice`:** Python `def`/`class` blocks have no braces and may contain blank lines or multi-line docstrings before closing; tested in `tests/code-intel.test.mjs`.
3. **Windows paths with spaces and exit-code preservation in `ats run`:** Commands that fail (`exit 1`) must propagate non-zero exit code AND still capture stderr+stdout into the compressed summary and Overflow Vault; tested in `tests/log-shield.test.mjs`.
4. **Idempotent marker replacement & clean uninstall on pre-existing `CLAUDE.md` (`@RTK.md` without trailing newline):** Running installer 3x then `--uninstall` must leave `@RTK.md` intact without duplicate markers or corrupted lines; tested in `tests/installer.test.mjs`.
5. **Multibyte UTF-8 (Arabic) token estimation & code-block preservation in `ats audit` & `ats compress-rule`:** Arabic UTF-8 text (~2.1 bytes/token vs ~3.8 bytes/token for ASCII) must be accurately estimated and fenced code blocks must remain byte-for-byte untouched during rule compression; tested in `tests/auditor.test.mjs`.

---

## File Structure

- `package.json` — Package manifest (`type: "module"`, `bin: { "ats": "./bin/ats.mjs", "apex-token-shield": "./install.mjs" }`, `engines: { "node": ">=18.0.0" }`).
- `.gitignore` & `LICENSE` — Clean git hygiene and MIT license.
- `src/tokens.mjs` — Script-aware token estimation (ASCII vs UTF-8 CJK/Arabic), byte formatting, and shared ignore patterns (`IGNORED_DIRS`, `LOCKFILES`).
- `src/ledger.mjs` — Empirical token savings telemetry (`~/.apex-token-shield/ledger.json`) and Overflow Vault (`~/.apex-token-shield/vault/`) read/write/query helpers.
- `src/code-intel.mjs` — `outlineFile`, `outlineTarget`, `sliceFile`, and `searchCode` across 12+ languages with brace/indent end-line balancing.
- `src/log-shield.mjs` — `runFiltered`, `queryVault`, and `compactGitDiff` (ANSI/spinner stripping, line deduplication, error frame extraction, lockfile diff suppression).
- `src/repo-map.mjs` — `generateRepoMap` (`<=60`-line zero-git-pollution architectural memory in `.git/info/apex-map.md` or `.agents/apex-map.md`).
- `src/auditor.mjs` — `auditEnvironment` (global/local rule & MCP config bloat scanner), `formatGainReport`, and `compressMarkdownRule` (lossless structural rule compressor with backup).
- `bin/ats.mjs` — Unified CLI router (`outline`, `slice`, `search`, `run`, `vault`, `diff`, `map`, `audit`, `gain`, `compress-rule`, `help`).
- `kernel/apex-kernel.md` — `<=140`-token Always-On Micro-Kernel template (`{{ATS_CMD}}` placeholder resolved at install).
- `skills/using-token-shield/SKILL.md` & `skills/using-token-shield/references/cli-playbook.md` — SDO-optimized progressive skill and deep CLI reference.
- `templates/` — `copilot-instructions.md`, `cursor-apex-shield.mdc`, `.windsurfrules`, `.clinerules`.
- `src/installer.mjs` & `install.mjs` & `install.ps1` & `install.sh` — Non-destructive 7-agent global + workspace installer with backups, shims, status, and clean uninstall.
- `tests/` — `tokens-ledger.test.mjs`, `code-intel.test.mjs`, `log-shield.test.mjs`, `repo-auditor.test.mjs`, `installer.test.mjs`, `skill-budget.test.mjs`.
- `README.md` & `README.ar.md` — Flagship bilingual open-source documentation with architecture diagrams, competitor matrix, empirical benchmark table, and 1-command install guides.

---

### Task 1: Project Scaffold, Token Estimator & Savings Ledger (`src/tokens.mjs`, `src/ledger.mjs`)
- [x] Create `package.json`, `.gitignore`, `LICENSE`.
- [x] Write failing tests in `tests/tokens-ledger.test.mjs` covering ASCII vs Arabic UTF-8 token estimation, ledger accumulation, and vault storage/grep/tail.
- [x] Implement `src/tokens.mjs` and `src/ledger.mjs` and pass tests.

### Task 2: Surgical Multi-Language Code Intelligence (`src/code-intel.mjs`)
- [x] Write failing tests in `tests/code-intel.test.mjs` covering TS/JS brace balancing (ignoring strings/comments), Python indent block bounds, `slice` by symbol name & line range, and `search` with enclosing symbol headers.
- [x] Implement `src/code-intel.mjs` and pass tests.

### Task 3: Terminal Proxy, Overflow Vault & Semantic Git Diff (`src/log-shield.mjs`)
- [x] Write failing tests in `tests/log-shield.test.mjs` covering ANSI/spinner stripping, passing-test collapse, error preservation + non-zero exit propagation, vault saving, and lockfile-filtered git diff.
- [x] Implement `src/log-shield.mjs` and pass tests.

### Task 4: Zero-Pollution Repo Map, Token Bloat Auditor & Rule Compressor (`src/repo-map.mjs`, `src/auditor.mjs`, `bin/ats.mjs`)
- [x] Write failing tests in `tests/repo-auditor.test.mjs` covering `<=60`-line repo map generation in `.git/info/apex-map.md`, rule & `@file` + MCP bloat auditing, lossless Markdown rule compression (preserving code blocks & Arabic RTL rules), and CLI end-to-end invocations via `bin/ats.mjs`.
- [x] Implement `src/repo-map.mjs`, `src/auditor.mjs`, and `bin/ats.mjs` and pass tests.

### Task 5: Micro-Kernel, SDO Progressive Skill & Workspace Templates (`kernel/`, `skills/`, `templates/`)
- [x] Write failing budget & SDO compliance tests in `tests/skill-budget.test.mjs` asserting `apex-kernel.md <= 140` tokens, `SKILL.md` YAML validity (`Use when...`, `<= 1024` frontmatter chars, `< 350` body words), and presence of all workspace templates.
- [x] Author `kernel/apex-kernel.md`, `skills/using-token-shield/SKILL.md`, `skills/using-token-shield/references/cli-playbook.md`, and `templates/*`, then pass tests.

### Task 6: Cross-Agent Non-Destructive Installer (`src/installer.mjs`, `install.mjs`, `install.ps1`, `install.sh`)
- [x] Write failing tests in `tests/installer.test.mjs` using isolated temp home directory simulating `.gemini`, `.agents`, `.codex`, `.claude` (with `@RTK.md`), and `.copilot`; test install, idempotency (3 runs), backup manifest creation, workspace install, and clean `--uninstall`.
- [x] Implement `src/installer.mjs`, `install.mjs`, `install.ps1`, `install.sh` and pass full test suite.

### Task 7: Live Subagent RED-vs-GREEN Pressure Benchmark & Local Machine Optimization
- [x] Run RED baseline subagent on a realistic multi-file bug-fix fixture without Apex Token Shield; measure exact bytes/tokens read, tool calls, and test outcome.
- [x] Run GREEN subagent on the exact same task WITH Apex Token Shield (`apex-kernel` + `SKILL.md` + `ats`); compare empirical savings and verify 100% test pass.
- [x] Back up and losslessly compress the user's existing global rules (`agentos-orchestrator.md`, `rtl-bidi-rules.md`) and deploy Apex Token Shield globally on the user's machine (`node install.mjs`).

### Task 8: Flagship Bilingual Docs, Pre-Push Line-by-Line Audit & GitHub Push
- [x] Write world-class `README.md` and `README.ar.md` with empirical benchmark numbers, competitor comparison table, architecture diagrams, and usage guides.
- [x] Execute `codebase-audit-pre-push` line-by-line across every file (zero dead code, zero secrets, zero hardcoded paths, 100% passing `node --test`).
- [x] Configure remote `https://github.com/Mahm0ud-Wageeh/apex-token-shield.git` and push `main`.
