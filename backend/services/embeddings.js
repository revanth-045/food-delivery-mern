/**
 * Voyage AI embeddings client (Voyage is owned by MongoDB, which is why it
 * pairs cleanly with Atlas Vector Search).
 *
 * No SDK and no new npm dependency - Node 18+ ships global fetch.
 */
const API_URL = "https://api.voyageai.com/v1/embeddings";

export const EMBED_MODEL = "voyage-4-lite";
export const EMBED_DIMENSIONS = 1024;
const MAX_BATCH = 128;
const MAX_RETRIES = 4;

/**
 * `input_type` is asymmetric on purpose: index with "document", search with
 * "query". Using the same value for both measurably degrades recall, and it is
 * the easiest thing in this file to get quietly wrong.
 */
export function buildRequest(texts, inputType) {
  if (!Array.isArray(texts) || texts.length === 0) {
    throw new Error("embed() needs a non-empty array of strings");
  }
  if (texts.length > MAX_BATCH) {
    throw new Error(`batch of ${texts.length} exceeds MAX_BATCH ${MAX_BATCH}`);
  }
  if (inputType !== "document" && inputType !== "query") {
    throw new Error(`input_type must be "document" or "query", got ${inputType}`);
  }
  if (texts.some((t) => typeof t !== "string" || !t.trim())) {
    throw new Error("every input must be a non-empty string");
  }
  return {
    model: EMBED_MODEL,
    input: texts,
    input_type: inputType,
    output_dimension: EMBED_DIMENSIONS,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function callVoyage(body, attempt = 0) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.VOYAGE_API_KEY}`,
    },
    body: JSON.stringify(body),
  });

  if (res.ok) return res.json();

  const retryable = res.status === 429 || res.status >= 500;
  if (retryable && attempt < MAX_RETRIES) {
    const wait = Math.min(2 ** attempt * 1000, 8000);
    console.warn(`  voyage ${res.status}, retrying in ${wait}ms`);
    await sleep(wait);
    return callVoyage(body, attempt + 1);
  }
  throw new Error(`Voyage ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/**
 * @param {string|string[]} texts
 * @param {"document"|"query"} inputType
 * @returns {Promise<number[][]>} one vector per input, in input order
 */
export async function embed(texts, inputType = "document") {
  if (!process.env.VOYAGE_API_KEY) {
    throw new Error("VOYAGE_API_KEY is not set - add it to backend/.env");
  }
  const list = Array.isArray(texts) ? texts : [texts];
  const out = [];

  for (let i = 0; i < list.length; i += MAX_BATCH) {
    const batch = list.slice(i, i + MAX_BATCH);
    const json = await callVoyage(buildRequest(batch, inputType));

    // Voyage returns objects carrying their own index; never trust array order.
    const vectors = json.data
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding);

    if (vectors.length !== batch.length) {
      throw new Error(`asked for ${batch.length} vectors, got ${vectors.length}`);
    }
    for (const v of vectors) {
      if (v.length !== EMBED_DIMENSIONS) {
        throw new Error(`expected ${EMBED_DIMENSIONS} dims, got ${v.length}`);
      }
    }
    out.push(...vectors);
  }
  return out;
}

export async function embedQuery(text) {
  const [vector] = await embed([text], "query");
  return vector;
}
