import rateLimit, { ipKeyGenerator, MINUTE, DAY } from "express-rate-limit";

/**
 * Key on the authenticated userId. Every request here has already passed
 * authMiddleware, so userId is normally present; the IP fallback exists only
 * for defence in depth if this is ever mounted without auth in front.
 *
 * The fallback must go through ipKeyGenerator: a raw IPv6 address is
 * per-device, so anyone with a /64 could mint unlimited keys and walk straight
 * past the limit. The helper normalises to the subnet.
 */
const byUser = (req) => req.body?.userId || `ip:${ipKeyGenerator(req.ip)}`;

const deny = (message) => (req, res) =>
  res.status(429).json({ success: false, message });

/**
 * Per-minute burst limit. Without it one signed-in customer can spend the whole
 * API budget in a loop.
 */
export const assistantRateLimit = rateLimit({
  windowMs: MINUTE,
  limit: Number(process.env.ASSISTANT_RATE_LIMIT || 15),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: byUser,
  handler: deny("You're sending messages very quickly - give it a moment."),
});

/**
 * Daily ceiling, because 15/minute still allows ~21,600 calls a day. A slow
 * persistent loop stays under the burst limit indefinitely.
 */
export const assistantDailyLimit = rateLimit({
  windowMs: DAY,
  limit: Number(process.env.ASSISTANT_DAILY_LIMIT || 200),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: byUser,
  handler: deny("You've reached today's assistant limit."),
});
