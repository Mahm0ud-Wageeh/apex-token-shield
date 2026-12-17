# ats CLI playbook

Recipes for the cases the kernel cannot cover in 54 tokens. Every number here comes from `npm run benchmark`; run it yourself before quoting it.

## Why one call beats two

An agent re-sends its whole context every turn. If the context is 14k tokens and six turns remain, a call that appends `F` tokens costs about `7 x F` billed tokens. A second round trip re-bills the whole 14k context on top of whatever the first call returned.

So `ats ctx` exists: one call that returns the exact block plus a compact index of the rest of the file. `outline` followed by `slice` is the same information at roughly one extra context re-bill. On a 375-line file that is a few thousand tokens; on a 100-line file it is a net loss.

Rule of thumb from `ats cost`: the two-call pattern only pays once a full read exceeds about 2,500 tokens (roughly 700-900 lines of code) with six turns left.

## Reading

```bash
ats ctx src/billing.ts                    # symbol map: names, line ranges
ats ctx src/billing.ts settleInvoice      # exact block + index of the rest
ats ctx src/billing.ts 140:185            # exact window
ats ctx src/billing.ts settleInvoice --pad 0
```

`ctx` never prints a file you did not ask for. If a symbol is missing it lists what is available instead of dumping the file.

## Running and diffing

```bash
ats run "npm test"                 # collapsed output, raw log in the vault
ats run "pytest -q"
npm test 2>&1 | ats filter         # hook-free: any command, any agent
ats diff                           # lockfile and generated hunks suppressed
ats diff --staged
ats vault info                     # what the last run stored
ats vault grep "AssertionError"    # the raw line, no re-run
ats vault tail 40
```

`ats run` keeps every failure, warning and summary line, collapses passes and duplicate noise, and writes the full log to `~/.apex-token-shield/vault/latest.log`. The vault is the reason a filtered run is safe: nothing is lost, it is just not billed every turn.

## Diagnosing "I see no savings"

```bash
ats doctor     # is ats on PATH, is the block installed, has the CLI ever run
ats gain       # measured CLI savings, then modelled session savings
ats cost src/big-file.ts someFunction   # this file, with and without the shield
```

`ats doctor` separates the three causes that look identical from the outside: the CLI never ran, the CLI ran but the block is not installed, or the block is installed but `ats` does not resolve on PATH.

## Auditing what you already pay

```bash
ats audit                    # per-turn rule tax, @file force-loads, MCP server count
ats audit --json
ats compress-rule ~/.codex/AGENTS.md            # dry run
ats compress-rule ~/.codex/AGENTS.md --write    # timestamped backup first
ats map                      # .git/info/apex-map.md, 60 lines, no git status noise
```

`ats audit` reports the shield's own block alongside everything else. If the block costs more per turn than the reads it prevents, it is a net loss and should be trimmed.

## Modes

`[eco]` caps output at four lines. `[max]` asks for exhaustive edge-case verification while keeping reads surgical. Neither changes the I/O rules above.
