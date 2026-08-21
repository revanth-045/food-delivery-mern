/** node --test scripts/phase1.test.js */
import test from "node:test";
import assert from "node:assert/strict";
import { chunkMarkdown, hashChunk, foodEmbeddingText } from "../services/chunker.js";
import { buildFilter } from "../services/menuSearch.js";
import { buildRequest, EMBED_DIMENSIONS } from "../services/embeddings.js";
import { loadKnowledgeChunks } from "./embedAll.js";

const SAMPLE = `# Allergens

Some preamble that belongs to no section.

## Allergens the menu tracks

Gluten, dairy, egg, nuts, soy, sesame and shellfish.

## Cross-contamination

The kitchen is a single shared space.
`;

test("chunks split on ## and carry the document title", () => {
  const chunks = chunkMarkdown(SAMPLE, "allergens.md");
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].docTitle, "Allergens");
  assert.equal(chunks[0].heading, "Allergens the menu tracks");
  assert.equal(chunks[1].heading, "Cross-contamination");
});

test("preamble before the first ## is excluded", () => {
  const chunks = chunkMarkdown(SAMPLE, "allergens.md");
  assert.ok(!chunks.some((c) => c.text.includes("belongs to no section")));
});

test("embeddingText prepends the doc title so thin chunks stay findable", () => {
  const [, cross] = chunkMarkdown(SAMPLE, "allergens.md");
  assert.ok(cross.embeddingText.startsWith("Allergens — Cross-contamination"));
  assert.ok(cross.embeddingText.includes("single shared space"));
});

test("content hash is stable for identical text and differs otherwise", () => {
  assert.equal(hashChunk("abc"), hashChunk("abc"));
  assert.notEqual(hashChunk("abc"), hashChunk("abd"));
  const a = chunkMarkdown(SAMPLE, "allergens.md");
  const b = chunkMarkdown(SAMPLE, "allergens.md");
  assert.deepEqual(a.map((c) => c.contentHash), b.map((c) => c.contentHash));
});

test("the real knowledge base chunks cleanly", () => {
  const chunks = loadKnowledgeChunks();
  assert.equal(chunks.length, 47);
  assert.ok(chunks.every((c) => c.heading && c.text && c.embeddingText));
  assert.equal(new Set(chunks.map((c) => `${c.docId}::${c.heading}`)).size, 47,
    "docId+heading must be unique - it is the upsert key");
  assert.ok(!chunks.some((c) => c.docId === "README.md"));
});

test("foodEmbeddingText carries the facets a search would hit", () => {
  const text = foodEmbeddingText({
    name: "Vegan Sandwich", category: "Sandwich",
    description: "Marinated smoked tofu with avocado.",
    ingredients: ["smoked tofu", "avocado"],
    dietary: ["vegetarian", "vegan"],
    allergens: ["gluten", "soy"],
  });
  for (const needle of ["Vegan Sandwich", "Sandwich", "tofu", "vegan", "gluten"]) {
    assert.ok(text.includes(needle), `missing ${needle}`);
  }
});

test("foodEmbeddingText is stable and omits empty facets", () => {
  const food = { name: "Veg salad", category: "Salad", description: "Bright bowl.",
                 ingredients: [], dietary: [], allergens: [] };
  assert.equal(foodEmbeddingText(food), foodEmbeddingText(food));
  assert.ok(!foodEmbeddingText(food).includes("Contains:"));
});

test("buildFilter produces an empty filter when nothing is constrained", () => {
  assert.deepEqual(buildFilter({}), {});
  assert.deepEqual(buildFilter(), {});
});

test("buildFilter combines price bounds into one clause", () => {
  assert.deepEqual(buildFilter({ minPrice: 10, maxPrice: 15 }),
    { price: { $gte: 10, $lte: 15 } });
  assert.deepEqual(buildFilter({ maxPrice: 15 }), { price: { $lte: 15 } });
});

test("dietary uses $all - every requested tag must be present", () => {
  assert.deepEqual(buildFilter({ dietary: ["vegan", "gluten-free"] }),
    { dietary: { $all: ["vegan", "gluten-free"] } });
});

test("excluded allergens use $nin, not $ne", () => {
  assert.deepEqual(buildFilter({ excludeAllergens: ["nuts", "dairy"] }),
    { allergens: { $nin: ["nuts", "dairy"] } });
});

test("maxSpice of 0 is respected, not treated as absent", () => {
  assert.deepEqual(buildFilter({ maxSpice: 0 }), { spiceLevel: { $lte: 0 } });
});

test("embed request pins model, dimension and input_type", () => {
  const req = buildRequest(["hello"], "query");
  assert.equal(req.input_type, "query");
  assert.equal(req.output_dimension, EMBED_DIMENSIONS);
  assert.deepEqual(req.input, ["hello"]);
});

test("embed request rejects the mistakes that silently hurt recall", () => {
  assert.throws(() => buildRequest([], "document"), /non-empty array/);
  assert.throws(() => buildRequest(["a"], "search"), /input_type/);
  assert.throws(() => buildRequest(["a"], "Document"), /input_type/);
  assert.throws(() => buildRequest(["  "], "query"), /non-empty string/);
  assert.throws(() => buildRequest(new Array(200).fill("x"), "document"), /MAX_BATCH/);
});
