# Competitive evaluation

This is a reproducible offline comparison on the same Windows fixture. It measures exact evidence retention, UTF-8 `o200k_base` output tokens, and median wall time across five measured rounds after one warm-up. The fixture contains JavaScript bodies and exports, JSON engine values, a 260-line timestamped log, TAP and pytest failures, a TypeScript diagnostic flood, a small diff, and a 120-line policy diff.

Run it from the repository with Node 24 or newer and an external dependency directory. The benchmark never contacts a provider and does not represent provider billing.

```powershell
$w = Join-Path $env:TEMP 'ats-duel'
New-Item -ItemType Directory $w -Force | Out-Null
npm install --prefix $w --no-fund --no-audit --ignore-scripts repomix@1.19.0 context-mode@2.2.22 apex-token-shield@1.1.0 js-tiktoken@1.0.21
node evaluation/compare.mjs $w 5
```

RTK is the official `rtk-ai/rtk` v1.4.0 Windows binary. Put it at `$w\rtk\rtk.exe`, or set `RTK_EXE`. The benchmark also uses the Windows `rg` shipped with the environment for the tuned RTK+rg lane. The checked-in `results.json` records the exact Node, platform, rounds, token counts, pass checks, and timings from the last run.

## Interpretation

Apex's strongest gains are targeted reads, location-only search, diagnostic filtering, JSON scalar selection, and balanced large-diff sampling. RTK is faster for several shell-native operations and can be smaller when paired with a carefully written `rg` expression. Repomix is useful for broad repository packaging, while Context Mode is a flexible execution layer. Those tools have different scopes, so this fixture is evidence for these tasks only, not a universal ranking.
