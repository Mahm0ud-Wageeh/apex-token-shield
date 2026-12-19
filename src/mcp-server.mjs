import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { contextBundle, searchCode } from './code-intel.mjs';
import { contextPack } from './context-pack.mjs';
import { compactGitDiff, filterStream } from './log-shield.mjs';
import { generateRepoMap } from './repo-map.mjs';
import { generateHandoff } from './handoff.mjs';
import { queryVault } from './ledger.mjs';
import { estimateTokens, formatCompactNumber } from './tokens.mjs';
import { compareStrategies, breakEvenReadTokens, DEFAULT_SESSION } from './cost.mjs';

const PKG_VERSION = JSON.parse(
  fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')
).version;

export const MCP_SERVER_INFO = {
  name: 'apex-token-shield',
  version: PKG_VERSION,
};

export const MCP_TOOLS = [
  {
    name: 'ats_ctx',
    description: 'One-call surgical read: returns exact symbol(s)/line-range(s) (comma-separated) + rest-of-file index, or a structural digest of a file/dir. Supports code, JSON, YAML, SQL, CSS, HTML/Vue/Svelte.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File or directory path' },
        names: { type: 'boolean', description: 'Only detected symbol names, no target' },
        target: { type: 'string', description: 'Optional symbol(s) or range(s), comma-separated (e.g. "fnA,fnB" or "10:40")' },
        pad: { type: 'number', description: 'Optional context lines around target (default 2)' },
      },
      required: ['path'],
    },
  },
  {
    name: 'ats_pack',
    description: 'Read prioritized file#symbol, file#/json/pointer (scalar), file#start:end or file#~literal (unique matching line ±2) across files under one estimated token budget. Numbered omissions refer to input order.',
    inputSchema: {
      type: 'object',
      properties: {
        compact: { type: 'boolean', description: 'Keep range headers, omit per-line prefixes' },
        refs: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 12 },
        budget: { type: 'integer', minimum: 128, maximum: 32000, default: 1200 },
      },
      required: ['refs'],
    },
  },
  {
    name: 'ats_search',
    description: 'Symbol-annotated code search that skips build directories and lockfiles.',
    inputSchema: {
      type: 'object',
      properties: {
        locations: { type: 'boolean', description: 'Only path and line per match' },
        pattern: { type: 'string', description: 'Search string or regex pattern' },
        dir: { type: 'string', description: 'Root directory (default ".")' },
        max: { type: 'integer', minimum: 1, description: 'Max matches (default 40)' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'ats_diff',
    description: 'Compact git diff with lockfile and generated hunks suppressed.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Repository directory (default cwd)' },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional extra git diff args (e.g. ["--staged"])',
        },
      },
    },
  },
  {
    name: 'ats_map',
    description: 'Generate a compact <=60-line repository architecture map.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Repository directory (default ".")' },
        write: { type: 'boolean', description: 'Save to .git/info/apex-map.md (default false)' },
      },
    },
  },
  {
    name: 'ats_filter',
    description: 'Summarize one local log path or inline text. Only inline text may be vaulted on truncation.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Local UTF-8 log under server cwd (5 MiB maximum). Private by default. Supply path OR text.' },
        text: { type: 'string', description: 'Raw command or log output to compress' },
        maxLines: { type: 'number', description: 'Max summary lines before vault notice (default 45, cap 500)' },
        budget: { type: 'integer', minimum: 128, maximum: 32000, default: 1600 },
        signals: { type: 'boolean', description: 'Focus on recognized diagnostics, omitting unrelated output' },
        private: { type: 'boolean', description: 'Skip vault and ledger writes for this log' },
      },
    },
  },
  {
    name: 'ats_vault',
    description: 'Query the full raw log saved by ats_filter or ats run without re-running (info, grep, tail, head).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['info', 'grep', 'tail', 'head'], description: 'Vault query action (default "info")' },
        pattern: { type: 'string', description: 'Search regex/text when action="grep"' },
        count: { type: 'number', description: 'Max lines to return (default 30)' },
      },
    },
  },
  {
    name: 'ats_handoff',
    description: 'Generate an ultra-compact (~200-token) session handoff brief from git state and last vault trace to start a fresh chat cleanly.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Repository directory (default cwd)' },
        note: { type: 'string', description: 'Optional current goal or next step' },
        write: { type: 'boolean', description: 'Save to .git/info/apex-handoff.md (default false)' },
      },
    },
  },
  {
    name: 'ats_cost',
    description: 'Model uncached multi-turn input tokens for full read vs one-call ats_ctx.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path to measure' },
        symbol: { type: 'string', description: 'Optional target symbol' },
        contextTokens: { type: 'number', description: 'Existing context size in tokens' },
        turnsRemaining: { type: 'number', description: 'Turns remaining in session' },
      },
      required: ['path'],
    },
  },
];

