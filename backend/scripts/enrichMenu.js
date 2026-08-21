/**
 * Phase 0 backfill: apply data/menuEnrichment.json to the `foods` collection.
 *
 *   node scripts/enrichMenu.js              # dry run - reports, writes nothing
 *   node scripts/enrichMenu.js --apply      # perform the writes
 *   node scripts/enrichMenu.js --apply --fix-names
 *
 * Idempotent: re-running after a successful apply reports every item as
 * unchanged. Matching is on a normalized name (trimmed, case-folded, inner
 * whitespace collapsed) because the seed data contains "Garlic Mushroom "
 * with a trailing space.
 */
import "dotenv/config";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import foodModel from "../models/foodModel.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APPLY = process.argv.includes("--apply");
const FIX_NAMES = process.argv.includes("--fix-names");

const FIELDS = [
  "description", "ingredients", "allergens",
  "dietary", "spiceLevel", "calories", "prepMinutes",
];

export const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, " ");

export const same = (a, b) =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((v, i) => v === b[i])
    : a === b;

/** Fields on `item` that differ from `doc`. Empty object means nothing to write. */
export function computeChanges(doc, item, { fixNames = false } = {}) {
  const changes = {};
  for (const f of FIELDS) {
    if (!same(doc[f], item[f])) changes[f] = item[f];
  }
  if (fixNames && doc.name !== item.name) changes.name = item.name;
  return changes;
}

/** Index db docs by normalized name, reporting duplicates rather than silently dropping. */
export function indexByName(docs, warn = console.warn) {
  const byName = new Map();
  for (const doc of docs) {
    const key = norm(doc.name);
    if (byName.has(key)) {
      warn(`!  duplicate name in db: "${doc.name}" - using the first`);
      continue;
    }
    byName.set(key, doc);
  }
  return byName;
}

async function main() {
  if (!process.env.MONGO_URL) {
    console.error("MONGO_URL is not set - check backend/.env");
    process.exit(1);
  }

  const { items } = JSON.parse(
    fs.readFileSync(path.join(HERE, "../data/menuEnrichment.json"), "utf8")
  );

  await mongoose.connect(process.env.MONGO_URL);
  console.log(`connected  ·  ${APPLY ? "APPLY MODE" : "dry run (no writes)"}\n`);

  const docs = await foodModel.find({});
  const byName = indexByName(docs);

  const stats = { updated: 0, unchanged: 0, missing: [], renamed: 0 };

  for (const item of items) {
    const doc = byName.get(norm(item.name));
    if (!doc) {
      stats.missing.push(item.name);
      continue;
    }
    byName.delete(norm(item.name));

    const changes = computeChanges(doc, item, { fixNames: FIX_NAMES });

    if (!Object.keys(changes).length) {
      stats.unchanged++;
      continue;
    }
    if (changes.name) stats.renamed++;
    stats.updated++;

    const fieldList = Object.keys(changes).join(", ");
    console.log(`${APPLY ? "→" : "·"} ${item.name.padEnd(22)} ${fieldList}`);

    if (APPLY) await foodModel.updateOne({ _id: doc._id }, { $set: changes });
  }

  console.log(`\n${"-".repeat(52)}`);
  console.log(`updated    ${stats.updated}`);
  console.log(`unchanged  ${stats.unchanged}`);
  if (stats.renamed) console.log(`renamed    ${stats.renamed}`);

  if (stats.missing.length) {
    console.log(`\nin enrichment file but not in the database (${stats.missing.length}):`);
    stats.missing.forEach((n) => console.log(`  - ${n}`));
  }
  if (byName.size) {
    console.log(`\nin the database but not enriched (${byName.size}):`);
    for (const doc of byName.values()) {
      console.log(`  - ${JSON.stringify(doc.name)}  [${doc.category}]`);
    }
    console.log("  these will have no ingredients or allergens to retrieve on.");
  }
  if (!APPLY && stats.updated) {
    console.log(`\nre-run with --apply to write these ${stats.updated} changes.`);
  }

  await mongoose.disconnect();
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch(async (err) => {
    console.error(err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
}
