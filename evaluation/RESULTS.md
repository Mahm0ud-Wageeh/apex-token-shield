# Apex Token Shield 1.2.0 evaluation

Measured on Windows x64, Node v24.22.3, five rounds after one warm-up. Token counts use `js-tiktoken` `o200k_base`. Every lane saw the same fixture and correctness checks. Lower output tokens are better after all checks pass.

| Task | Apex 1.2.0 | Apex 1.1.0 | RTK / tuned lane | Repomix or Context Mode | Result |
|---|---:|---:|---:|---:|---|
| Two function bodies | 419 | 554 | 395 (RTK+rg) | 1,756 / 395 | Apex preserves both with 24% less than 1.1.0 |
| JSON engine values | 20 | 95 | 33 | 1,974 / 21 | JSON Pointer removes surrounding config |
| Export names | 21 | 78 | 21 | 200 / 21 | Tie with targeted competitors |
| Search locations | 128 | 514 | 144 | — | Apex uses a path:line result |
| TAP failure evidence | 59 | 100 | 44 (RTK+rg) | — / 44 | Apex keeps all six required signals |
| TypeScript diagnostics | 62 | 678 | 535 | — / 652 | Consecutive same diagnostics become ranges |
| Small diff | 84 | 84 | 891 | — | Apex suppresses lockfile noise |
| Large diff preview | 596 | 527 | 876 | — | Apex keeps first, middle, and last additions and deletions |

The direct Apex lane passed every task check in this fixture. RTK's native TAP lane passed 1/6 checks because its generic formatter omitted required failure fields. The tuned RTK+rg lane passed the checks, which is a fairer comparison for an expert operator but requires task-specific expressions. Apex is slower than some native shell lanes in wall time, and its output is intentionally shaped for agent evidence rather than generic terminal display.

This report is bounded evidence. It does not claim universal superiority, provider cost savings, or coverage of every repository, language, shell, or UI agent.
