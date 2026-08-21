/**
 * Drive the assistant from the terminal - the replacement for a chat UI.
 *
 *   npm run ask -- "what's vegan and under $15?"
 *   npm run ask -- "where is my order?"
 *
 * Needs the backend running (npm run server) and credentials for a real
 * account, since /api/assistant/chat is behind authMiddleware:
 *
 *   ASSISTANT_EMAIL=you@example.com ASSISTANT_PASSWORD=... npm run ask -- "..."
 *
 * Multi-turn: pass --history '[{"role":"user","content":"..."}, ...]'
 */
import "dotenv/config";

const BASE = process.env.API_URL || "http://localhost:4000";
const EMAIL = process.env.ASSISTANT_EMAIL;
const PASSWORD = process.env.ASSISTANT_PASSWORD;

const args = process.argv.slice(2);
const histIdx = args.indexOf("--history");
const history = histIdx === -1 ? [] : JSON.parse(args[histIdx + 1]);
const question = (histIdx === -1 ? args : args.slice(0, histIdx)).join(" ").trim();

if (!question) {
  console.error('usage: npm run ask -- "your question"');
  process.exit(1);
}
if (!EMAIL || !PASSWORD) {
  console.error("set ASSISTANT_EMAIL and ASSISTANT_PASSWORD (a real account on this app)");
  process.exit(1);
}

async function login() {
  const res = await fetch(`${BASE}/api/user/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(`login failed: ${json.message}`);
  return json.token;
}

async function main() {
  const token = await login();
  const messages = [...history, { role: "user", content: question }];

  const started = Date.now();
  const res = await fetch(`${BASE}/api/assistant/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", token },
    body: JSON.stringify({ messages }),
  });
  const json = await res.json();

  if (!json.success) {
    console.error(`\n  error ${res.status}: ${json.message}\n`);
    process.exit(1);
  }

  console.log(`\n${json.reply}\n`);

  if (json.cartProposal) {
    const { quantity, name, price } = json.cartProposal;
    console.log(`  cart proposal: ${quantity} x ${name} ($${price}) - awaiting confirmation`);
  }

  const t = json.trace || {};
  const u = t.usage || {};
  console.log(
    `  ${t.stopReason} · ${t.latencyMs ?? Date.now() - started}ms · ` +
      `in ${u.input_tokens ?? "?"} / out ${u.output_tokens ?? "?"} · ` +
      `cache read ${u.cache_read_input_tokens ?? 0}\n`
  );
}

main().catch((e) => {
  console.error(`\n  ${e.message}\n`);
  process.exit(1);
});
