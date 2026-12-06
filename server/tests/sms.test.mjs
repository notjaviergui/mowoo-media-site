import test from "node:test";
import assert from "node:assert/strict";
import { createSmsAgent, toSms } from "../agent/sms.js";
import { createThreadStore } from "../agent/memory.js";
import { createRateLimiter } from "../agent/limits.js";
import { createDemoService, createDemoStore, hostOf } from "../agent/demos.js";
import { OPT_OUT_FOOTER, canText, maskNumber } from "../agent/twilio.js";
import { quietLog, sampleBrief, sampleCrawl, testConfig } from "./helpers.mjs";

const caller = "+13055550123";
const BOOKING = "https://cal.com/moowomedia/15min";
const says = (text) => ({ text, calls: [] });
const calls = (name, args = {}) => ({ text: "", calls: [{ name, args }] });

function agent({
  reply = async () => says("Sure, what kind of content?"),
  limit = 20,
  crawl = async (website) => sampleCrawl(hostOf(website)),
  makeBrief = async () => ({ brief: sampleBrief() }),
  liveCalls,
  budget,
  payments = null,
  env,
} = {}) {
  const sent = [];
  const threads = createThreadStore();
  const optedOut = new Set();
  const config = testConfig(env);
  const demos = createDemoService({ config, store: createDemoStore({ sweepMs: 0 }), crawl, makeBrief, log: quietLog });
  const sms = createSmsAgent({
    config,
    threads,
    optedOut,
    limiter: createRateLimiter({ limit, windowMs: 60_000 }),
    reply,
    sendSms: async (message) => sent.push(message),
    demos,
    payments,
    liveCalls,
    budget,
    log: quietLog,
    workingAfterMs: 5,
  });
  return { sms, sent, threads, optedOut, demos, bodies: () => sent.map((message) => message.body) };
}

test("toSms strips markdown and keeps replies short", () => {
  assert.equal(toSms("**Yes!** We do:\n- reels\n- posts"), "Yes! We do: reels posts");
  assert.equal(toSms("See [our site](https://moowomedia.com)"), "See our site https://moowomedia.com");
  const long = toSms(`${"Short sentence here. ".repeat(40)}`, 100);
  assert.ok(long.length <= 100);
  assert.ok(long.endsWith("."));
});

