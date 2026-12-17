# Decision: measure billed context, not tool output

Date: 2026-12-17
Supersedes the measurement approach in `2026-12-13-apex-token-shield-design.md`.

## Problem

Users installed the shield and saw no change in how fast their limit drained. The
v1 material explained this as "the savings are there, you are not looking", which
is not an explanation.

## What the code showed

1. `recordSavings` compares the CLI's raw input to its own output. It is a measure
   of the filter, not of the session, and it reads zero when the CLI is not called.
2. `benchmarks/run-benchmark.mjs` builds a baseline of whole-file reads and a
   13-file cold start, then compares against filtered output. The arithmetic is
   correct; the baseline is not what a real agent does.
3. The kernel instructed `outline` then `slice`. Two round trips in a loop that
   re-bills the entire context per turn.
4. `tryInstallInstantPathShim` returned an empty list without a word when no
   candidate directory was on PATH, so the block could reference a command that
   did not resolve.
5. `PASS_LINE_REGEX` anchored `\b` after `✔`, which is a non-word character, so
   `✔ test name` never matched and never collapsed.
6. `ASCII_CHARS_PER_TOKEN = 3.85` overestimates real BPE counts by ~8%.

## Decision

- Add `src/cost.mjs`: a documented turn-billing model. Every number that depends
  on it is printed with its parameters and labelled as modelled.
- Add `ats ctx`: one call returns the block plus an index. `outline`+`slice` is
  never recommended again; a test asserts the kernel does not mention it.
- Cut the always-on block from 132 to 58 tokens. Add a test at a 70-token ceiling.
- Add `ats doctor` and `ats cost` so "no savings" has a diagnosable cause.
- Add `| ats filter` so the filter works without any hook integration.
- Calibrate the estimator against `o200k_base` and publish the residual error.
- Report tool output and billed session separately in the README. Never blend them.

## Consequence to state plainly

The honest billed saving on a targeted edit is around 20%, not 95%. The large
numbers apply to lockfile diffs and cold starts. Anyone quoting the old 98.8% as a
session saving is quoting a straw man.
