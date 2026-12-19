import fs from 'node:fs';
import path from 'node:path';
import { isIgnoredPath, isLockOrGeneratedFile } from './tokens.mjs';
import { parseFileSymbols } from './code-intel.mjs';
import { recordSavings } from './ledger.mjs';

const ENTRY_CANDIDATES = [
  'src/index.ts', 'src/index.js', 'src/main.ts', 'src/server.ts', 'src/app.ts',
  'app/page.tsx', 'app/layout.tsx', 'index.ts', 'index.js', 'index.mjs',
  'bin/ats.mjs', 'main.py', 'app.py', 'main.go', 'src/main.rs', 'src/lib.rs',
];

function detectManifestSummary(rootDir) {
  const summary = {
    name: path.basename(rootDir),
    stack: [],
    scripts: [],
  };

  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.name) summary.name = pkg.name;
      summary.stack.push('Node.js');
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      for (const fw of ['next', 'react', 'vue', 'svelte', 'fastify', 'express', 'nestjs', 'prisma', 'typescript', 'tailwindcss', 'vite']) {
        if (deps[fw]) summary.stack.push(fw);
      }
      if (pkg.scripts) {
        summary.scripts = Object.entries(pkg.scripts)
          .slice(0, 6)
          .map(([k, v]) => `${k}="${String(v).slice(0, 40)}"`);
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  if (fs.existsSync(path.join(rootDir, 'pyproject.toml')) || fs.existsSync(path.join(rootDir, 'requirements.txt'))) {
    summary.stack.push('Python');
  }
  if (fs.existsSync(path.join(rootDir, 'Cargo.toml'))) summary.stack.push('Rust');
  if (fs.existsSync(path.join(rootDir, 'go.mod'))) summary.stack.push('Go');

  return summary;
}

export function generateRepoMap(targetDir = '.', { maxLines = 58, writeToFile = true, recordTelemetry = true, stateDir } = {}) {
  const rootDir = path.resolve(targetDir);
  const manifest = detectManifestSummary(rootDir);

  const topDirs = [];
  const codeFiles = [];
  let totalRawBytes = 0;

  function scan(dir, depth = 0) {
    if (codeFiles.length >= 120) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (isIgnoredPath(entry.name)) continue;
        if (depth === 0) topDirs.push(`${entry.name}/`);
        if (depth < 3) scan(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        if (isLockOrGeneratedFile(entry.name)) continue;
        const full = path.join(dir, entry.name);
        try {
          totalRawBytes += fs.statSync(full).size;
        } catch {
          // ignore
        }
        if (/\.(ts|tsx|js|jsx|mjs|py|go|rs|java|cs|php)$/i.test(entry.name)) {
          codeFiles.push(full);
        }
      }
    }
  }
  scan(rootDir, 0);

  const entryPoints = ENTRY_CANDIDATES.filter((rel) => fs.existsSync(path.join(rootDir, rel)));

  const lines = [
    `# Apex Repo Map: ${manifest.name}`,
    `Updated: ${new Date().toISOString().slice(0, 19)}Z | Files: ${codeFiles.length} | Stack: ${manifest.stack.join(', ') || 'Generic'}`,
  ];

  if (manifest.scripts.length > 0) {
    lines.push(`Scripts: ${manifest.scripts.join(' | ')}`);
  }
  if (topDirs.length > 0) {
    lines.push(`Dirs: ${topDirs.slice(0, 14).join(', ')}`);
  }
  if (entryPoints.length > 0) {
    lines.push(`Entries: ${entryPoints.slice(0, 8).join(', ')}`);
  }

  lines.push('## Key Modules & Symbols');
  for (const file of codeFiles.slice(0, 35)) {
    if (lines.length >= maxLines) break;
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    let content = '';
    try {
      content = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const { lines: fileLines, symbols } = parseFileSymbols(content, file);
    const topSyms = symbols
      .slice(0, 5)
      .map((s) => `${s.name}[L${s.startLine}-${s.endLine}]`)
      .join(', ');
    lines.push(`- ${rel} (${fileLines.length}L)${topSyms ? `: ${topSyms}` : ''}`);
  }

  const content = lines.slice(0, maxLines).join('\n') + '\n';

  let mapPath = path.join(rootDir, '.agents', 'apex-map.md');
  const gitInfoDir = path.join(rootDir, '.git', 'info');
  if (fs.statSync(path.join(rootDir, '.git'), { throwIfNoEntry: false })?.isDirectory()) {
    if (writeToFile) fs.mkdirSync(gitInfoDir, { recursive: true });
    mapPath = path.join(gitInfoDir, 'apex-map.md');
  } else if (writeToFile) {
    fs.mkdirSync(path.dirname(mapPath), { recursive: true });
  }

  if (writeToFile) {
    if (fs.lstatSync(mapPath, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Refusing to overwrite a linked repository map');
    fs.writeFileSync(mapPath, content, 'utf8');
  }

  if (recordTelemetry && totalRawBytes > 0) {
    recordSavings({
      cmd: 'map',
      rawText: 'x'.repeat(Math.min(totalRawBytes, 250_000)),
      outText: content,
      stateDir,
    });
  }

  return { mapPath, content };
}
