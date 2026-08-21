/**
 * Splits knowledge-base Markdown into retrievable chunks.
 *
 * Contract (see knowledge/README.md): split on `##` headings, never on a
 * character count. Every `##` section is written to stand alone, so a chunk is
 * always a complete answer to something. Splitting on length would cut answers
 * in half and is the single most common cause of bad retrieval.
 */
import crypto from "crypto";

/** Stable id for a chunk's content — lets re-indexing skip unchanged chunks. */
export const hashChunk = (text) =>
  crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);

/**
 * @param {string} source  raw Markdown
 * @param {string} docId   file name, e.g. "allergens.md"
 * @returns {Array<{docId,docTitle,heading,text,embeddingText,contentHash,words}>}
 */
export function chunkMarkdown(source, docId) {
  const titleMatch = source.match(/^#\s+(.+)$/m);
  const docTitle = titleMatch ? titleMatch[1].trim() : docId.replace(/\.md$/, "");

  // Everything before the first `##` is preamble and belongs to no section.
  const sections = source.split(/^##\s+/m).slice(1);

  return sections.map((section) => {
    const lines = section.split("\n");
    const heading = lines[0].trim();
    const body = lines.slice(1).join("\n").trim();
    const text = `## ${heading}\n\n${body}`;

    // What actually gets embedded. The document title is prepended so a chunk
    // like "Free delivery" still carries the word "delivery charges" from its
    // parent document into the vector.
    const embeddingText = `${docTitle} — ${heading}\n\n${body}`;

    return {
      docId,
      docTitle,
      heading,
      text,
      embeddingText,
      contentHash: hashChunk(embeddingText),
      words: body.split(/\s+/).filter(Boolean).length,
    };
  });
}

/** Retrievable surface for a menu item. Order is stable so hashes are stable. */
export function foodEmbeddingText(food) {
  const parts = [
    food.name,
    food.category,
    food.description,
    food.ingredients?.length ? `Ingredients: ${food.ingredients.join(", ")}` : null,
    food.dietary?.length ? `Suitable for: ${food.dietary.join(", ")}` : null,
    food.allergens?.length ? `Contains: ${food.allergens.join(", ")}` : null,
  ];
  return parts.filter(Boolean).join("\n");
}
