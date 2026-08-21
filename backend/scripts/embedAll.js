/**
 * Index the corpus into Atlas.
 *
 *   node scripts/embedAll.js            # dry run - reports, calls no API
 *   node scripts/embedAll.js --apply
 *   node scripts/embedAll.js --apply --force   # re-embed even if unchanged
 *
 * Idempotent: a chunk is only re-embedded when its content hash changes, so a
 * second run costs nothing. Run it after `npm run enrich:apply` and after any
 * edit to knowledge/*.md.
 */
import "dotenv/config";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import foodModel from "../models/foodModel.js";
import knowledgeModel from "../models/knowledgeModel.js";
import { chunkMarkdown, hashChunk, foodEmbeddingText } from "../services/chunker.js";
import { embed, EMBED_MODEL, EMBED_DIMENSIONS } from "../services/embeddings.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KNOWLEDGE_DIR = path.join(HERE, "../knowledge");
const APPLY = process.argv.includes("--apply");
const FORCE = process.argv.includes("--force");

/** Read knowledge/*.md and flatten to chunks. Pure apart from the disk read. */
export function loadKnowledgeChunks(dir = KNOWLEDGE_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== "README.md")
    .sort()
    .flatMap((f) => chunkMarkdown(fs.readFileSync(path.join(dir, f), "utf8"), f));
}

async function indexMenu() {
  const foods = await foodModel.find({}).select("+embedding +embeddingText");
  const stale = [];

  for (const doc of foods) {
    const text = foodEmbeddingText(doc);
    const unchanged =
      !FORCE && doc.embeddingText === text && doc.embedding?.length === EMBED_DIMENSIONS;
    if (!unchanged) stale.push({ doc, text });
  }

  console.log(`menu       ${foods.length} items, ${stale.length} need embedding`);
  if (!stale.length || !APPLY) return stale.length;

  const vectors = await embed(stale.map((s) => s.text), "document");
  await Promise.all(
    stale.map(({ doc, text }, i) =>
      foodModel.updateOne(
        { _id: doc._id },
        { $set: { embedding: vectors[i], embeddingText: text, embeddedAt: new Date() } }
      )
    )
  );
  console.log(`           embedded ${stale.length}`);
  return stale.length;
}

async function indexKnowledge() {
  const chunks = loadKnowledgeChunks();
  const existing = await knowledgeModel.find({}).select("+embedding");
  const byKey = new Map(existing.map((d) => [`${d.docId}::${d.heading}`, d]));

  const stale = [];
  for (const chunk of chunks) {
    const prev = byKey.get(`${chunk.docId}::${chunk.heading}`);
    byKey.delete(`${chunk.docId}::${chunk.heading}`);
    const unchanged =
      !FORCE &&
      prev?.contentHash === chunk.contentHash &&
      prev?.embedding?.length === EMBED_DIMENSIONS;
    if (!unchanged) stale.push(chunk);
  }

  const orphans = [...byKey.values()];
  console.log(
    `knowledge  ${chunks.length} chunks, ${stale.length} need embedding` +
      (orphans.length ? `, ${orphans.length} orphaned` : "")
  );
  if (!APPLY) return stale.length;

  if (orphans.length) {
    await knowledgeModel.deleteMany({ _id: { $in: orphans.map((o) => o._id) } });
    console.log(`           removed ${orphans.length} orphaned chunk(s)`);
  }
  if (!stale.length) return 0;

  const vectors = await embed(stale.map((c) => c.embeddingText), "document");
  await Promise.all(
    stale.map((chunk, i) =>
      knowledgeModel.updateOne(
        { docId: chunk.docId, heading: chunk.heading },
        {
          $set: {
            ...chunk,
            embedding: vectors[i],
            embeddedAt: new Date(),
          },
        },
        { upsert: true }
      )
    )
  );
  console.log(`           embedded ${stale.length}`);
  return stale.length;
}

async function main() {
  if (!process.env.MONGO_URL) {
    console.error("MONGO_URL is not set - check backend/.env");
    process.exit(1);
  }
  if (APPLY && !process.env.VOYAGE_API_KEY) {
    console.error("VOYAGE_API_KEY is not set - add it to backend/.env");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URL);
  console.log(
    `connected  ·  ${EMBED_MODEL} @ ${EMBED_DIMENSIONS}d  ·  ` +
      `${APPLY ? (FORCE ? "APPLY (force)" : "APPLY") : "dry run (no API calls)"}\n`
  );

  const pending = (await indexMenu()) + (await indexKnowledge());

  if (!APPLY && pending) {
    console.log(`\nre-run with --apply to embed ${pending} item(s).`);
  } else if (APPLY) {
    console.log("\ndone. confirm both Atlas indexes are Active before querying.");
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
