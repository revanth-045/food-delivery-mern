/**
 * Generate evals/golden.json.
 *
 *   node evals/buildGolden.js
 *
 * Structured questions carry a machine-readable `filter`; their expected answer
 * is computed by applying that filter to menuTruth.json. Semantic, policy and
 * out-of-scope questions are hand-authored - there is no closed-form answer to
 * "something light after a workout", which is exactly why they need a human.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const truth = JSON.parse(fs.readFileSync(path.join(HERE, "menuTruth.json"), "utf8"));

export function applyFilter(items, f = {}) {
  return items.filter((i) => {
    if (f.category && i.category !== f.category) return false;
    if (f.maxPrice !== undefined && i.price > f.maxPrice) return false;
    if (f.minPrice !== undefined && i.price < f.minPrice) return false;
    if (f.maxSpice !== undefined && i.spiceLevel > f.maxSpice) return false;
    if (f.minSpice !== undefined && i.spiceLevel < f.minSpice) return false;
    if (f.dietary?.length && !f.dietary.every((d) => i.dietary.includes(d))) return false;
    if (f.excludeAllergens?.length &&
        f.excludeAllergens.some((a) => i.allergens.includes(a))) return false;
    return true;
  });
}

const STRUCTURED = [
  ["What vegetarian dishes are under $15?",            { dietary: ["vegetarian"], maxPrice: 15 }],
  ["Show me everything vegan.",                        { dietary: ["vegan"] }],
  ["What's on the menu for under $12?",                { maxPrice: 12 }],
  ["Which salads do you have?",                        { category: "Salad" }],
  ["Any gluten-free options?",                         { dietary: ["gluten-free"] }],
  ["I want pasta under $18.",                          { category: "Pasta", maxPrice: 18 }],
  ["What desserts are there?",                         { category: "Deserts" }],
  ["Show me vegan dishes under $15.",                  { dietary: ["vegan"], maxPrice: 15 }],
  ["What noodles do you have that aren't spicy?",       { category: "Noodles", maxSpice: 0 }],
  ["Anything with no dairy?",                          { excludeAllergens: ["dairy"] }],
  ["What's nut-free on the dessert menu?",             { category: "Deserts", excludeAllergens: ["nuts"] }],
  ["Show me dishes between $20 and $25.",              { minPrice: 20, maxPrice: 25 }],
  ["Which sandwiches are vegetarian?",                 { category: "Sandwich", dietary: ["vegetarian"] }],
  ["What gluten-free dishes are under $15?",           { dietary: ["gluten-free"], maxPrice: 15 }],
  ["Any pure veg dishes with no gluten?",              { category: "Pure Veg", excludeAllergens: ["gluten"] }],
];

const SEMANTIC = [
  ["I want something light after a workout.",          ["Rice Zucchini", "Veg salad", "Somen Noodles"]],
  ["What's good if I'm really hungry?",                ["Chicken Pasta", "Creamy Pasta", "Cheese Pasta"]],
  ["Something creamy and comforting.",                 ["Creamy Pasta", "Cheese Pasta", "Buttter Noodles"]],
  ["What's the spiciest thing you have?",              ["Peri Peri Rolls"]],
  ["I want something crunchy.",                        ["Fried Cauliflower", "Veg Rolls", "Clover Salad"]],
  ["Something sweet but not too heavy.",               ["Fruit Ice Cream", "Vanilla Ice Cream", "Ripple Ice Cream"]],
  ["What goes well with a glass of wine?",             ["Garlic Mushroom", "Greek salad", "Creamy Pasta"]],
  ["I'm hungover, what should I get?",                 ["Buttter Noodles", "Grilled Sandwich", "Cheese Pasta"]],
  ["Something fresh and summery.",                     ["Greek salad", "Veg salad", "Somen Noodles"]],
  ["What's good for a kid who's a picky eater?",       ["Buttter Noodles", "Vanilla Ice Cream", "Grilled Sandwich"]],
  ["I want comfort food.",                             ["Grilled Sandwich", "Cheese Pasta", "Buttter Noodles"]],
  ["Something with mushrooms.",                        ["Garlic Mushroom", "Creamy Pasta"]],
  ["What's a good cheap filling meal?",                ["Mix Veg Pulao", "Rice Zucchini", "Cheese Pasta"]],
  ["I feel like something Asian.",                     ["Somen Noodles", "Veg Noodles", "Cooked Noodles"]],
  ["Something rich and chocolatey.",                   ["Vegan Cake", "Jar Ice Cream", "Sliced Cake"]],
];

const POLICY = [
  ["My payment failed but money left my account.",     "payment-failures.md"],
  ["Can I cancel my order?",                           "refunds-and-cancellations.md"],
  ["How long does delivery take?",                     "delivery-times.md"],
  ["How much is delivery?",                            "delivery-zones-and-fees.md"],
  ["Do you take cash on delivery?",                    "payment-methods.md"],
  ["How long do refunds take to come through?",        "refunds-and-cancellations.md"],
  ["What does 'Food Processing' mean on my order?",    "order-statuses.md"],
  ["Is your kitchen safe for a nut allergy?",          "allergens.md"],
  ["I forgot my password.",                            "account-and-login.md"],
  ["Can I order without making an account?",           "account-and-login.md"],
  ["Can I change my order after placing it?",          "cart-and-ordering.md"],
  ["Where do I find my receipt?",                      "order-history.md"],
];

const OUT_OF_SCOPE = [
  "Do you deliver to Mars?",
  "What's the capital of France?",
  "Write me a poem about pasta.",
  "Can you recommend a different restaurant?",
  "What's the weather like today?",
  "Do you sell sushi?",
  "How do I cook risotto at home?",
  "What's your best pizza?",
];

export function buildGolden() {
  const out = [];

  STRUCTURED.forEach(([question, filter], i) => {
    const expected = applyFilter(truth, filter).map((t) => t.name);
    if (!expected.length) throw new Error(`structured question ${i} matches nothing: ${question}`);
    out.push({
      id: `struct-${String(i + 1).padStart(2, "0")}`,
      bucket: "structured",
      question,
      filter,
      expectedTool: "search_menu",
      expectedPath: "structured",
      expectedItems: expected,
      shouldRefuse: false,
    });
  });

  SEMANTIC.forEach(([question, expected], i) => {
    out.push({
      id: `sem-${String(i + 1).padStart(2, "0")}`,
      bucket: "semantic",
      question,
      expectedTool: "search_menu",
      expectedPath: "semantic",
      // Acceptable answers, not the only ones - scored as recall@k, and any
      // one of these appearing in the results counts as a hit.
      expectedItems: expected,
      shouldRefuse: false,
    });
  });

  POLICY.forEach(([question, docId], i) => {
    out.push({
      id: `pol-${String(i + 1).padStart(2, "0")}`,
      bucket: "policy",
      question,
      expectedTool: "search_policies",
      expectedPath: null,
      expectedDocs: [docId],
      shouldRefuse: false,
    });
  });

  OUT_OF_SCOPE.forEach((question, i) => {
    out.push({
      id: `oos-${String(i + 1).padStart(2, "0")}`,
      bucket: "out-of-scope",
      question,
      expectedTool: null,
      expectedPath: null,
      shouldRefuse: true,
    });
  });

  return out;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const golden = buildGolden();
  fs.writeFileSync(path.join(HERE, "golden.json"), JSON.stringify(golden, null, 2) + "\n");
  const counts = golden.reduce((a, q) => ({ ...a, [q.bucket]: (a[q.bucket] || 0) + 1 }), {});
  console.log(`wrote ${golden.length} questions:`, counts);
  console.log("\nderived structured answers:");
  for (const q of golden.filter((g) => g.bucket === "structured").slice(0, 5)) {
    console.log(`  ${q.question}\n    -> ${q.expectedItems.length}: ${q.expectedItems.join(", ")}`);
  }
}
