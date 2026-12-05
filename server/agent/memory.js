// Short-lived, in-memory conversation history per phone number, shared by calls and texts
// so Mia can pick up a call by text (and the reverse). Nothing is written to disk; a restart
// clears it.
export function createThreadStore({
  ttlMs = 24 * 60 * 60 * 1000,
  maxTurns = 30,
  maxThreads = 2000,
  now = Date.now,
} = {}) {
  const threads = new Map();

  const live = (key) => {
    const thread = threads.get(key);
    if (!thread) return null;
    if (now() - thread.updatedAt > ttlMs) {
      threads.delete(key);
      return null;
    }
    return thread;
  };

  return {
    get(key) {
      return live(key)?.turns.slice() ?? [];
    },
    add(key, role, text, channel) {
      const clean = String(text ?? "").trim();
      if (!key || !clean) return;
      const thread = live(key) ?? { turns: [], updatedAt: 0 };
      thread.turns.push({ role, text: clean.slice(0, 1200), channel, at: now() });
      if (thread.turns.length > maxTurns) thread.turns.splice(0, thread.turns.length - maxTurns);
      thread.updatedAt = now();
      threads.delete(key); // Re-insert so Map order tracks recency.
      threads.set(key, thread);
      while (threads.size > maxThreads) threads.delete(threads.keys().next().value);
    },
    clear(key) {
      threads.delete(key);
    },
    get size() {
      return threads.size;
    },
  };
}
