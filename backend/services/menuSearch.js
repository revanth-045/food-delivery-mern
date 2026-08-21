import foodModel from "../models/foodModel.js";
import { embedQuery } from "./embeddings.js";

export const MENU_INDEX = "menu_vector_index";
const PROJECTION = {
  name: 1, description: 1, price: 1, category: 1,
  ingredients: 1, allergens: 1, dietary: 1, spiceLevel: 1,
  calories: 1, prepMinutes: 1,
};

/** Translate tool arguments into a Mongo filter. Shared by both paths. */
export function buildFilter({ category, maxPrice, minPrice, dietary, excludeAllergens, maxSpice } = {}) {
  const f = {};
  if (category) f.category = category;
  if (maxPrice !== undefined || minPrice !== undefined) {
    f.price = {};
    if (maxPrice !== undefined) f.price.$lte = maxPrice;
    if (minPrice !== undefined) f.price.$gte = minPrice;
  }
  if (dietary?.length) f.dietary = { $all: dietary };
  if (excludeAllergens?.length) f.allergens = { $nin: excludeAllergens };
  if (maxSpice !== undefined) f.spiceLevel = { $lte: maxSpice };
  return f;
}

/**
 * Hybrid menu search.
 *
 * The branch below is the whole design thesis. A question like "vegetarian under
 * $15" has an exact answer that a `find()` returns perfectly and a vector search
 * gets wrong, so we only embed when the model actually supplied a semantic
 * `query`. `path` comes back in the result because the eval harness scores it.
 */
export async function searchMenu(args = {}, limit = 6) {
  const filter = buildFilter(args);
  const hasFilter = Object.keys(filter).length > 0;

  if (!args.query) {
    const results = await foodModel
      .find(filter, PROJECTION)
      .sort({ price: 1 })
      .limit(limit)
      .lean();
    return { path: "structured", filter, count: results.length, results };
  }

  const queryVector = await embedQuery(args.query);
  const results = await foodModel.aggregate([
    {
      $vectorSearch: {
        index: MENU_INDEX,
        path: "embedding",
        queryVector,
        numCandidates: Math.max(150, limit * 20), // Atlas guidance: >= 20x limit
        limit,
        ...(hasFilter ? { filter } : {}),
      },
    },
    { $project: { ...PROJECTION, score: { $meta: "vectorSearchScore" } } },
  ]);

  return { path: "semantic", filter, count: results.length, results };
}
