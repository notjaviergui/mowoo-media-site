// Payment links for business demos, made with Stripe in test mode: the caller sees a real checkout
// page, but no money can move. Live keys are refused, so a demo can never charge anyone.

const API = "https://api.stripe.com/v1";
// Payment Links accept inline prices (price_data) from this API version on.
export const STRIPE_VERSION = "2025-07-30.basil";
const TEST_KEY = /^(sk|rk)_test_[A-Za-z0-9]+$/;

export const isTestKey = (key) => TEST_KEY.test(key ?? "");

export function createPaymentLinks(config, { fetchImpl = fetch, log = console } = {}) {
  const key = config.stripeKey;
  const available = isTestKey(key);
  if (key && !available) {
    log.warn?.("[stripe] STRIPE_SECRET_KEY isn't a test-mode key (sk_test_… or rk_test_…), so demo payment links are off.");
  }

  async function post(path, params) {
    const response = await fetchImpl(`${API}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Stripe-Version": STRIPE_VERSION,
      },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`stripe_${response.status}_${data?.error?.code ?? data?.error?.type ?? "error"}`);
    return data;
  }

  return {
    available,
    // One-off link for one item. Only the item's name and amount go to Stripe, no personal data.
    async create({ name, amountCents }) {
      if (!available) throw new Error("stripe_unavailable");
      const link = await post("/payment_links", {
        "line_items[0][price_data][currency]": "usd",
        "line_items[0][price_data][unit_amount]": String(amountCents),
        "line_items[0][price_data][product_data][name]": String(name).slice(0, 120),
        "line_items[0][quantity]": "1",
        "metadata[source]": "moowo_demo",
      });
      if (!link.livemode && /^https:\/\//.test(link.url ?? "")) return { id: link.id, url: link.url };
      throw new Error("stripe_unexpected_link");
    },
    // Best effort: a demo's links stop working when the demo is deleted.
    async deactivate(id) {
      if (!available || !id) return;
      await post(`/payment_links/${encodeURIComponent(id)}`, { active: "false" });
    },
  };
}
