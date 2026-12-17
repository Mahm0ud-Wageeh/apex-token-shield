#!/usr/bin/env python3
"""Calibrate src/tokens.mjs's estimator against a real BPE tokenizer.

Dev-only: the runtime stays zero-dependency. Writes
benchmarks/tokenizer-calibration.json.

    pip install tiktoken
    python3 benchmarks/calibrate.py
"""
import json
import os
import re
import subprocess
import sys

try:
    import tiktoken
except ImportError:
    sys.exit("pip install tiktoken first")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
enc = tiktoken.get_encoding("o200k_base")

files = []
for root, dirs, names in os.walk(ROOT):
    if ".git" in root:
        continue
    for name in names:
        path = os.path.join(root, name)
        if os.path.getsize(path) < 200_000 and re.search(r"\.(mjs|js|json|md|yml)$", name):
            files.append(path)

samples = []
for path in files:
    text = open(path, encoding="utf8").read()
    if text.strip():
        samples.append((path, len(enc.encode(text))))

js = (
    "import('./src/tokens.mjs').then(m=>{const fs=require('fs');"
    "const paths=%s;console.log(JSON.stringify(paths.map(p=>m.estimateTokens(fs.readFileSync(p,'utf8')))))})"
    % json.dumps([p for p, _ in samples])
)
out = subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True)
estimates = json.loads(out.stdout.strip().split("\n")[-1])

rows, errors = [], []
for (path, exact), estimate in zip(samples, estimates):
    error = (estimate - exact) / exact * 100
    errors.append(error)
    rows.append(
        {
            "file": os.path.relpath(path, ROOT),
            "exact_o200k": exact,
            "estimate": estimate,
            "error_pct": round(error, 2),
        }
    )

result = {
    "tokenizer": "o200k_base",
    "encoder": "tiktoken",
    "corpus": "this repository (source, docs, config)",
    "files": len(samples),
    "total_exact_tokens": sum(x for _, x in samples),
    "total_estimate": sum(estimates),
    "mean_error_pct": round(sum(errors) / len(errors), 2),
    "mean_abs_error_pct": round(sum(abs(x) for x in errors) / len(errors), 2),
    "max_abs_error_pct": round(max(abs(x) for x in errors), 2),
    "note": "estimateTokens() in src/tokens.mjs is a zero-dependency heuristic; this file records how close it is to a real BPE tokenizer.",
    "rows": rows[:60],
}
with open(os.path.join(ROOT, "benchmarks", "tokenizer-calibration.json"), "w", encoding="utf8") as handle:
    handle.write(json.dumps(result, indent=2) + "\n")
print(json.dumps({k: v for k, v in result.items() if k != "rows"}, indent=1))
