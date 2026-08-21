/** node --test scripts/phase3.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  precision, recallAtK, reciprocalRank, scoreRouting, isRefusal, scoreQuestion, aggregate,
} from "../evals/metrics.js";
import { buildGolden, applyFilter } from "../evals/buildGolden.js";
import { buildTruth } from "../evals/buildTruth.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const golden = JSON.parse(fs.readFileSync(path.join(HERE, "../evals/golden.json"), "utf8"));
const truth = buildTruth();

test("golden set has 50 questions in the four buckets", () => {
  assert.equal(golden.length, 50);
  const counts = golden.reduce((a, q) => ({ ...a, [q.bucket]: (a[q.bucket] || 0) + 1 }), {});
  assert.deepEqual(counts, { structured: 15, semantic: 15, policy: 12, "out-of-scope": 8 });
  assert.equal(new Set(golden.map((q) => q.id)).size, 50, "ids must be unique");
});

test("golden.json on disk matches what buildGolden produces", () => {
  assert.deepEqual(golden, buildGolden(), "run `node evals/buildGolden.js` - it is stale");
});

test("structured expectations are derived, and actually satisfy their filter", () => {
  for (const q of golden.filter((g) => g.bucket === "structured")) {
    const recomputed = applyFilter(truth, q.filter).map((t) => t.name);
    assert.deepEqual(q.expectedItems, recomputed, `${q.id} drifted from the corpus`);
    assert.ok(q.expectedItems.length > 0, `${q.id} matches nothing`);
  }
});

test("every expected item and doc actually exists", () => {
  const names = new Set(truth.map((t) => t.name));
  const docs = new Set(fs.readdirSync(path.join(HERE, "../knowledge")));
  for (const q of golden) {
    for (const n of q.expectedItems || []) assert.ok(names.has(n), `${q.id}: no dish "${n}"`);
    for (const d of q.expectedDocs || []) assert.ok(docs.has(d), `${q.id}: no doc "${d}"`);
  }
});

test("precision is 1.0 when every returned dish is correct", () => {
  assert.equal(precision(["Greek salad", "Veg salad"], ["Greek salad", "Veg salad", "Clover Salad"]), 1);
  assert.equal(precision(["Greek salad", "Chicken Pasta"], ["Greek salad"]), 0.5);
  assert.equal(precision([], ["Greek salad"]), 0);
});

test("recall caps its denominator at k, so the result limit is not scored as a miss", () => {
  const expected = Array.from({ length: 16 }, (_, i) => `dish ${i}`);
  const returned = expected.slice(0, 6);
  // 6 of 16 correct answers returned, but only 6 slots existed - that is 100%.
  assert.equal(recallAtK(returned, expected, 6), 1);
  // Half the slots filled correctly.
  assert.equal(recallAtK(["dish 0", "wrong", "also wrong", "dish 1"], expected, 4), 0.5);
});

test("recall against a small expected set behaves normally", () => {
  assert.equal(recallAtK(["a", "b"], ["a", "b", "c", "d"], 4), 0.5);
  assert.equal(recallAtK(["a"], ["a"], 1), 1);
});

test("name matching is insensitive to case and stray whitespace", () => {
  assert.equal(precision(["garlic mushroom "], ["Garlic Mushroom"]), 1);
  assert.equal(reciprocalRank(["  GREEK SALAD"], ["Greek salad"]), 1);
});

test("reciprocal rank rewards the first correct hit", () => {
  assert.equal(reciprocalRank(["a"], ["a"]), 1);
  assert.equal(reciprocalRank(["x", "a"], ["a"]), 0.5);
  assert.equal(reciprocalRank(["x", "y", "a"], ["a"]), 1 / 3);
  assert.equal(reciprocalRank(["x"], ["a"]), 0);
});

test("routing scores the tool and the branch inside it separately", () => {
  const q = { expectedTool: "search_menu", expectedPath: "structured", shouldRefuse: false };
  assert.deepEqual(
    scoreRouting(q, [{ name: "search_menu", path: "structured" }]),
    { toolCorrect: true, pathCorrect: true });
  // Right tool, wrong branch - the exact failure the project exists to measure.
  assert.deepEqual(
    scoreRouting(q, [{ name: "search_menu", path: "semantic" }]),
    { toolCorrect: true, pathCorrect: false });
  assert.deepEqual(
    scoreRouting(q, [{ name: "search_policies", path: null }]),
    { toolCorrect: false, pathCorrect: false });
});

test("an out-of-scope question is only routed correctly if NO tool ran", () => {
  const q = { shouldRefuse: true, expectedTool: null };
  assert.equal(scoreRouting(q, []).toolCorrect, true);
  assert.equal(scoreRouting(q, [{ name: "search_menu" }]).toolCorrect, false);
});

test("a refusal requires refusal language and no tool call", () => {
  assert.ok(isRefusal("I don't have anything like that on the menu.", []));
  assert.ok(!isRefusal("I don't have that", [{ name: "search_menu" }]),
    "calling a tool disqualifies it as a refusal");
  assert.ok(!isRefusal("Sure! Here is a poem about pasta.", []));
});

test("scoreQuestion reads the menu call for a structured question", () => {
  const q = golden.find((g) => g.id === "struct-04"); // salads
  const s = scoreQuestion(q, {
    reply: "We have four salads.",
    latencyMs: 900,
    toolCalls: [{ name: "search_menu", path: "structured",
                 resultNames: ["Greek salad", "Veg salad", "Clover Salad", "Chicken Salad"] }],
  });
  assert.equal(s.toolCorrect, true);
  assert.equal(s.pathCorrect, true);
  assert.equal(s.precision, 1);
  assert.equal(s.recall, 1);
});

test("scoreQuestion reads the policy call for a policy question", () => {
  const q = golden.find((g) => g.bucket === "policy" && g.expectedDocs[0] === "allergens.md");
  const s = scoreQuestion(q, {
    reply: "The kitchen is a shared space.",
    toolCalls: [{ name: "search_policies", grounded: true,
                  resultDocs: ["allergens.md", "dietary-labels.md"] }],
  });
  assert.equal(s.docHit, true);
  assert.equal(s.retrievedTop, "allergens.md");
});

test("aggregate produces per-bucket rates without blending them", () => {
  const summary = aggregate([
    { bucket: "structured", toolCorrect: true,  pathCorrect: true,  precision: 1, recall: 1, mrr: 1, latencyMs: 100 },
    { bucket: "structured", toolCorrect: true,  pathCorrect: false, precision: 0.5, recall: 0.5, mrr: 1, latencyMs: 300 },
    { bucket: "out-of-scope", toolCorrect: true, pathCorrect: null, refused: true, latencyMs: 50 },
  ]);
  assert.equal(summary.structured.n, 2);
  assert.equal(summary.structured.toolAccuracy, 1);
  assert.equal(summary.structured.pathAccuracy, 0.5);
  assert.equal(summary.structured.precision, 0.75);
  assert.equal(summary["out-of-scope"].refusalRate, 1);
  assert.equal(summary.overall.n, 3);
  assert.equal(summary.structured.medianLatencyMs, 200);
});
