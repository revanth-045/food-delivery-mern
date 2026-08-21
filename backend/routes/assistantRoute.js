import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import authMiddleware from "../middleware/auth.js";
import { runAssistant } from "../services/assistantRun.js";
import { assistantRateLimit, assistantDailyLimit } from "../middleware/assistantLimits.js";
import { logTrace, summarizeRun } from "../services/traceLog.js";

export const MAX_TURNS = 20;
const MAX_CHARS = 4000;

const assistantRouter = express.Router();

/**
 * The client owns the transcript, so it is untrusted input: validate shape,
 * cap length, and cap size. Without this one signed-in user can drive cost and
 * latency arbitrarily by growing the array.
 */
export function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return "messages must be a non-empty array";
  }
  if (messages.length > MAX_TURNS) {
    return `conversation too long - keep it under ${MAX_TURNS} messages`;
  }
  for (const m of messages) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) {
      return "each message needs role 'user' or 'assistant'";
    }
    if (typeof m.content === "string") {
      if (!m.content.trim()) return "message content cannot be empty";
      if (m.content.length > MAX_CHARS) return `message exceeds ${MAX_CHARS} characters`;
    } else if (!Array.isArray(m.content)) {
      return "message content must be a string or content-block array";
    }
  }
  if (messages[messages.length - 1].role !== "user") {
    return "the last message must be from the user";
  }
  return null;
}

assistantRouter.post(
  "/chat",
  authMiddleware,        // sets req.body.userId - must run before the limiters
  assistantRateLimit,
  assistantDailyLimit,
  async (req, res) => {
    const { userId, messages } = req.body;

    const invalid = validateMessages(messages);
    if (invalid) return res.status(400).json({ success: false, message: invalid });

    try {
      const result = await runAssistant({ userId, messages });
      logTrace({ userId, turns: messages.length, ...summarizeRun(result) });

      res.json({
        success: true,
        reply: result.reply,
        cartProposal: result.cartProposal,
        // Trace fields - the eval harness reads these, and they are what you
        // inspect when an answer looks wrong.
        trace: {
          stopReason: result.stopReason,
          latencyMs: result.latencyMs,
          usage: result.usage,
          toolCalls: result.toolCalls.map((c) => ({ name: c.name, path: c.path, ms: c.ms })),
        },
      });
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) {
        return res.status(429).json({ success: false, message: "Busy right now - try again shortly." });
      }
      if (err instanceof Anthropic.AuthenticationError) {
        console.error("ANTHROPIC_API_KEY missing or invalid");
        return res.status(500).json({ success: false, message: "Assistant is not configured." });
      }
      if (err instanceof Anthropic.APIError) {
        console.error(`Anthropic ${err.status}:`, err.message);
        return res.status(502).json({ success: false, message: "Assistant upstream error." });
      }
      console.error(err);
      res.status(500).json({ success: false, message: "Assistant unavailable" });
    }
  }
);

export default assistantRouter;
