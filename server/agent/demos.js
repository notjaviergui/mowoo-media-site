import { CrawlError, crawlSite, normalizeWebsite } from "./crawl.js";
import { createRateLimiter, takeAll } from "./limits.js";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

// Tool definitions shared by texts (Responses function calling) and calls (GPT-Live delegation).
export const startDemoTool = {
  type: "function",
  name: "start_business_demo",
  description:
    "Build a short test agent for the person's own business from its public website, then switch them to it. Use only after they agreed to try it and gave (and on calls confirmed) their website.",
  parameters: {
    type: "object",
    properties: {
      website: { type: "string", description: "The business website as a domain or URL, e.g. joescoffee.com. Empty if they have none." },
      details: {
        type: "string",
        description: "What they said about the business (what they sell, where, hours). Empty unless they described it.",
      },
    },
    required: ["website", "details"],
    additionalProperties: false,
  },
};

export const endDemoTool = {
  type: "function",
  name: "end_demo",
  description: "End the business demo and hand the person back to Mia, Moowo's assistant.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};

// Business demos live only in memory and are deleted 30 minutes after they're created: the
// website, its brief and everything said during the demo. Nothing is written to disk.
// onExpire(number, demo) runs when a demo is deleted at its time limit.
export function createDemoStore({
  ttlMs = 30 * 60 * 1000,
  now = Date.now,
  sweepMs = 60_000,
  timers = globalThis,
  onExpire = () => {},
} = {}) {
  const demos = new Map();
  const expire = (number, demo) => {
    demos.delete(number);
    try {
      onExpire(number, demo);
    } catch {}
  };
  const sweep = () => {
    for (const [number, demo] of demos) if (demo.expiresAt <= now()) expire(number, demo);
  };
  const timer = sweepMs ? timers.setInterval(sweep, sweepMs) : null;
  timer?.unref?.();

  const live = (number) => {
    const demo = demos.get(number);
    if (demo && demo.expiresAt <= now()) {
      expire(number, demo);
      return null;
    }
    return demo ?? null;
  };

  return {
    get: live,
    active: (number) => (live(number)?.active ? live(number) : null),
    put(number, demo) {
      const record = { ...demo, active: true, turns: [], startedAt: now(), expiresAt: now() + ttlMs };
      demos.set(number, record);
      return record;
    },
    resume(number) {
      const demo = live(number);
      if (demo) Object.assign(demo, { active: true, turns: [] });
      return demo;
    },
    addTurn(number, role, text) {
      const demo = live(number);
      if (demo && text?.trim()) demo.turns.push({ role, text: text.trim().slice(0, 1200) });
      if (demo && demo.turns.length > 40) demo.turns.splice(0, demo.turns.length - 40);
    },
    end(number) {
      const demo = live(number);
      if (demo) demo.active = false;
      return demo;
    },
    delete: (number) => demos.delete(number),
    sweep,
    stop: () => timer && timers.clearInterval(timer),
    get size() {
      return demos.size;
    },
  };
}

export const hostOf = (website) => {
  try {
    return normalizeWebsite(website).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};

const friendly = {
  busy: "I'm still putting the last one together.",
  limit: "You've tried a few demos today already. Book a call and the team can show you more.",
  capacity: "The demo builder is fully booked right now. Book a call and the team can show you one.",
  declined: "I can't build a demo for that website, sorry.",
  thin: "I couldn't find much about the business online.",
  missing: "I need their website, or a few details about the business, to build the demo.",
};

// Crawl failures where the caller's own description can stand in for the website.
const NO_FALLBACK = new Set(["blocked", "invalid_url"]);

// Runs the crawl → moderation → brief pipeline for one person and stores the result.
export function createDemoService({
  config,
  store,
  makeBrief,
  crawl = crawlSite,
  log = console,
  perNumber = createRateLimiter({ limit: config.demosPerNumberPerDay, windowMs: DAY }),
  perHour = createRateLimiter({ limit: config.demosPerHour, windowMs: HOUR }),
  perDay = createRateLimiter({ limit: config.demosPerDay, windowMs: DAY }),
}) {
  const preparing = new Set();

  return {
    store,
    // Returns { ok: true, demo, reused } or { ok: false, code, reason, thin? }. Never throws.
    async start({ number, website = "", details = "", channel }) {
      website = String(website ?? "").trim();
      details = String(details ?? "").trim().slice(0, 2000);
      if (preparing.has(number)) return { ok: false, code: "busy", reason: friendly.busy };
      const requested = website ? hostOf(website) : null;
      // Same site again within 30 minutes (or "try it again"): reuse it, no new crawl.
      const existing = store.get(number);
      if (existing && !details && (!website || [existing.website, existing.requested].includes(requested))) {
        return { ok: true, demo: store.resume(number), reused: true };
      }
      if (!requested && !details) {
        return website
          ? { ok: false, code: "invalid_url", reason: "That doesn't look like a website address." }
          : { ok: false, code: "missing", thin: true, reason: friendly.missing };
      }
      // Site-wide caps first, so a full day doesn't use up this person's own allowance.
      if (!perHour.has("all") || !perDay.has("all")) {
        log.warn?.("[demo] site-wide demo limit reached");
        return { ok: false, code: "capacity", reason: friendly.capacity };
      }
      if (!takeAll([[perNumber, number], [perHour, "all"], [perDay, "all"]])) {
        return { ok: false, code: "limit", reason: friendly.limit };
      }

      preparing.add(number);
      const startedAt = Date.now();
      try {
        let crawled = null;
        if (requested) {
          try {
            crawled = await crawl(website);
          } catch (error) {
            if (!(error instanceof CrawlError)) throw error;
            log.info?.(`[demo] crawl of ${requested} failed: ${error.code}`);
            // A refused address never falls back. Any other unreadable site goes on without a crawl:
            // the brief maker searches the domain, or the person describes the business (thin).
            if (NO_FALLBACK.has(error.code)) return { ok: false, code: error.code, reason: error.message };
          }
        }
        const result = await makeBrief({ crawl: crawled, details, website: requested });
        if (result.thin) return { ok: false, code: "thin", thin: true, reason: friendly.thin };
        if (result.declined) return { ok: false, code: "declined", reason: friendly.declined };
        const demo = store.put(number, {
          website: crawled?.host ?? requested ?? "their business",
          requested,
          brief: result.brief,
          channel,
        });
        log.info?.(`[demo] ready for ${crawled?.host ?? requested ?? "details"} from ${result.source ?? "website"} in ${Date.now() - startedAt}ms`);
        return { ok: true, demo };
      } catch (error) {
        log.error?.(`[demo] failed: ${error.message}`);
        return { ok: false, code: "error", reason: "Something went wrong setting up the demo." };
      } finally {
        preparing.delete(number);
      }
    },
  };
}
