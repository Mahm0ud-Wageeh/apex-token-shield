import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { outlineTarget, sliceFile, searchCode } from '../src/code-intel.mjs';

const TS_FIXTURE = `import { createHmac } from 'node:crypto';

export interface PaymentPayload {
  userId: string;
  cents: number;
}

export class BillingEngine {
  private secret: string;

  constructor(secret: string) {
    this.secret = secret;
  }

  // Note: closing brace in comment } should never break parser
  async processPayment(payload: PaymentPayload): Promise<string> {
    const literalWithBraces = "tricky } brace { inside string";
    if (payload.cents <= 0) {
      throw new Error(\`Invalid amount: \${payload.cents}\`);
    }
    const sig = createHmac('sha256', this.secret).update(literalWithBraces).digest('hex');
    return sig;
  }
}

export function helperHealthCheck(): boolean {
  return true;
}
`;

const PY_FIXTURE = `import os

class TokenGuard:
    """
    Multi-line docstring with tricky def fake(): inside
    """
    def __init__(self, limit: int):
        self.limit = limit

    async def enforce_budget(self, used: int) -> bool:
        # blank line inside python method follows

        if used > self.limit:
            return False
        return True

def standalone_util(name: str) -> str:
    return name.strip()
`;

test('outlineTarget extracts start and end lines accurately across TS (ignoring braces in strings/comments) and Python (indent blocks)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-intel-'));
  try {
    const tsFile = path.join(tmpDir, 'billing.ts');
    const pyFile = path.join(tmpDir, 'guard.py');
    fs.writeFileSync(tsFile, TS_FIXTURE, 'utf8');
    fs.writeFileSync(pyFile, PY_FIXTURE, 'utf8');

    const tsOutline = outlineTarget(tsFile, { recordTelemetry: false });
    assert.match(tsOutline, /L3-L6:\s+interface PaymentPayload/);
    assert.match(tsOutline, /L8-L24:\s+class BillingEngine/);
    assert.match(tsOutline, /L16-L23:\s+.*processPayment/);
    assert.match(tsOutline, /L26-L28:\s+function helperHealthCheck/);

    const pyOutline = outlineTarget(pyFile, { recordTelemetry: false });
    assert.match(pyOutline, /L3-L15:\s+class TokenGuard/);
    assert.match(pyOutline, /L10-L15:\s+async fn enforce_budget/);
    assert.match(pyOutline, /L17-L18:\s+fn standalone_util/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('sliceFile extracts exact symbol body by name and exact window by start:end range', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-slice-'));
  try {
    const tsFile = path.join(tmpDir, 'billing.ts');
    fs.writeFileSync(tsFile, TS_FIXTURE, 'utf8');

    const symbolSlice = sliceFile(tsFile, 'processPayment', { pad: 0, recordTelemetry: false });
    assert.match(symbolSlice, /L16:.*async processPayment/);
    assert.match(symbolSlice, /L22:.*return sig;/);
    assert.doesNotMatch(symbolSlice, /helperHealthCheck/);

    const rangeSlice = sliceFile(tsFile, '26:28', { pad: 0, recordTelemetry: false });
    assert.match(rangeSlice, /L26: export function helperHealthCheck/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('searchCode groups matches with enclosing symbol context and skips node_modules and lockfiles', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-search-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'src', 'billing.ts'), TS_FIXTURE, 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'node_modules', 'pkg', 'index.js'), 'createHmac("sha256")', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'package-lock.json'), '{"createHmac": true}', 'utf8');

    const res = searchCode('createHmac', tmpDir, { recordTelemetry: false });
    assert.match(res, /billing\.ts/);
    assert.match(res, /processPayment/);
    assert.doesNotMatch(res, /node_modules/);
    assert.doesNotMatch(res, /package-lock\.json/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('outlineTarget handles regex literals containing braces and quotes without skewing function end lines', () => {
  const out = outlineTarget(path.resolve('src/code-intel.mjs'), { recordTelemetry: false });
  const m = out.match(/L(\d+)-L(\d+): function parseJsonSymbols/);
  assert.ok(m, 'parseJsonSymbols should appear in outline');
  assert.ok(Number(m[2]) - Number(m[1]) < 90, `parseJsonSymbols span too large: L${m[1]}-L${m[2]}`);
});

test('search discloses partial coverage instead of claiming it scanned the whole directory', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ats-scope-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of ['a.js', 'b.js', 'c.js']) fs.writeFileSync(path.join(dir, f), 'example');
  const out = searchCode('example', dir, { maxMatches: 1, recordTelemetry: false });
  assert.match(out, /across 1 files? \(match limit reached\)/);
  assert.throws(() => searchCode('example', dir, { maxMatches: 0 }), /positive integer/);
});
