import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LOG_DIR = process.env.TRACE_LOG_DIR || path.join(HERE, "../logs");
const ENABLED = process.env.TRACE_LOG !== "off";

/**
 * Append-only JSONL trace of every assistant turn.
 *
 * This is the difference between "the answer looked wrong" and knowing which
 * stage broke - it records the tool calls, the branch each took, and what came
 * back. It is also the raw material for re-running evals against real traffic.
 *
 * Deliberately records no message content: questions are user data, and a log
 * file is the wrong place for it. Tool inputs are the model's own arguments.
 */
export function logTrace(entry) {
  if (!ENABLED) return;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    fs.appendFileSync(
      path.join(LOG_DIR, `assistant-${day}.jsonl`),
      JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n"
    );
  } catch (err) {
    // Logging must never take the request down with it.
    console.error("trace log failed:", err.message);
  }
}

export function summarizeRun(result) {
  return {
    stopReason: result.stopReason,
    latencyMs: result.latencyMs,
    inputTokens: result.usage?.input_tokens,
    outputTokens: result.usage?.output_tokens,
    cacheRead: result.usage?.cache_read_input_tokens ?? 0,
    proposedCart: Boolean(result.cartProposal),
    toolCalls: (result.toolCalls || []).map((c) => ({
      name: c.name,
      path: c.path,
      results: (c.resultNames?.length ?? 0) + (c.resultDocs?.length ?? 0),
      grounded: c.grounded,
      ms: c.ms,
    })),
  };
}