test("an inbound text gets a reply and both sides are remembered", async () => {
  const seen = [];
  const { sms, sent, threads } = agent({
    reply: async (request) => {
      seen.push(request);
      return says("We do! Which platform matters most to you?");
    },
  });
  assert.equal(await sms.handleInbound({ from: caller, body: "Do you make TikToks?" }), "replied");
  assert.deepEqual(sent, [{ to: caller, body: `Moowo Media: We do! Which platform matters most to you? ${OPT_OUT_FOOTER}` }]);
  assert.equal(seen[0].turns.at(-1).text, "Do you make TikToks?");
  assert.match(seen[0].instructions, /# Channel: text messages/);
  assert.deepEqual(seen[0].tools.map((tool) => tool.name), ["start_business_demo"]);
  assert.deepEqual(
    threads.get(caller).map((turn) => `${turn.role}:${turn.channel}`),
    ["user:text", "assistant:text"],
  );
});

test("only the first text in a conversation carries the opt-out footer", async () => {
  const { sms, bodies } = agent();
  await sms.handleInbound({ from: caller, body: "hi" });
  await sms.handleInbound({ from: caller, body: "what do you do?" });
  assert.match(bodies()[0], /^Moowo Media: .* Reply HELP for help, STOP to opt out\.$/);
  assert.equal(bodies()[1], "Sure, what kind of content?");
});

test("a model failure still answers with the team email", async () => {
  const { sms, sent } = agent({
    reply: async () => {
      throw new Error("boom");
    },
  });
  await sms.handleInbound({ from: caller, body: "hello" });
  assert.match(sent[0].body, /hello@moowomedia\.com/);
});

test("opt-out keywords are left to Twilio and silence Mia until START", async () => {
  const { sms, sent, optedOut } = agent();
  assert.equal(await sms.handleInbound({ from: caller, body: " stop " }), "opted_out");
  assert.ok(optedOut.has(caller));
  assert.equal(await sms.handleInbound({ from: caller, body: "hi again" }), "ignored_opted_out");
  assert.equal(await sms.handleInbound({ from: caller, body: "START" }), "opted_in");
  assert.equal(await sms.handleInbound({ from: caller, body: "HELP" }), "help");
  assert.equal(sent.length, 0);
});

test("texts outside allowed countries, empty texts and floods are not answered", async () => {
  const { sms, sent } = agent({ limit: 1 });
  assert.equal(await sms.handleInbound({ from: "+447700900123", body: "hi" }), "ignored_country");
  assert.equal(await sms.handleInbound({ from: caller, body: "   " }), "ignored_empty");
  assert.equal(await sms.handleInbound({ from: caller, body: "one" }), "rate_limited");
  assert.equal(sent.length, 0);
});

test("a photo with no text still gets a reply", async () => {
  const { sms, sent } = agent();
  assert.equal(await sms.handleInbound({ from: caller, body: "", numMedia: "1" }), "replied");
  assert.equal(sent.length, 1);
});

test("quick double texts are answered in order", async () => {
  const order = [];
  const { sms } = agent({
    reply: async ({ turns }) => {
      const last = turns.at(-1).text;
      if (last === "first") await new Promise((resolve) => setTimeout(resolve, 30));
      order.push(last);
      return says(`re: ${last}`);
    },
  });
  await Promise.all([sms.handleInbound({ from: caller, body: "first" }), sms.handleInbound({ from: caller, body: "second" })]);
  assert.deepEqual(order, ["first", "second"]);
});

// ---- Business demo by text ----

// Mia offers, they send a website, the model calls the tool; customer questions go to the demo agent.
function demoReply(log = []) {
  return async (request) => {
    log.push({ ...request, turns: [...request.turns] });
    const last = request.turns.at(-1).text;
    if (request.instructions.startsWith("# Role")) {
      if (/that's all|bye mia/i.test(last)) return calls("end_demo");
      return says("Yes, oat milk is free! Anything else?");
    }
    if (/joescoffee\.com/.test(last)) return calls("start_business_demo", { website: "joescoffee.com", details: "" });
    return says("Would you like to see how an agent would work with your business? Give me your website and we'll set up a test for you.");
  };
}

test("a website by text builds a demo: a 'working on it' text, then the ready text", async () => {
  let finishCrawl;
  const { sms, bodies, threads, demos } = agent({
    reply: demoReply(),
    crawl: (website) => new Promise((resolve) => (finishCrawl = () => resolve(sampleCrawl(hostOf(website))))),
  });
  await sms.handleInbound({ from: caller, body: "I run a coffee shop" });
  const pending = sms.handleInbound({ from: caller, body: "Sure, it's joescoffee.com" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(bodies().at(-1), "Give me about 20 seconds while I look at joescoffee.com…");
  finishCrawl();
  assert.equal(await pending, "demo_started");
  assert.equal(
    bodies().at(-1),
    "Your demo is ready: you're now texting Sam, Joe's Coffee's AI assistant. It's a demo, so nothing is really booked or charged. Text like a customer would, and text DONE when you're finished.",
  );
  assert.ok(demos.store.active(caller));
  assert.equal(threads.get(caller).at(-1).text, bodies().at(-1), "Mia remembers she handed over");
});

test("during a demo, texts are answered by the business's agent and kept out of Mia's memory", async () => {
  const requests = [];
  const { sms, bodies, threads, demos } = agent({ reply: demoReply(requests) });
  await sms.handleInbound({ from: caller, body: "joescoffee.com" });
  const remembered = threads.get(caller).length;
  assert.equal(await sms.handleInbound({ from: caller, body: "Do you have oat milk?" }), "demo_replied");
  assert.equal(bodies().at(-1), "Yes, oat milk is free! Anything else?");
  const demoRequest = requests.at(-1);
  assert.match(demoRequest.instructions, /You are Sam, the AI assistant for Joe's Coffee/);
  assert.match(demoRequest.instructions, /Latte \$5/);
  assert.deepEqual(demoRequest.tools.map((tool) => tool.name), ["end_demo", "send_demo_text"]);
  assert.match(demoRequest.instructions, /Don't say it again/, "the ready text already said it's a demo");
  assert.deepEqual(demoRequest.turns, [{ role: "user", text: "Do you have oat milk?" }]);
  assert.equal(threads.get(caller).length, remembered);
  assert.equal(demos.store.active(caller).turns.length, 2);
});

test("DONE (or the agent's end_demo) hands back to Mia with the booking link", async () => {
  const { sms, bodies, demos, threads } = agent({ reply: demoReply() });
  await sms.handleInbound({ from: caller, body: "joescoffee.com" });
  assert.equal(await sms.handleInbound({ from: caller, body: "Done!" }), "demo_ended");
  assert.equal(
    bodies().at(-1),
    `It's Mia again. How did you like the demo? Moowo can build a real one for Joe's Coffee. Book a 15-min call with the team: ${BOOKING}`,
  );
  assert.equal(demos.store.active(caller), null);
  assert.equal(threads.get(caller).at(-1).text, bodies().at(-1));
  assert.equal(await sms.handleInbound({ from: caller, body: "Cool, what's next?" }), "replied", "Mia answers again");

  const second = agent({ reply: demoReply() });
  await second.sms.handleInbound({ from: caller, body: "joescoffee.com" });
  assert.equal(await second.sms.handleInbound({ from: caller, body: "That's all, bye Mia" }), "demo_ended");
  assert.match(second.bodies().at(-1), /cal\.com\/moowomedia\/15min$/);
});

// Stands in for Stripe test mode.
const fakePayments = () => {
  const made = [];
  return {
    made,
    available: true,
    async create(link) {
      made.push(link);
      return { id: `plink_${made.length}`, url: `https://buy.stripe.com/test_${made.length}` };
    },
  };
};
const demoText = (kind, args = {}) => ({ name: "send_demo_text", args: { kind, details: "", item: "", unit_price: 0, quantity: 1, ...args } });

test("the demo agent can text a sample confirmation and a test payment link, at most two", async () => {
  const payments = fakePayments();
  const { sms, bodies, demos } = agent({
    payments,
    reply: async (request) => {
      const last = request.turns.at(-1)?.text ?? "";
      if (!request.instructions.startsWith("# Role")) return calls("start_business_demo", { website: "joescoffee.com", details: "" });
      if (/book/.test(last)) {
        return { text: "You're all set for Saturday at 9! Sending your confirmation now.", calls: [demoText("confirmation", { details: "Table for 2, Saturday at 9am." })] };
      }
      return { text: "", calls: [demoText("payment_link", { item: "Latte", unit_price: 5, quantity: 2 })] };
    },
  });
  await sms.handleInbound({ from: caller, body: "joescoffee.com" });
  assert.match(bodies().at(-1), /It's a demo, so nothing is really booked or charged/);
  await sms.handleInbound({ from: caller, body: "Can I book a table for 2 on Saturday at 9?" });
  assert.deepEqual(bodies().slice(-2), [
    "You're all set for Saturday at 9! Sending your confirmation now.",
    "Moowo demo · Joe's Coffee: Table for 2, Saturday at 9am. Sample confirmation, nothing was really booked.",
  ]);
  await sms.handleInbound({ from: caller, body: "And can I pay for 2 lattes now?" });
  assert.equal(
    bodies().at(-1),
    "Moowo demo · Joe's Coffee: pay for Latte ($10.00) here: https://buy.stripe.com/test_1 Test checkout, no real charge.",
    "a stated price ($5 latte) times two",
  );
  assert.deepEqual(payments.made, [{ name: "Latte – Joe's Coffee (Moowo demo)", amountCents: 1000 }]);
  assert.deepEqual(demos.store.active(caller).linkIds, ["plink_1"], "kept so the link can be turned off with the demo");
  const before = bodies().length;
  await sms.handleInbound({ from: caller, body: "Pay again?" });
  assert.equal(bodies().length, before, "no third demo text");
});

test("a text demo hands back to Mia after DEMO_MAX_TURNS texts", async () => {
  const { sms, bodies, demos } = agent({ reply: demoReply(), env: { DEMO_MAX_TURNS: "2" } });
  await sms.handleInbound({ from: caller, body: "joescoffee.com" });
  assert.equal(await sms.handleInbound({ from: caller, body: "Do you have oat milk?" }), "demo_replied");
  assert.equal(await sms.handleInbound({ from: caller, body: "And almond?" }), "demo_ended_at_limit");
  assert.deepEqual(bodies().slice(-2), [
    "Yes, oat milk is free! Anything else?",
    `It's Mia again. How did you like the demo? Moowo can build a real one for Joe's Coffee. Book a 15-min call with the team: ${BOOKING}`,
  ]);
  assert.equal(demos.store.active(caller), null);
});

test("a business we can't find gets one question back instead of a 'working on it' text", async () => {
  const { sms, bodies, demos } = agent({ reply: demoReply(), makeBrief: async () => ({ thin: true }) });
  assert.equal(await sms.handleInbound({ from: caller, body: "joescoffee.com" }), "demo_thin");
  assert.deepEqual(bodies(), [
    `Moowo Media: I couldn't find much about joescoffee.com online. Text me what you sell, where you are and your hours, and I'll build the demo from that. ${OPT_OUT_FOOTER}`,
  ]);
  assert.equal(demos.store.size, 0);
});

test("refused addresses and used-up demo limits answer straight away", async () => {
  const metadata = agent({
    reply: async () => calls("start_business_demo", { website: "http://169.254.169.254/latest", details: "" }),
  });
  assert.equal(await metadata.sms.handleInbound({ from: caller, body: "try 169.254.169.254" }), "demo_invalid_url");
  assert.match(metadata.bodies()[0], /Could you send the website address/);

  const { sms, bodies } = agent({ reply: async ({ turns }) => calls("start_business_demo", { website: `${turns.length}.example.com`, details: "" }) });
  for (let i = 0; i < 4; i += 1) {
    if ((await sms.handleInbound({ from: caller, body: "another one" })) === "demo_started") {
      await sms.handleInbound({ from: caller, body: "DONE" });
    }
  }
  assert.equal(bodies().at(-1), `You've tried a few demos today already. Book a 15-min call and the team can show you more: ${BOOKING}`);
});

test("a text sent during a call goes to the call instead of getting an SMS reply", async () => {
  const delivered = [];
  const liveCalls = new Map([[caller, { deliverText: (text) => delivered.push(text) }]]);
  const { sms, sent } = agent({ liveCalls });
  assert.equal(await sms.handleInbound({ from: caller, body: "joescoffee.com" }), "forwarded_to_call");
  assert.deepEqual(delivered, ["joescoffee.com"]);
  assert.equal(sent.length, 0);
});

test("past the site-wide daily limit, texts go unanswered (opt-outs still work)", async () => {
  const { sms, sent, optedOut } = agent({ budget: createRateLimiter({ limit: 1, windowMs: 60_000 }) });
  assert.equal(await sms.handleInbound({ from: caller, body: "hi" }), "replied");
  assert.equal(await sms.handleInbound({ from: "+13055550999", body: "hello?" }), "daily_limit");
  assert.equal(sent.length, 1);
  assert.equal(await sms.handleInbound({ from: "+13055550999", body: "STOP" }), "opted_out");
  assert.ok(optedOut.has("+13055550999"));
});

test("STOP also deletes a running demo", async () => {
  const { sms, demos } = agent({ reply: demoReply() });
  await sms.handleInbound({ from: caller, body: "joescoffee.com" });
  await sms.handleInbound({ from: caller, body: "STOP" });
  assert.equal(demos.store.get(caller), null);
});

test("number helpers", () => {
  assert.equal(canText(caller, ["+1"]), true);
  assert.equal(canText("anonymous", ["+1"]), false);
  assert.equal(canText("+447700900123", ["+1"]), false);
  assert.equal(maskNumber(caller), "+1•••0123");
  assert.equal(maskNumber(undefined), "unknown");
});
