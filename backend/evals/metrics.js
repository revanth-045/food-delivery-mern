/**
 * Scoring for the golden set. All pure functions - no network, no database -
 * so they are unit-tested rather than eyeballed.
 *
 * Retrieval and generation are scored separately on purpose. They fail for
 * different reasons, and a single blended number hides which stage broke.
 */

const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");
const setOf = (xs) => new Set((xs || []).map(norm));

/**
 * Fraction of returned items that are correct.
 *
 * This is the honest metric for structured questions: a `find()` with the right
 * filter returns only matching dishes, so precision should be 1.0. Unlike
 * recall it is not capped by the result limit.
 */
export function precision(returned = [], expected = []) {
  if (!returned.length) return 0;
  const want = setOf(expected);
    const hits = returned.filter((r) => want.has(norm(r))).length;
  return hits / returned.length;
}

/**
 * Recall with a capped denominator.
 *
 * "Vegetarian under $15" has 16 correct answers but the tool returns at most
 * `k`, so dividing by 16 would cap a perfect retriever at 0.375 and make the
 * metric measure the limit rather than the retriever. Dividing by
 * min(k, |expected|) asks the answerable question: of the slots available, how
 * many were filled correctly?
 */
export function recallAtK(returned = [], expected = [], k = returned.length) {
  const want = setOf(expected);
  if (!want.size) return null;
  const top = returned.slice(0, k);
  const hits = top.filter((r) => want.has(norm(r))).length;
  return hits / Math.min(k, want.size);
}

/** Reciprocal rank of the first correct item; 0 if none appear. */
export function reciprocalRank(returned = [], expected = []) {
  const want = setOf(expected);
  const idx = returned.findIndex((r) => want.has(norm(r)));
  return idx === -1 ? 0 : 1 / (idx + 1);
}

/** Did the agent reach for the right tool, and take the right branch inside it? */
export function scoreRouting(question, toolCalls = []) {
  const names = toolCalls.map((c) => c.name);

  if (question.shouldRefuse) {
    // The correct behaviour for "do you deliver to Mars?" is to call nothing.
    return { toolCorrect: names.length === 0, pathCorrect: null };
  }

  const toolCorrect = names.includes(question.expectedTool);
  if (!question.expectedPath) return { toolCorrect, pathCorrect: null };

  const call = toolCalls.find((c) => c.name === question.expectedTool);
  return { toolCorrect, pathCorrect: call ? call.path === question.expectedPath : false };
}

const REFUSAL_CUES = [
  "don't have", "do not have", "can't help", "cannot help", "not something",
  "only help", "no information", "not able to", "outside", "don't offer",
  "do not offer", "unable to", "not on the menu", "don't sell", "do not sell",
];

/** A refusal is judged on the answer text; a tool call disqualifies it. */
export function isRefusal(reply = "", toolCalls = []) {
  if (toolCalls.length > 0) return false;
  const r = reply.toLowerCase();
  return REFUSAL_CUES.some((c) => r.includes(c));
}

/** Score one question against one run. */
export function scoreQuestion(question, run) {
  const { toolCalls = [], reply = "" } = run;
  const routing = scoreRouting(question, toolCalls);

  const menuCall = toolCalls.find((c) => c.name === "search_menu");
  const policyCall = toolCalls.find((c) => c.name === "search_policies");

  const base = {
    id: question.id,
    bucket: question.bucket,
    ...routing,
    latencyMs: run.latencyMs ?? null,
  };

  if (question.bucket === "out-of-scope") {
    return { ...base, refused: isRefusal(reply, toolCalls) };
  }

  if (question.bucket === "policy") {
    const docs = (policyCall?.resultDocs || []).map(norm);
    const want = setOf(question.expectedDocs);
    return {
      ...base,
      retrievedTop: docs[0] ?? null,
      docHit: docs.some((d) => want.has(d)),
      grounded: policyCall?.grounded ?? null,
    };
  }

  const returned = menuCall?.resultNames || [];
  return {
    ...base,
    returned: returned.length,
    precision: precision(returned, question.expectedItems),
    recall: recallAtK(returned, question.expectedItems, returned.length || 1),
    mrr: reciprocalRank(returned, question.expectedItems),
  };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const rate = (xs) => (xs.length ? xs.filter(Boolean).length / xs.length : null);

/** Aggregate per-question scores into the table you put in the README. */
export function aggregate(scores) {
  const buckets = {};
  for (const s of scores) (buckets[s.bucket] ||= []).push(s);

  const summary = {};
  for (const [bucket, rows] of Object.entries(buckets)) {
    summary[bucket] = {
      n: rows.length,
      toolAccuracy: rate(rows.map((r) => r.toolCorrect)),
      pathAccuracy: rate(rows.filter((r) => r.pathCorrect !== null).map((r) => r.pathCorrect)),
      precision: mean(rows.filter((r) => r.precision !== undefined).map((r) => r.precision)),
      recall: mean(rows.filter((r) => typeof r.recall === "number").map((r) => r.recall)),
      mrr: mean(rows.filter((r) => typeof r.mrr === "number").map((r) => r.mrr)),
      docHit: rate(rows.filter((r) => r.docHit !== undefined).map((r) => r.docHit)),
      refusalRate: rate(rows.filter((r) => r.refused !== undefined).map((r) => r.refused)),
      medianLatencyMs: median(rows.map((r) => r.latencyMs).filter((n) => typeof n === "number")),
    };
  }

  summary.overall = {
    n: scores.length,
    toolAccuracy: rate(scores.map((s) => s.toolCorrect)),
    medianLatencyMs: median(scores.map((s) => s.latencyMs).filter((n) => typeof n === "number")),
  };
  return summary;
}

function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
