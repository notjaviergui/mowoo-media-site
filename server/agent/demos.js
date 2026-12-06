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

// The demo agent shows a real follow-up text. The server writes it, so names, prices and links are exact.
export const sendDemoTextTool = {
  type: "function",
  name: "send_demo_text",
  description:
    "Text the person a sample follow-up from the business: a confirmation of what they just booked or ordered, or a payment link for it. At most two per demo.",
  parameters: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["confirmation", "payment_link"] },
      details: {
        type: "string",
        description: "What was booked or ordered, in a few words, e.g. 'Table for 2, Saturday at 7pm' or '2 lattes for pickup at 9am'.",
      },
      item: { type: "string", description: "For a payment link: what they're paying for, e.g. 'Pastrami sandwich'. Empty for a confirmation." },
      unit_price: {
        type: "number",
        description: "For a payment link: the item's price in dollars exactly as stated in the facts, or 0 if no price is stated.",
      },
      quantity: { type: "integer", description: "How many, 1 if unsure." },
    },
    required: ["kind", "details", "item", "unit_price", "quantity"],
    additionalProperties: false,
  },
};

export const MAX_DEMO_TEXTS = 2;

const dollars = (cents) => `$${(cents / 100).toFixed(2)}`;

// Prices the website states (in cents), so a payment link never carries a made-up price.
export function statedPrices(brief) {
  const text = [brief.summary, ...brief.offerings, ...brief.policies, ...brief.faqs.flatMap((faq) => [faq.q, faq.a])].join(" ");
  const cents = new Set();
  for (const [, amount] of text.matchAll(/\$\s?(\d{1,5}(?:\.\d{2})?)\b/g)) cents.add(Math.round(Number(amount) * 100));
  return cents;
}

// A stated price times the quantity; otherwise a clearly labeled $1 sample deposit.
export function demoCharge(brief, { unit_price: unitPrice, quantity }) {
  const unit = Math.round(Number(unitPrice) * 100);
  const count = Math.min(10, Math.max(1, Number.parseInt(quantity, 10) || 1));
  if (unit >= 50 && statedPrices(brief).has(unit)) {
    const cents = Math.min(unit * count, 100_000);
    return { cents, label: dollars(cents), sample: false };
  }
  return { cents: 100, label: "$1.00 sample deposit", sample: true };
}

const clip = (text, max) => String(text ?? "").replace(/\s+/g, " ").trim().replace(/[.!\s]+$/, "").slice(0, max);

// Every demo text says it comes from a Moowo demo, so nobody mistakes it for the business itself.
export const demoTextBodies = {
  confirmation: (brief, { details }) =>
    `Moowo demo · ${brief.businessName}: ${clip(details, 160) || "You're all set"}. Sample confirmation, nothing was really booked.`,
  payment_link: (brief, { item, details }, charge, url) =>
    `Moowo demo · ${brief.businessName}: pay for ${clip(item, 80) || clip(details, 80) || "your order"} (${charge.label}) here: ${url} Test checkout, no real charge.`,
};

// Builds the text for send_demo_text, making a payment link first when one is asked for.
// Returns { ok: true, body, linkId? } or { ok: false, reason }.
export async function makeDemoText(brief, args, payments) {
  const kind = args?.kind === "payment_link" ? "payment_link" : "confirmation";
  if (kind === "confirmation") return { ok: true, body: demoTextBodies.confirmation(brief, args ?? {}) };
  if (!payments?.available) {
    return { ok: false, reason: "Payment links aren't set up for demos. Offer to text a confirmation instead." };
  }
  const charge = demoCharge(brief, args);
  const name = `${clip(args.item, 80) || "Order"} – ${brief.businessName} (Moowo demo)`;
  try {
    const link = await payments.create({ name, amountCents: charge.cents });
    return { ok: true, body: demoTextBodies.payment_link(brief, args, charge, link.url), linkId: link.id, charge: charge.label };
  } catch {
    return { ok: false, reason: "The payment link couldn't be created. Offer to text a confirmation instead." };
  }
}

// Business demos live only in memory and are deleted 30 minutes after they're created: the
// website, its brief and everything said during the demo. Nothing is written to disk.
// onExpire(number, demo) runs when a demo is deleted at its time limit; onRemove(demo) whenever
// one is deleted (time limit, STOP, or replaced by a new demo).
export function createDemoStore({
  ttlMs = 30 * 60 * 1000,
  now = Date.now,
  sweepMs = 60_000,
  timers = globalThis,
  onExpire = () => {},
  onRemove = () => {},
} = {}) {
  const demos = new Map();
  const removed = (demo) => {
    try {
      if (demo) onRemove(demo);
    } catch {}
  };
  const expire = (number, demo) => {
    demos.delete(number);
    try {
      onExpire(number, demo);
    } catch {}
    removed(demo);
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
      const record = { ...demo, active: true, turns: [], texts: 0, linkIds: [], startedAt: now(), expiresAt: now() + ttlMs };
      const previous = demos.get(number);
      demos.set(number, record);
      if (previous) removed(previous);
      return record;
    },
    resume(number) {
      const demo = live(number);
      if (demo) Object.assign(demo, { active: true, turns: [], texts: 0 });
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
    delete(number) {
      const demo = demos.get(number);
      demos.delete(number);
      removed(demo);
    },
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
