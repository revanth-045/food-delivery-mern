/**
 * Run the golden set and print the scorecard.
 *
 *   npm run eval                          # routed mode, all 50
 *   npm run eval -- --mode vector-only
 *   npm run eval -- --mode prompt-stuffed
 *   npm run eval -- --bucket structured   # one bucket
 *   npm run eval -- --compare             # all three modes, side by side
 *   npm run eval -- --limit 5             # smoke test
 *
 * Writes evals/results/<mode>.jsonl - one row per question, with the contexts
 * RAGAS needs for faithfulness and answer-relevancy scoring.
 */
import "dotenv/config";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { runAssistant, MODES } from "../services/assistantRun.js";
import { scoreQuestion, aggregate } from "./metrics.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RESULTS = path.join(HERE, "results");

const arg = (flag, fallback) => {
  const i = process.argv.indexOf(flag);
  return i === -1 ? fallback : process.argv[i + 1];
};
const has = (flag) => process.argv.includes(flag);

const EVAL_USER = process.env.EVAL_USER_ID;
const CONCURRENCY = Number(arg("--concurrency", 3));

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const i = cursor++;
        out[i] = await fn(items[i], i);
      }
    })
  );
  return out;
}

async function runMode(questions, mode) {
  process.stdout.write(`\n${mode}  `);

  const rows = await mapLimit(questions, CONCURRENCY, async (q) => {
    try {
      const run = await runAssistant({
        userId: EVAL_USER,
        messages: [{ role: "user", content: q.question }],
        mode,
      });
      process.stdout.write(".");
      return { q, run, score: scoreQuestion(q, run) };
    } catch (err) {
      process.stdout.write("x");
      return { q, run: { reply: "", toolCalls: [], error: err.message },
               score: { id: q.id, bucket: q.bucket, toolCorrect: false, error: err.message } };
    }
  });
  process.stdout.write("\n");

  fs.mkdirSync(RESULTS, { recursive: true });
  fs.writeFileSync(
    path.join(RESULTS, `${mode}.jsonl`),
    rows
      .map(({ q, run }) =>
        JSON.stringify({
          id: q.id,
          bucket: q.bucket,
          question: q.question,
          answer: run.reply,
          // RAGAS expects the retrieved text that grounded the answer.
          contexts: run.toolCalls.flatMap((c) => [
            ...(c.resultNames || []),
            ...(c.resultHeadings || []),
          ]),
          ground_truth: (q.expectedItems || q.expectedDocs || []).join(", "),
          tool_calls: (run.toolCalls || []).map((c) => ({ name: c.name, path: c.path })),
          error: run.error ?? null,
        })
      )
      .join("\n") + "\n"
  );

  return { mode, scores: rows.map((r) => r.score), summary: aggregate(rows.map((r) => r.score)) };
}

const pct = (v) => (v === null || v === undefined ? "   -  " : `${(v * 100).toFixed(0).padStart(4)}% `);

function printScorecard(results) {
  const buckets = ["structured", "semantic", "policy", "out-of-scope"];
  const metrics = [
    ["tool accuracy", "toolAccuracy"],
    ["path accuracy", "pathAccuracy"],
    ["precision", "precision"],
    ["recall@k", "recall"],
    ["MRR", "mrr"],
    ["doc hit rate", "docHit"],
    ["refusal rate", "refusalRate"],
  ];

  for (const bucket of buckets) {
    const present = results.filter((r) => r.summary[bucket]);
    if (!present.length) continue;
    console.log(`\n  ${bucket}  (n=${present[0].summary[bucket].n})`);
    console.log(`  ${"".padEnd(16)}${present.map((r) => r.mode.padStart(15)).join("")}`);
    for (const [label, key] of metrics) {
      const vals = present.map((r) => r.summary[bucket][key]);
      if (vals.every((v) => v === null || v === undefined)) continue;
      console.log(`  ${label.padEnd(16)}${vals.map((v) => pct(v).padStart(15)).join("")}`);
    }
  }

  console.log(`\n  overall`);
  console.log(`  ${"".padEnd(16)}${results.map((r) => r.mode.padStart(15)).join("")}`);
  console.log(`  ${"tool accuracy".padEnd(16)}${results.map((r) => pct(r.summary.overall.toolAccuracy).padStart(15)).join("")}`);
  console.log(`  ${"median latency".padEnd(16)}${results.map((r) => `${r.summary.overall.medianLatencyMs ?? "-"}ms`.padStart(15)).join("")}`);
}

async function main() {
  for (const [name, val] of [["MONGO_URL", process.env.MONGO_URL],
                             ["ANTHROPIC_API_KEY", process.env.ANTHROPIC_API_KEY],
                             ["VOYAGE_API_KEY", process.env.VOYAGE_API_KEY],
                             ["EVAL_USER_ID", EVAL_USER]]) {
    if (!val) {
      console.error(`${name} is not set.`);
      if (name === "EVAL_USER_ID") {
        console.error("  Use the _id of any real user - the agent needs an identity for the order tools.");
      }
      process.exit(1);
    }
  }

  let questions = JSON.parse(fs.readFileSync(path.join(HERE, "golden.json"), "utf8"));
  const bucket = arg("--bucket");
  if (bucket) questions = questions.filter((q) => q.bucket === bucket);
  const limit = arg("--limit");
  if (limit) questions = questions.slice(0, Number(limit));

  const modes = has("--compare") ? MODES : [arg("--mode", "routed")];
  for (const m of modes) {
    if (!MODES.includes(m)) throw new Error(`unknown mode ${m}; expected ${MODES.join(", ")}`);
  }

  await mongoose.connect(process.env.MONGO_URL);
  console.log(`${questions.length} questions · ${modes.join(", ")} · concurrency ${CONCURRENCY}`);

  const results = [];
  for (const mode of modes) results.push(await runMode(questions, mode));

  printScorecard(results);
  console.log(`\n  traces written to evals/results/\n`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
