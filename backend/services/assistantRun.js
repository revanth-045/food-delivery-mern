import Anthropic from "@anthropic-ai/sdk";
import { buildTools } from "./assistantTools.js";
import { SYSTEM_PROMPT } from "./assistantPrompt.js";
import foodModel from "../models/foodModel.js";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY

export const MODEL = "claude-opus-5";

/**
 * Three configurations of the same agent. The eval harness runs all three over
 * the same golden set; the comparison is the point of the project.
 *
 *  routed         - the real design: search_menu embeds only when given a query
 *  vector-only    - every menu lookup forced through $vectorSearch
 *  prompt-stuffed - no menu tools at all; the whole menu in the system prompt
 */
export const MODES = ["routed", "vector-only", "prompt-stuffed"];

async function menuAsText() {
  const foods = await foodModel.find({}).lean();
  return foods
    .map(
      (f) =>
        `- ${f.name} ($${f.price}, ${f.category}) — ${f.description} ` +
        `[dietary: ${f.dietary?.join("/") || "none"}; ` +
        `allergens: ${f.allergens?.join("/") || "none"}; spice ${f.spiceLevel ?? 0}]`
    )
    .join("\n");
}

/**
 * Run one turn of the assistant.
 *
 * @param {object}   opts
 * @param {string}   opts.userId    from the verified JWT - never from the model
 * @param {Array}    opts.messages  the transcript
 * @param {string}   [opts.mode]    one of MODES
 * @returns {Promise<{reply,cartProposal,toolCalls,stopReason,usage,latencyMs}>}
 */
export async function runAssistant({ userId, messages, mode = "routed" }) {
  if (!MODES.includes(mode)) throw new Error(`unknown mode: ${mode}`);

  let cartProposal = null;
  const toolCalls = [];

  let tools = buildTools(userId, {
    onCartProposal: (p) => { cartProposal = p; },
  });

  // Wrap each run() so every call is recorded for the eval harness. The trace
  // is what turns "the answer looked wrong" into a specific failing stage.
  tools = tools.map((tool) => ({
    ...tool,
    run: async (input) => {
      const startedAt = Date.now();
      const raw = await tool.run(
        mode === "vector-only" && tool.name === "search_menu"
          ? { ...input, query: input.query || "menu items matching the request" }
          : input
      );
      let parsed;
      try { parsed = JSON.parse(raw); } catch { parsed = null; }
      toolCalls.push({
        name: tool.name,
        input,
        path: parsed?.path ?? null,
        resultNames: (parsed?.results || []).map((r) => r.name).filter(Boolean),
        resultHeadings: (parsed?.results || []).map((r) => r.heading).filter(Boolean),
        resultDocs: (parsed?.results || []).map((r) => r.docId).filter(Boolean),
        grounded: parsed?.grounded ?? null,
        ms: Date.now() - startedAt,
      });
      // Defence in depth against prompt injection. Dish descriptions and policy
      // docs are written by staff through the admin panel and could contain
      // anything, including text addressed to the model. The envelope makes the
      // trust boundary explicit; the system prompt names it; and crucially no
      // tool can take a destructive action, which is the control that actually
      // holds if the other two are talked past.
      return `<tool_result source="untrusted_database_content">\n${raw}\n</tool_result>`;
    },
  }));

  let system = SYSTEM_PROMPT;
  if (mode === "prompt-stuffed") {
    tools = tools.filter((t) => t.name !== "search_menu");
    system = `${SYSTEM_PROMPT}\n\n## The full menu\n\n${await menuAsText()}`;
  }

  const started = Date.now();
  const final = await client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    tools,
    messages,
  });

  return {
    reply: final.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim(),
    cartProposal,
    toolCalls,
    stopReason: final.stop_reason,
    usage: final.usage,
    latencyMs: Date.now() - started,
  };
}
