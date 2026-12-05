// Sliding-window limiter keyed by caller, number, or IP. In-memory: fine for one instance.
export function createRateLimiter({ limit, windowMs, now = Date.now }) {
  const hits = new Map();
  const count = (key) => (hits.get(key) ?? []).filter((time) => time > now() - windowMs).length;
  return {
    // True if take(key) would succeed; records nothing.
    has: (key) => count(key) < limit,
    take(key) {
      const cutoff = now() - windowMs;
      const recent = (hits.get(key) ?? []).filter((time) => time > cutoff);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now());
      hits.set(key, recent);
      if (hits.size > 5000) {
        for (const [name, times] of hits) if (!times.some((time) => time > cutoff)) hits.delete(name);
      }
      return true;
    },
  };
}

// Caps how many voice sessions (phone + browser) run at once.
export function createSlots(max) {
  let used = 0;
  return {
    acquire() {
      if (used >= max) return null;
      used += 1;
      let released = false;
      return () => {
        if (!released) used -= 1;
        released = true;
      };
    },
    get used() {
      return used;
    },
  };
}

// Takes from every [limiter, key] pair, or from none if any is used up.
export function takeAll(pairs) {
  if (!pairs.every(([limiter, key]) => limiter.has(key))) return false;
  for (const [limiter, key] of pairs) limiter.take(key);
  return true;
}
