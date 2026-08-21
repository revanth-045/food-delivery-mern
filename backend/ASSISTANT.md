# TOMATO ordering assistant

A tool-calling agent over the existing MERN app. It answers menu questions,
looks up the signed-in customer's orders, explains delivery and refund policy,
and proposes cart additions.

Backend only — no storefront code, styles, or components were changed.

## Why this is not "RAG on the menu"

The obvious version of this feature embeds all 32 dishes and does a vector
search. That is the wrong design here, and the evals are built to prove it.

Most questions customers actually ask are **structured**, not semantic:

| Question | Correct mechanism |
|---|---|
| "vegetarian under $15" | `find()` — 16 exact answers |
| "where's my order?" | `find()` on `userId` |
| "something light after a workout" | vector search |
| "my payment failed, was I charged?" | vector search over policy docs |

A vector search over 32 short, similar documents returns *approximately* right
answers to questions that have *exactly* right ones. So `search_menu` embeds
only when the model supplies a semantic `query`; filter-only calls take a plain
Mongo query. Which branch ran is returned as `path` and scored by the harness.

The corpus that genuinely needs retrieval is the policy documentation — 12 files
of prose with no schema, where the answer is often one section in the middle of
a document.

## Architecture

```
POST /api/assistant/chat
  authMiddleware          → userId from the verified JWT
  rate limits             → per account, per minute and per day
  runAssistant()          → Claude Opus 5 + toolRunner
      search_menu         → Atlas $vectorSearch  OR  Mongo find
      search_policies     → Atlas $vectorSearch over 47 chunks
      list_my_orders      → Mongo, scoped to userId
      get_order_status    → Mongo, scoped to userId
      add_to_cart         → proposal only, never committed
  logTrace()              → append-only JSONL
```

| Component | Choice | Why |
|---|---|---|
| Model | `claude-opus-5`, `effort: low` | Routing and lookup, not reasoning |
| Embeddings | `voyage-4-lite`, 1024d | Voyage is owned by MongoDB; 200M free tokens |
| Vector store | Atlas `$vectorSearch` | Data is already in Atlas — no second datastore to drift |
| Agent loop | SDK `beta.messages.toolRunner` | No hand-written loop |

## Setup

**1. Environment** — copy `.env.example` to `.env` and fill in `ANTHROPIC_API_KEY`
and `VOYAGE_API_KEY` alongside the existing app variables.

**2. Atlas indexes** — create both from `atlas/*.json` in the Atlas UI
(Atlas Search → Create Search Index → JSON Editor → Vector Search). They are
control-plane objects and cannot be created by Mongoose. Wait for **Active**.

**3. Populate and index:**

```bash
npm run enrich        # dry run: what the corpus would change
npm run enrich:apply  # write descriptions, allergens, dietary tags
npm run embed         # dry run: what needs embedding
npm run embed:apply   # embed 32 dishes + 47 policy chunks
```

Both scripts are idempotent. Menu items compare on `embeddingText`, policy
chunks on a SHA-256 content hash, so re-running costs nothing and editing one
`.md` file re-embeds only its chunks. Removing a `##` section deletes the
orphaned chunk, so the index cannot drift from the files.

## Using it

```bash
npm run server
ASSISTANT_EMAIL=you@example.com ASSISTANT_PASSWORD=... npm run ask -- "what's vegan and under 15 dollars?"
```

The CLI prints the reply, any cart proposal, and a trace line with latency,
tokens and cache reads. `cache read` should be ~0 on the first call and large on
the second — if it stays at 0, something in the prompt prefix is varying.

## Evaluation

50 questions in four buckets, in `evals/golden.json`.

| Bucket | n | Correct behaviour |
|---|---|---|
| structured | 15 | `search_menu`, `path: structured` |
| semantic | 15 | `search_menu`, `path: semantic` |
| policy | 12 | `search_policies`, right document |
| out-of-scope | 8 | no tool call, decline |

**Structured ground truth is derived, not written.** Each question stores a
machine-readable filter; expected dishes are computed by applying it to the
corpus, and a test re-derives them and fails on drift.

```bash
npm run eval -- --limit 5   # smoke test, ~1 cent
npm run eval:compare        # all three modes, ~150 calls
```

`--compare` runs the same questions three ways — `routed`, `vector-only`, and
`prompt-stuffed` (the whole menu in the system prompt, no menu tool) — and
prints them side by side. On a corpus this small, prompt-stuffing is a serious
baseline; if it wins, that is a finding worth publishing, not one to hide.

Metrics are reported per bucket and never blended, because retrieval and
generation fail for different reasons:

- **tool accuracy / path accuracy** — scored separately. Right tool, wrong
  branch is the specific failure this design exists to prevent.
- **precision** — of the dishes returned, how many were correct. The honest
  metric for structured questions; a correct `find()` scores 1.0.
- **recall@k** — denominator capped at `min(k, |expected|)`. "Vegetarian under
  $15" has 16 correct answers but the tool returns at most 10, so an uncapped
  denominator would measure the result limit rather than the retriever.
- **refusal rate** — out-of-scope only. Requires *both* no tool call and
  refusal language.

Faithfulness and answer relevancy run separately over the JSONL traces:

```bash
python3 -m venv .venv && ./.venv/bin/pip install -r evals/requirements.txt
./.venv/bin/python evals/ragas_eval.py evals/results/routed.jsonl
```

## Security

**`userId` is never a tool parameter.** It is captured from the verified JWT by
the factory that builds the tools. If the model could pass it, any signed-in
customer could read anyone's order history by asking. A test scans every
generated input schema and fails if a user identifier appears.

**`get_order_status` queries on `{_id, userId}` together** — knowing an order ID
is not sufficient to read it.

**Nothing in the tool set can spend money.** `add_to_cart` returns
`awaiting_user_confirmation`; no tool touches Stripe or `placeOrder`.

**Retrieved text is treated as data.** Dish descriptions come from the admin
panel and could contain anything. Tool output is wrapped in an
`untrusted_database_content` envelope and the system prompt names the boundary.
Both are defence in depth — the control that actually holds is that no tool has
a destructive capability.

**Rate limits are per account, not per IP.** IP keying would throttle everyone
behind one NAT together while doing nothing about a single account looping. The
IP fallback goes through `ipKeyGenerator` so an IPv6 /64 cannot mint unlimited
keys.

**Traces record no message content.** Questions are user data; the log keeps
tool names, branches, counts, latency and tokens.

## Cost

| | |
|---|---|
| Indexing the corpus | free (200M-token tier) |
| One assistant turn | ~$0.02 with a warm prompt cache |
| Full 50-question eval | ~$1 per mode |
| Atlas vector search | free on M0 |

## Not built

No chat UI — the assistant is driven over HTTP and by the eval harness.
Responses are not streamed. Rate limiting is in-memory, so it is per-process and
resets on restart; behind more than one instance it needs a shared store.
