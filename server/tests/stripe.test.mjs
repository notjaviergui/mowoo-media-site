import test from "node:test";
import assert from "node:assert/strict";
import { createPaymentLinks, isTestKey, STRIPE_VERSION } from "../agent/stripe.js";
import { createDemoStore, demoCharge, makeDemoText, statedPrices } from "../agent/demos.js";
import { quietLog, sampleBrief, testConfig } from "./helpers.mjs";

function stripe(responses = []) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init, params: Object.fromEntries(new URLSearchParams(init.body)) });
    const { status = 200, body } = responses.shift() ?? {};
    return { ok: status < 300, status, json: async () => body };
  };
  return { fetchImpl, requests };
}
const links = (env, api, log = quietLog) => createPaymentLinks(testConfig(env), { fetchImpl: api.fetchImpl, log });

test("only Stripe test-mode keys are used, so a demo can never charge anyone", () => {
  assert.ok(isTestKey("sk_test_abc123"));
  assert.ok(isTestKey("rk_test_abc123"));
  assert.ok(!isTestKey("sk_live_abc123"));
  assert.ok(!isTestKey("rk_live_abc123"));
  assert.ok(!isTestKey(""));
  const warnings = [];
  const live = links({ STRIPE_SECRET_KEY: "sk_live_abc123" }, stripe(), { warn: (line) => warnings.push(line) });
  assert.equal(live.available, false);
  assert.match(warnings[0], /isn't a test-mode key/);
  assert.equal(links({}, stripe()).available, false, "no key, no payment links");
});

test("a payment link is one form-encoded request with an inline price, and only the item and amount", async () => {
  const api = stripe([{ body: { id: "plink_1", url: "https://buy.stripe.com/test_abc", livemode: false } }]);
  const payments = links({ STRIPE_SECRET_KEY: "sk_test_abc123" }, api);
  assert.deepEqual(await payments.create({ name: "Latte – Joe's Coffee (Moowo demo)", amountCents: 1000 }), {
    id: "plink_1",
    url: "https://buy.stripe.com/test_abc",
  });
  const [{ url, init, params }] = api.requests;
  assert.equal(url, "https://api.stripe.com/v1/payment_links");
  assert.equal(init.headers.Authorization, "Bearer sk_test_abc123");
  assert.equal(init.headers["Stripe-Version"], STRIPE_VERSION);
  assert.equal(init.headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.deepEqual(params, {
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": "1000",
    "line_items[0][price_data][product_data][name]": "Latte – Joe's Coffee (Moowo demo)",
    "line_items[0][quantity]": "1",
    "metadata[source]": "moowo_demo",
  });
});

test("Stripe errors, and anything that looks like a live link, are failures", async () => {
  const failing = links({ STRIPE_SECRET_KEY: "sk_test_abc123" }, stripe([{ status: 400, body: { error: { code: "parameter_invalid" } } }]));
  await assert.rejects(failing.create({ name: "x", amountCents: 100 }), /stripe_400_parameter_invalid/);
  const live = links({ STRIPE_SECRET_KEY: "sk_test_abc123" }, stripe([{ body: { id: "plink_1", url: "https://buy.stripe.com/x", livemode: true } }]));
  await assert.rejects(live.create({ name: "x", amountCents: 100 }), /stripe_unexpected_link/);
  await assert.rejects(links({}, stripe()).create({ name: "x", amountCents: 100 }), /stripe_unavailable/);
});

test("deactivating a demo's link turns it off", async () => {
  const api = stripe([{ body: { id: "plink_1", active: false } }]);
  await links({ STRIPE_SECRET_KEY: "rk_test_abc123" }, api).deactivate("plink_1");
  assert.equal(api.requests[0].url, "https://api.stripe.com/v1/payment_links/plink_1");
  assert.deepEqual(api.requests[0].params, { active: "false" });
});

test("payment links use a price the website states, or a labeled $1 sample deposit", () => {
  const brief = sampleBrief({ faqs: [{ q: "Cake?", a: "Birthday cakes from $45.50" }] });
  assert.deepEqual([...statedPrices(brief)].sort((a, b) => a - b), [400, 500, 4550]);
  assert.deepEqual(demoCharge(brief, { unit_price: 5, quantity: 2 }), { cents: 1000, label: "$10.00", sample: false });
  assert.deepEqual(demoCharge(brief, { unit_price: 45.5, quantity: 1 }), { cents: 4550, label: "$45.50", sample: false });
  assert.deepEqual(demoCharge(brief, { unit_price: 7, quantity: 1 }), { cents: 100, label: "$1.00 sample deposit", sample: true });
  assert.deepEqual(demoCharge(brief, { unit_price: 0, quantity: 3 }), { cents: 100, label: "$1.00 sample deposit", sample: true });
  assert.equal(demoCharge(brief, { unit_price: 5, quantity: 99 }).cents, 5000, "at most ten");
});

test("demo texts are written by the server and say they're a Moowo demo", async () => {
  const brief = sampleBrief();
  assert.deepEqual(await makeDemoText(brief, { kind: "confirmation", details: "Pickup at 9am for 2 lattes!" }, null), {
    ok: true,
    body: "Moowo demo · Joe's Coffee: Pickup at 9am for 2 lattes. Sample confirmation, nothing was really booked.",
  });
  const none = await makeDemoText(brief, { kind: "payment_link", item: "Latte", unit_price: 5, quantity: 1 }, { available: false });
  assert.equal(none.ok, false);
  assert.match(none.reason, /Offer to text a confirmation instead/);
  const broken = await makeDemoText(brief, { kind: "payment_link", item: "Latte", unit_price: 5, quantity: 1 }, {
    available: true,
    create: async () => {
      throw new Error("stripe_500_api_error");
    },
  });
  assert.equal(broken.ok, false);
});

test("deleting a demo (expiry, STOP, or a new demo) hands its links over to be turned off", () => {
  let clock = 0;
  const removed = [];
  const store = createDemoStore({ sweepMs: 0, ttlMs: 10, now: () => clock, onRemove: (demo) => removed.push(demo.linkIds) });
  store.put("+1", { website: "a.com", brief: sampleBrief() }).linkIds.push("plink_a");
  store.put("+1", { website: "b.com", brief: sampleBrief() }).linkIds.push("plink_b");
  store.put("+2", { website: "c.com", brief: sampleBrief() }).linkIds.push("plink_c");
  store.delete("+2");
  clock = 20;
  store.sweep();
  assert.deepEqual(removed, [["plink_a"], ["plink_c"], ["plink_b"]]);
});
