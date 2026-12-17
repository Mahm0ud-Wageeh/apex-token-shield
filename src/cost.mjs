/**
 * Session cost model.
 *
 * Why this file exists: a chat-completion agent re-sends its whole context on
 * every turn. So a token appended to history is billed once per remaining turn,
 * and every extra tool call re-bills the entire context. A tool that shrinks a
 * single tool result but adds a round trip can therefore cost MORE than the
 * plain read it replaced. `ats` used to optimise only the size of the tool
 * output, which is exactly the metric the agent does not pay for.
 *
 * Everything here is a model, not a measurement. `ats bench` prints the model
 * parameters next to every number it produces.
 */

import { estimateTokens } from './tokens.mjs';

export const COST_MODEL_VERSION = 2;

/**
 * Defaults describe an ordinary coding session in a mid-size repository:
 * a system prompt plus instructions, the task, and a few turns of history
 * before the agent goes looking for code.
 */
export const DEFAULT_SESSION = {
  contextTokens: 14000,
  turnsRemaining: 6,
};

/**
 * Tokens billed for one information-gathering step.
 *
 * @param {object} opts
 * @param {number} opts.contextTokens  context size before the first call
 * @param {number[]} opts.payloads     tokens each call appends to history, in order
 * @param {number} [opts.tailTurns]    further turns billed at the final context size
 * @returns {number} total tokens billed
 */
export function billedTokens({ contextTokens, payloads, tailTurns = 1 }) {
  let ctx = Math.max(0, Number(contextTokens) || 0);
  let total = ctx; // the turn that issues the first call
  for (const payload of payloads) {
    ctx += Math.max(0, Number(payload) || 0);
    total += ctx; // the next turn re-bills the grown context
  }
  total += Math.max(0, Number(tailTurns) || 0) * ctx;
  return total;
}

/**
 * Compare two strategies for the same information-gathering step.
 * `calls` is the number of round trips each strategy needs.
 */
export function compareStrategies({ baseline, shielded, contextTokens, turnsRemaining }) {
  // Both strategies are billed for the same number of turns after the
  // information is in hand. An extra call is charged for the context it
  // re-bills, never excused by shortening the tail.
  const base = billedTokens({ contextTokens, payloads: baseline, tailTurns: turnsRemaining });
  const shield = billedTokens({ contextTokens, payloads: shielded, tailTurns: turnsRemaining });
  return {
    baselineBilled: base,
    shieldedBilled: shield,
    saved: base - shield,
    savedPct: base > 0 ? Number((((base - shield) / base) * 100).toFixed(2)) : 0,
    extraCalls: shielded.length - baseline.length,
  };
}

/**
 * The size a full read must exceed before a two-call outline+slice strategy
 * beats a single read, for a given context size and turn horizon.
 * Returns Infinity when the two-call strategy can never win.
 */
export function breakEvenReadTokens({ contextTokens, turnsRemaining, outlineTokens, sliceTokens }) {
  const turns = Math.max(0, turnsRemaining);
  if (turns < 1) return Infinity;
  // (turns+1)*(F - O - S) > context + O
  return outlineTokens + sliceTokens + (contextTokens + outlineTokens) / (turns + 1);
}

/**
 * The always-on instruction block is billed on every turn of every session,
 * whether or not the session ever needed it.
 */
export function kernelTax({ kernelTokens, sessionTurns }) {
  return Math.max(0, Number(kernelTokens) || 0) * Math.max(0, Number(sessionTurns) || 0);
}

/** Convenience: token count of a rendered instruction file. */
export function tokensOf(text) {
  return estimateTokens(text);
}