function computeCostText({ filePath, symbol, contextTokens, turnsRemaining }) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`File not found: ${filePath}`);
  const content = fs.readFileSync(resolved, 'utf8');
  const fullTokens = estimateTokens(content);
  const digestTokens = estimateTokens(contextBundle(resolved, null, { recordTelemetry: false }));
  const blockTokens = estimateTokens(contextBundle(resolved, symbol || undefined, { recordTelemetry: false }));

  const ctxTok = Number.isFinite(contextTokens) ? contextTokens : DEFAULT_SESSION.contextTokens;
  const turns = Number.isFinite(turnsRemaining) ? turnsRemaining : DEFAULT_SESSION.turnsRemaining;

  const oneCall = compareStrategies({
    baseline: [fullTokens],
    shielded: [blockTokens],
    contextTokens: ctxTok,
    turnsRemaining: turns,
  });
  const twoCall = compareStrategies({
    baseline: [fullTokens],
    shielded: [digestTokens, blockTokens],
    contextTokens: ctxTok,
    turnsRemaining: turns,
  });
  const breakEven = breakEvenReadTokens({
    contextTokens: ctxTok,
    turnsRemaining: turns,
    outlineTokens: digestTokens,
    sliceTokens: blockTokens,
  });

  return [
    `=== ats_cost :: ${path.basename(resolved)}${symbol ? ` :: ${symbol}` : ''} ===`,
    `Full read (1 call): ${fullTokens} tok | ats_ctx (1 call): ${blockTokens} tok`,
    `Billed (ctx ${ctxTok} tok, ${turns} turns): ${oneCall.shieldedBilled} vs ${oneCall.baselineBilled} -> ${oneCall.saved >= 0 ? 'saves' : 'costs'} ${formatCompactNumber(Math.abs(oneCall.saved))} tok (${oneCall.savedPct}%)`,
    `Two-call (outline+slice): ${twoCall.shieldedBilled} vs ${twoCall.baselineBilled} -> ${twoCall.saved >= 0 ? 'saves' : 'costs'} ${formatCompactNumber(Math.abs(twoCall.saved))} tok (${twoCall.savedPct}%)`,
    Number.isFinite(breakEven)
      ? `Two-call break-even: >~${Math.round(breakEven)} tok full read.`
      : 'Two-call break-even: cannot win at this turn horizon.',
  ].join('\n');
}

function localLog(file) {
  if (typeof file !== 'string' || !file.trim()) throw new Error('Expected a local log path');
  if (/^(?:\\\\|\/\/)/.test(file)) throw new Error('Network log paths are unsupported');
  const root = fs.realpathSync(process.cwd());
  const inside = candidate => {
    const rel = path.relative(root, candidate);
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
      throw new Error('Log path must stay under the server working directory');
    }
    return candidate;
  };
  const resolved = inside(fs.realpathSync(inside(path.resolve(root, file))));
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || stat.size > 5 * 1024 * 1024) throw new Error('Expected a regular log up to 5 MiB');
  const data = fs.readFileSync(resolved);
  if (data.includes(0)) throw new Error('Binary logs are unsupported');
  return new TextDecoder('utf-8', { fatal: true }).decode(data);
}

export function executeMcpTool(name, args = {}) {
  switch (name) {
    case 'ats_ctx': {
      if (!args.path) throw new Error('ats_ctx requires "path"');
      const pad = typeof args.pad === 'number' ? args.pad : 2;
      return contextBundle(args.path, args.target || undefined, { pad, names: args.names === true });
    }
    case 'ats_pack':
      return contextPack(args.refs, { budget: args.budget, compact: args.compact === true });
    case 'ats_search': {
      if (!args.pattern) throw new Error('ats_search requires "pattern"');
      const maxMatches = typeof args.max === 'number' ? args.max : 40;
      return searchCode(args.pattern, args.dir || '.', { maxMatches, locations: args.locations === true });
    }
    case 'ats_diff': {
      const gitArgs = Array.isArray(args.args) ? args.args.map(String) : [];
      const cwd = args.dir ? path.resolve(args.dir) : process.cwd();
      return compactGitDiff(gitArgs, { cwd });
    }
    case 'ats_map': {
      const res = generateRepoMap(args.dir || '.', { writeToFile: Boolean(args.write) });
      return res.content;
    }
    case 'ats_filter': {
      const fromFile = args.path !== undefined;
      if (fromFile === (args.text !== undefined) || (!fromFile && typeof args.text !== 'string')) {
        throw new Error('ats_filter requires exactly one of text or path');
      }
      const maxLines = typeof args.maxLines === 'number' ? args.maxLines : 45;
      if (args.private !== undefined && typeof args.private !== 'boolean') throw new Error('private must be boolean');
      const input = fromFile ? localLog(args.path) : args.text;
      return filterStream(input, { maxLines, budget: args.budget, privateMode: args.private ?? fromFile, signals: args.signals === true,
        vaultOnTruncate: !fromFile, command: 'mcp:ats_filter' }).text;
    }
    case 'ats_vault': {
      const action = args.action || 'info';
      return queryVault({
        action,
        pattern: args.pattern || '',
        count: typeof args.count === 'number' ? args.count : 30,
      });
    }
    case 'ats_handoff': {
      const res = generateHandoff({
        cwd: args.dir || process.cwd(),
        note: args.note || '',
        writeToFile: Boolean(args.write),
      });
      return res.content;
    }
    case 'ats_cost': {
      if (!args.path) throw new Error('ats_cost requires "path"');
      return computeCostText({
        filePath: args.path,
        symbol: args.symbol,
        contextTokens: args.contextTokens,
        turnsRemaining: args.turnsRemaining,
      });
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function handleMcpMessage(msg) {
  if (!msg || typeof msg !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }

  const { id, method, params = {} } = msg;
  const isNotification = id === undefined || id === null;

  if (isNotification || method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null;
  }

  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params' } };
  }

  if (method === 'initialize') {
    const protocolVersion = typeof params.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05';
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: MCP_SERVER_INFO,
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
  }

  if (method === 'tools/call') {
    try {
      const text = executeMcpTool(params.name, params.arguments || {});
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: String(text) }],
        },
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: `Error: ${err.message}` }],
          isError: true,
        },
      };
    }
  }



  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

export function startMcpServer({ input = process.stdin, output = process.stdout } = {}) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const errResp = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } };
      output.write(JSON.stringify(errResp) + '\n');
      return;
    }
    const resp = handleMcpMessage(parsed);
    if (resp) {
      output.write(JSON.stringify(resp) + '\n');
    }
  });
}
