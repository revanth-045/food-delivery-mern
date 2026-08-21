/**
 * Merge menu prices (frontend seed) with the Phase 0 enrichment into one
 * canonical fixture the eval harness can compute exact answers from.
 *
 *   node evals/buildTruth.js
 *
 * Ground truth is DERIVED by filtering this file, never hand-written, so a
 * structured question's expected answer cannot drift from the corpus.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(HERE, "../../frontend/src/assets/frontend_assets/assets.js");
const ENRICH = path.join(HERE, "../data/menuEnrichment.json");
const OUT = path.join(HERE, "menuTruth.json");

const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");

export function buildTruth() {
  const src = fs.readFileSync(ASSETS, "utf8");
  const foodBlock = src.slice(src.indexOf("export const food_list"));

  const prices = new Map();
  const re = /name:\s*"([^"]+)"[\s\S]*?price:\s*(\d+)[\s\S]*?category:\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(foodBlock))) {
    prices.set(norm(m[1]), { price: Number(m[2]), category: m[3] });
  }

  const { items } = JSON.parse(fs.readFileSync(ENRICH, "utf8"));
  const missing = [];
  const merged = items.map((item) => {
    const p = prices.get(norm(item.name));
    if (!p) missing.push(item.name);
    return {
      name: item.name,
      price: p?.price ?? null,
      category: p?.category ?? null,
      dietary: item.dietary,
      allergens: item.allergens,
      spiceLevel: item.spiceLevel,
      calories: item.calories,
    };
  });

  if (missing.length) throw new Error(`no price found for: ${missing.join(", ")}`);
  return merged;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const truth = buildTruth();
  fs.writeFileSync(OUT, JSON.stringify(truth, null, 2) + "\n");
  console.log(`wrote ${truth.length} items to evals/menuTruth.json`);
  const veg = truth.filter((t) => t.dietary.includes("vegan"));
  console.log(`sanity: ${veg.length} vegan, price range $${Math.min(...truth.map(t=>t.price))}-$${Math.max(...truth.map(t=>t.price))}`);
}
