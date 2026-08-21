import knowledgeModel from "../models/knowledgeModel.js";
import { embedQuery } from "./embeddings.js";

export const KNOWLEDGE_INDEX = "knowledge_vector_index";

/**
 * Anything past this cosine score is treated as irrelevant. Without a floor the
 * assistant answers "do you deliver to Mars?" from whatever chunk happened to
 * rank first, which is exactly the failure the out-of-scope eval bucket catches.
 */
export const MIN_SCORE = 0.55;

export async function searchPolicies(query, limit = 4) {
  if (!query?.trim()) throw new Error("searchPolicies needs a query");

  const queryVector = await embedQuery(query);
  const hits = await knowledgeModel.aggregate([
    {
      $vectorSearch: {
        index: KNOWLEDGE_INDEX,
        path: "embedding",
        queryVector,
        numCandidates: Math.max(100, limit * 20),
        limit,
      },
    },
    {
      $project: {
        docId: 1, docTitle: 1, heading: 1, text: 1,
        score: { $meta: "vectorSearchScore" },
      },
    },
  ]);

  const kept = hits.filter((h) => h.score >= MIN_SCORE);
  return {
    count: kept.length,
    dropped: hits.length - kept.length,
    results: kept,
    // Let the model say "I don't know" rather than reach for a weak chunk.
    grounded: kept.length > 0,
  };
}
