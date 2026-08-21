/** node --test scripts/phase4.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "trace-"));
process.env.TRACE_LOG_DIR = TMP;

const { logTrace, summarizeRun } = await import("../services/traceLog.js");
const { assistantRateLimit, assistantDailyLimit } = await import("../middleware/assistantLimits.js");
const { runAssistant, MODES } = await import("../services/assistantRun.js");

test("both limiters are express middleware", () => {
  for (const mw of [assistantRateLimit, assistantDailyLimit]) {
    assert.equal(typeof mw, "function");
    assert.equal(mw.length, 3, "expected (req, res, next)");
  }
});

test("the route runs auth before the limiters, so they key on a verified id", async () => {
  const router = (await import("../routes/assistantRoute.js")).default;
  const layer = router.stack.find((l) => l.route);
  const names = layer.route.stack.map((s) => s.handle.name);
  assert.equal(names.length, 4, "auth + 2 limiters + handler");
  assert.equal(names[0], "authMiddleware", "auth must be first");
});

test("summarizeRun keeps the diagnostic fields and drops message content", () => {
  const s = summarizeRun({
    reply: "Try the Greek salad.",
    stopReason: "end_turn",
    latencyMs: 1200,
    usage: { input_tokens: 900, output_tokens: 40, cache_read_input_tokens: 800 },
    cartProposal: { itemId: "x", name: "Greek salad" },
    toolCalls: [{ name: "search_menu", path: "structured", resultNames: ["Greek salad"], ms: 30 }],
  });
  assert.equal(s.cacheRead, 800);
  assert.equal(s.proposedCart, true);
  assert.deepEqual(s.toolCalls[0], { name: "search_menu", path: "structured", results: 1, grounded: undefined, ms: 30 });

  const serialized = JSON.stringify(s);
  assert.ok(!serialized.includes("Try the Greek salad"), "reply text must not be logged");
});

test("logTrace appends JSONL and never throws", () => {
  logTrace({ userId: "u1", turns: 1, latencyMs: 10 });
  logTrace({ userId: "u2", turns: 3, latencyMs: 20 });
  const file = fs.readdirSync(TMP).find((f) => f.startsWith("assistant-"));
  const lines = fs.readFileSync(path.join(TMP, file), "utf8").trim().split("\n");
  assert.equal(lines.length, 2);
  const first = JSON.parse(lines[0]);
  assert.equal(first.userId, "u1");
  assert.ok(first.ts, "every row is timestamped");
});

test("logTrace survives an unwritable directory", () => {
  const prev = process.env.TRACE_LOG_DIR;
  process.env.TRACE_LOG_DIR = "/proc/nonexistent/nope";
  assert.doesNotThrow(() => logTrace({ userId: "u3" }));
  process.env.TRACE_LOG_DIR = prev;
});

test("runAssistant rejects an unknown mode before spending a token", async () => {
  await assert.rejects(
    runAssistant({ userId: "507f1f77bcf86cd799439011", messages: [], mode: "yolo" }),
    /unknown mode/
  );
});

test("the three comparison modes are exactly what the harness expects", () => {
  assert.deepEqual(MODES, ["routed", "vector-only", "prompt-stuffed"]);
});

test("tool output is wrapped in an untrusted-content envelope", () => {
  const src = fs.readFileSync(new URL("../services/assistantRun.js", import.meta.url), "utf8");
  assert.match(src, /untrusted_database_content/);
  assert.match(src, /<\/tool_result>/);
});

test(".env.example documents every variable the code reads", () => {
  const example = fs.readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  for (const key of [
    "ANTHROPIC_API_KEY", "VOYAGE_API_KEY", "MONGO_URL", "JWT_SECRET",
    "ASSISTANT_RATE_LIMIT", "ASSISTANT_DAILY_LIMIT", "EVAL_USER_ID", "TRACE_LOG",
  ]) {
    assert.ok(example.includes(key), `.env.example is missing ${key}`);
  }
  assert.ok(!/ANTHROPIC_API_KEY=sk-/.test(example), "must not contain a real key");
});
