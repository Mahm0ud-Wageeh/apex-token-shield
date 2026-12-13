# Apex Token Shield (`ats`) — Deep CLI & Multi-Agent Playbook

## 1. Resolving the `ats` Binary Across Environments

When installed globally via `install.mjs`, `ats` is available at:
- **PATH Shim:** `ats` (via `~/.apex-token-shield/bin`)
- **Direct Node Fallback (works even without PATH reload):**
  - POSIX: `node "$HOME/.apex-token-shield/bin/ats.mjs"`
  - Windows PowerShell: `node "$HOME/.apex-token-shield/bin/ats.mjs"`

---

## 2. Subcommand Playbook

### `ats outline <file|dir> [--max-files 60]`
Computes start and end line numbers (`L<start>-L<end>`) across TypeScript, JavaScript, JSX/TSX, Python, Go, Rust, Java, C#, C/C++, PHP, and Markdown while ignoring braces inside strings/comments and Python docstrings.

```bash
ats outline src/
ats outline src/payments/stripe.ts
```

### `ats slice <file> <symbol|start:end> [--pad 2]`
Extracts the exact body of a named function, method, class, interface, or explicit line window (`40:85`).

```bash
ats slice src/payments/stripe.ts handleWebhook
ats slice src/payments/stripe.ts 120:155 --pad 0
```

### `ats search <pattern> [dir] [--max 40]`
Regex or literal search that automatically skips `node_modules`, `.git`, `dist`, `build`, `.next`, `vendor`, `coverage`, minified bundles, and lockfiles, annotating every hit with its enclosing function/class and line bounds.

```bash
ats search "createHmac" src/
```

### `ats run <command...> [--max-lines 55]` & `ats vault`
Runs noisy commands with `NO_COLOR=1`, strips ANSI/spinners, collapses passing test lines, deduplicates warnings (`[x30]`), preserves all failure frames, and stores the full unfiltered output in `~/.apex-token-shield/vault/latest.log`.

```bash
ats run "npm test"
ats vault info
ats vault grep "AssertionError"
ats vault tail 50
```

### `ats diff [git-diff-args...]`
Produces a file-level `+added/-removed` summary and automatically suppresses massive lockfile/bundle hunks (`package-lock.json`, `pnpm-lock.yaml`, `Cargo.lock`, `*.min.js`) while showing real source hunks.

```bash
ats diff
ats diff --staged
ats diff HEAD~1
```

### `ats map [dir] [--stdout]`
Generates a `<=60`-line architectural memory file at `.git/info/apex-map.md` (zero `git status` noise!) or `.agents/apex-map.md`.

### `ats audit [dir] [--json]`, `ats gain [--reset]`, `ats compress-rule <file> [--write]`
- `ats audit`: Measures always-on per-turn token overhead across `~/.gemini`, `~/.claude`, `~/.codex`, `~/.copilot`, workspace rules, `@file` force-loads, and configured MCP server count.
- `ats gain`: Shows empirical token savings accumulated across `outline`, `slice`, `search`, `run`, `diff`, and `map`.
- `ats compress-rule <file> --write`: Creates a timestamped backup and losslessly removes decorative dividers, redundant blank lines, and verbose prose filler while keeping fenced code blocks and Arabic/RTL markers byte-for-byte intact.

---

## 3. Inline Bracket Mode Switches

Users can include any tag anywhere in a prompt:
- `[eco]` — Maximum economy: `<=4`-line direct response, zero commentary, minimal surgical tool calls.
- `[max]` — Maximum depth: Exhaustive invariant, security, concurrency, and edge-case verification while keeping file reads and logs 100% surgical.
- `[map]` — Run `ats map` immediately to build/refresh repository memory.
- `[audit]` — Run `ats audit` and `ats gain` and present the token efficiency summary.
