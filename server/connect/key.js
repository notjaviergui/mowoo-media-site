import { createHash, timingSafeEqual } from "node:crypto";
import { createRateLimiter } from "../agent/limits.js";

const HOUR = 60 * 60 * 1000;

const digest = (value) => createHash("sha256").update(String(value)).digest();
export const keyMatches = (given, expected) => Boolean(given && expected) && timingSafeEqual(digest(given), digest(expected));

// The Mac app sends STUDIO_CONNECT_KEY as "Authorization: Bearer <key>" (or X-Studio-Key).
export function createKeyCheck({ config, notSetUp, now = Date.now }) {
  const failedKeys = createRateLimiter({ limit: 20, windowMs: HOUR, now });
  return (req, res, next) => {
    if (!config.studioConnectKey) return res.status(503).json({ error: notSetUp });
    if (!failedKeys.has(req.ip)) return res.status(429).json({ error: "Too many wrong keys. Try again later." });
    const auth = req.get("authorization") ?? "";
    const given = auth.startsWith("Bearer ") ? auth.slice(7).trim() : req.get("x-studio-key");
    if (!keyMatches(given, config.studioConnectKey)) {
      failedKeys.take(req.ip);
      return res.status(401).json({ error: "Wrong or missing key." });
    }
    next();
  };
}
