import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { bridgeCall, cleanTranscript, createCallRegistry, demoSession, isVoiced, phoneSession } from "../agent/phone.js";
import { createThreadStore } from "../agent/memory.js";
import { createSlots } from "../agent/limits.js";
import { createDemoService, createDemoStore } from "../agent/demos.js";
import { TEXT_CONSENT_SCRIPT } from "../agent/prompt.js";
import { OPT_OUT_FOOTER } from "../agent/twilio.js";
import { FakeSocket, quietLog, sampleBrief, sampleCrawl, silent, testConfig, voiced } from "./helpers.mjs";

const caller = "+13055550123";

function setup(t, { from = caller, sendSms, env, makeBrief, payments = null } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const config = testConfig(env);
  const registry = createCallRegistry();
  const threads = createThreadStore();
  const slots = createSlots(2);
  const texts = [];
  const twilio = new FakeSocket();
  const live = new FakeSocket();
  const sockets = []; // every GPT-Live session the call opened, in order
  const liveCalls = new Map();
  const demos = createDemoService({
    config,
    store: createDemoStore({ sweepMs: 0 }),
    crawl: async () => sampleCrawl(),
    makeBrief: makeBrief ?? (async () => ({ brief: sampleBrief() })),
    log: quietLog,
  });
  bridgeCall({
    twilio,
    config,
    registry,
    slots,
    threads,
    optedOut: new Set(),
    sendSms: sendSms ?? (async (message) => texts.push(message)),
    demos,
    payments,
    liveCalls,
    connect: () => {
      const socket = sockets.length ? new FakeSocket() : live;
      sockets.push(socket);
      return socket;
    },
    log: quietLog,
  });
  const token = registry.register({ from, to: "+17864630490", callSid: "CA1" });
  const start = (withToken = token) =>
    twilio.receive({ event: "start", start: { streamSid: "MZ1", customParameters: { token: withToken } } });
  const startLive = () => {
    start();
    live.emit("open");
    live.receive({ type: "session.started", session: { id: "live_1" } });
  };
  return { config, twilio, live, sockets, threads, slots, texts, demos, liveCalls, start, startLive };
}

const toolCall = (name, args = {}) => ({
  type: "response.event",
  delegation_id: "item_1",
  event: {
    type: "response.output_item.done",
    item: { type: "function_call", call_id: `call_${name}`, name, arguments: JSON.stringify(args) },
  },
});
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("phone sessions use μ-law audio, Mia's voice, a greeting and delegated tools", () => {
  const session = phoneSession(testConfig(), []);
  assert.equal(session.model, "gpt-live-1.1");
  assert.deepEqual(session.audio.format, { type: "audio/pcmu", rate: 8000 });
  assert.equal(session.audio.output.voice, "marin");
  assert.match(session.input[0].content[0].text, /Hi, this is Mia/);
  assert.equal(session.delegation.type, "responses");
  assert.deepEqual(
    session.delegation.responses.tools.map((tool) => tool.name),
    ["send_text", "send_booking_link", "start_business_demo", "end_call"],
  );
  assert.match(session.instructions, /Would you like to see how an agent would work with your business\?/);
  assert.doesNotMatch(session.instructions, /\{\{BOOKING_URL\}\}/);
});

test("a stream without a valid token is closed before any OpenAI session opens", (t) => {
  const { twilio, live, start, slots } = setup(t);
  start("forged-token");
  assert.equal(twilio.readyState, 3);
  assert.equal(live.sent.length, 0);
  assert.equal(slots.used, 0);
});

test("audio flows both ways once the live session has started", (t) => {
  const { twilio, live, start } = setup(t);
  start();
  twilio.receive({ event: "media", media: { timestamp: "20", payload: voiced } });
  assert.equal(live.sent.length, 0, "no audio before the socket opens");
  live.emit("open");
  assert.equal(live.sent[0].type, "session.start");
  twilio.receive({ event: "media", media: { timestamp: "40", payload: voiced } });
  assert.equal(live.ofType("session.input_audio.append").length, 0, "no audio before session.started");
  live.receive({ type: "session.started", session: { id: "live_1" } });
  twilio.receive({ event: "media", media: { timestamp: "60", payload: voiced } });
  assert.deepEqual(live.ofType("session.input_audio.append").at(-1), { type: "session.input_audio.append", audio: voiced });
  live.receive({ type: "session.output_audio.delta", delta: silent });
  assert.deepEqual(twilio.ofType("media", "event").at(-1), { event: "media", streamSid: "MZ1", media: { payload: silent } });
});

test("send_text texts the caller's own number and returns the result to the model", async (t) => {
  const { live, texts, startLive } = setup(t);
  startLive();
  live.receive(toolCall("send_text", { message: "**Team:** hello@moowomedia.com – Mia, Moowo" }));
  await flush();
  assert.deepEqual(texts, [
    { to: caller, body: `Moowo Media: Team: hello@moowomedia.com – Mia, Moowo. ${OPT_OUT_FOOTER}` },
  ]);
  const output = live.ofType("response.item.create").at(-1).item;
  assert.equal(output.type, "function_call_output");
  assert.equal(output.call_id, "call_send_text");
  assert.equal(JSON.parse(output.output).ok, true);
  assert.equal(live.ofType("response.create").length, 1);
  live.receive(toolCall("send_text", { message: "Recap: more reels for the café – Mia, Moowo" }));
  await flush();
  assert.equal(texts[1].body, "Recap: more reels for the café – Mia, Moowo", "only the first text carries the footer");
});

test("on calls, Mia must read the consent script and hear a yes before any text", () => {
  const session = phoneSession(testConfig(), []);
  assert.ok(session.instructions.includes(TEXT_CONSENT_SCRIPT));
  assert.match(TEXT_CONSENT_SCRIPT, /Message and data rates may apply\. Reply HELP for help, or STOP to opt out/);
  assert.match(TEXT_CONSENT_SCRIPT, /moowomedia\.com\/terms and moowomedia\.com\/privacy\. Would you like me to text you, yes or no\?$/);
  assert.match(session.delegation.responses.instructions, /only after Mia read the text consent script on this call and the caller clearly said yes/);
});

test("the consent script published at /sms-consent is the one Mia reads", () => {
  const page = readFileSync(new URL("../../src/pages/Legal.jsx", import.meta.url), "utf8");
  assert.ok(page.includes(`"${TEXT_CONSENT_SCRIPT}"`), "update CONSENT_SCRIPT in src/pages/Legal.jsx to match TEXT_CONSENT_SCRIPT");
});

test("send_text refuses withheld caller IDs and caps texts per call", async (t) => {
  const withheld = setup(t, { from: "anonymous" });
  withheld.startLive();
  withheld.live.receive(toolCall("send_text", { message: "hi" }));
  await flush();
  assert.equal(withheld.texts.length, 0);
  assert.equal(JSON.parse(withheld.live.ofType("response.item.create")[0].item.output).ok, false);
  withheld.twilio.receive({ event: "stop" });
  t.mock.timers.reset();

  const { live, texts, startLive } = setup(t);
  startLive();
  for (let i = 0; i < 3; i += 1) {
    live.receive(toolCall("send_text", { message: `text ${i}` }));
    await flush();
  }
  assert.equal(texts.length, 2);
  assert.equal(JSON.parse(live.ofType("response.item.create").at(-1).item.output).ok, false);
});

test("send_text reports a provider failure instead of claiming success", async (t) => {
  const { live, startLive } = setup(t, {
    sendSms: async () => {
      throw new Error("21610");
    },
  });
  startLive();
  live.receive(toolCall("send_text", { message: "hi" }));
  await flush();
  assert.equal(JSON.parse(live.ofType("response.item.create")[0].item.output).ok, false);
});

test("end_call hangs up after Mia's goodbye has finished playing", async (t) => {
  const { twilio, live, startLive } = setup(t);
  startLive();
  live.receive({ type: "session.output_audio.delta", delta: voiced });
  live.receive(toolCall("end_call"));
  await flush();
  t.mock.timers.tick(500);
  assert.equal(twilio.ofType("mark", "event").length, 0, "still talking");
  t.mock.timers.tick(1000);
  assert.deepEqual(twilio.ofType("mark", "event").at(-1).mark, { name: "hangup" });
  assert.equal(twilio.readyState, 1);
  twilio.receive({ event: "mark", mark: { name: "hangup" } });
  assert.equal(twilio.readyState, 3);
  assert.equal(live.ofType("session.close").length, 1);
});

test("a mutual goodbye hangs up, unless the caller keeps talking", (t) => {
  const { twilio, live, startLive } = setup(t);
  startLive();
  live.receive({ type: "session.input_transcript.delta", delta: "Thanks, bye!", start_ms: 1000 });
  live.receive({ type: "session.output_transcript.delta", delta: "Take care. Bye!", start_ms: 2000 });
  live.receive({ type: "session.input_transcript.delta", delta: " Oh wait, one more thing", start_ms: 3000 });
  t.mock.timers.tick(2000);
  assert.equal(twilio.ofType("mark", "event").length, 0);
  live.receive({ type: "session.output_transcript.delta", delta: "Sure, what is it? Okay, bye now!", start_ms: 4000 });
  assert.equal(twilio.ofType("mark", "event").length, 0, "the caller's last turn was not a goodbye");
});

test("the call transcript is saved for the caller's next text when the call ends", (t) => {
  const { twilio, live, threads, startLive } = setup(t);
  startLive();
  live.receive({ type: "session.output_transcript.delta", delta: "Hi, this is Mia.", start_ms: 0 });
  live.receive({ type: "session.input_transcript.delta", delta: "I run a café", start_ms: 3000 });
  live.receive({ type: "session.output_transcript.delta", delta: "Nice", start_ms: 5000 });
  live.receive({ type: "session.input_transcript.delta", delta: "?", start_ms: 4000 }); // late fragment
  live.receive({ type: "session.output_transcript.delta", delta: " — what's your goal?", start_ms: 5200 });
  twilio.receive({ event: "stop" });
  assert.deepEqual(
    threads.get(caller).map((turn) => `${turn.role}: ${turn.text}`),
    ["assistant: Hi, this is Mia.", "user: I run a café?", "assistant: Nice — what's your goal?"],
  );
  assert.equal(live.readyState, 3);
});

test("a silent open line is hung up", (t) => {
  const { twilio, startLive } = setup(t);
  startLive();
  t.mock.timers.tick(46_000);
  assert.equal(twilio.readyState, 3);
});

test("calls are capped at the configured length", (t) => {
  const { twilio, live, config, startLive } = setup(t);
  startLive();
  // The mock clock reports one time per tick(), so advance it in steps while the caller talks.
  const talkFor = (ms) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 5_000) {
      live.receive({ type: "session.input_transcript.delta", delta: " and", start_ms: Date.now() });
      t.mock.timers.tick(5_000);
    }
  };
  talkFor(config.maxCallSeconds * 1000);
  assert.equal(twilio.readyState, 1);
  assert.equal(live.ofType("session.instructions.append").length, 1);
  talkFor(45_000);
  assert.equal(twilio.readyState, 3);
});

// ---- Business demo on a call ----

// Mia's audio is "voiced" until she stops; advance the clock in small steps so polling sees quiet.
const quietFor = (t, ms) => {
  for (let elapsed = 0; elapsed < ms; elapsed += 250) t.mock.timers.tick(250);
};
const media = (twilio) => twilio.ofType("media", "event").map((message) => message.media.payload);
// GPT-Live streams audio continuously in real time, silence included.
const stream = (t, socket, ms, delta = silent) => {
  for (let elapsed = 0; elapsed < ms; elapsed += 20) {
    socket.receive({ type: "session.output_audio.delta", delta });
    t.mock.timers.tick(20);
  }
};
const openSession = (socket, id) => {
  socket.emit("open");
  socket.receive({ type: "session.started", session: { id } });
};
// Mia's hand-over line: the switch into the demo waits for it.
const handOver = (socket, startMs = 60_000) => {
  socket.receive({ type: "session.output_transcript.delta", delta: "I'm connecting you to Sam now.", start_ms: startMs });
  socket.receive({ type: "session.output_audio.delta", delta: voiced });
};
const callerAudio = (socket) => socket.ofType("session.input_audio.append").filter((message) => message.audio !== silent);

async function intoDemo(t, options) {
  const ctx = setup(t, options);
  ctx.startLive();
  ctx.live.receive({ type: "session.output_transcript.delta", delta: "Moowo makes content for cafés like yours.", start_ms: 0 });
  ctx.live.receive({ type: "session.input_transcript.delta", delta: "Sure, it's joescoffee.com", start_ms: 4000 });
  ctx.live.receive(toolCall("start_business_demo", { website: "joescoffee.com", details: "" }));
  await flush();
  return ctx;
}

test("demo sessions answer as the business in their own voice, say it's a demo once, and can text", () => {
  const session = demoSession(testConfig(), { brief: sampleBrief(), website: "joescoffee.com" }, { ownerNotes: "Them: Mostly catering orders." });
  assert.equal(session.audio.output.voice, "cedar");
  assert.deepEqual(session.audio.format, { type: "audio/pcmu", rate: 8000 });
  assert.match(session.instructions, /You are Sam, the AI assistant for Joe's Coffee/);
  assert.match(session.instructions, /Hours: Daily 7am–3pm/);
  assert.match(session.instructions, /Don't say it again, and don't talk about "a live setup"/);
  assert.doesNotMatch(session.instructions, /In a live setup I'd/);
  assert.match(session.instructions, /What they told Mia while you were being set up[\s\S]*Mostly catering orders/);
  assert.match(session.instructions, /payment links aren't available in this demo/, "no Stripe key: confirmations only");
  assert.equal(
    session.input[0].content[0].text,
    `Start now by saying exactly: "Thanks for calling Joe's Coffee, this is Sam, the AI assistant. Just so you know, this is a demo, so nothing is really booked or charged. How can I help?" Then wait for them to speak.`,
  );
  assert.deepEqual(session.delegation.responses.tools.map((tool) => tool.name), ["end_demo", "send_demo_text"]);
  const paying = demoSession(testConfig(), { brief: sampleBrief(), website: "joescoffee.com" }, { paymentLinks: true });
  assert.match(paying.delegation.responses.instructions, /kind "payment_link": a Stripe test checkout/);
});

// Mia says her hand-over line; the prepared demo session greets; the call switches with no gap.
async function demoLive(t, options) {
  const ctx = await intoDemo(t, options);
  const demo = ctx.sockets[1];
  openSession(demo, "live_demo");
  demo.receive({ type: "session.output_audio.delta", delta: voiced }); // its greeting, waiting
  handOver(ctx.live);
  quietFor(t, 1_000);
  assert.equal(ctx.live.readyState, 3, "switched to the demo agent");
  return { ...ctx, demo };
}

test("start_business_demo opens the demo session while Mia hands over, then switches with no gap", async (t) => {
  const { live, sockets, twilio, demos } = await intoDemo(t);
  const output = JSON.parse(live.ofType("response.item.create").at(-1).item.output);
  assert.equal(output.ok, true);
  assert.equal(output.agentName, "Sam");
  assert.match(output.next, /read the text consent script and wait for their answer/, "no yes to texts yet, so ask before handing over");
  assert.match(output.next, /"I'm connecting you to Sam now\."/);
  assert.equal(live.ofType("response.create").length, 1, "Mia speaks the hand-over line");
  assert.ok(demos.store.active(caller));
  assert.equal(sockets.length, 2, "the demo session opens straight away");

  const demo = sockets[1];
  openSession(demo, "live_demo");
  const start = demo.ofType("session.start")[0].session;
  assert.equal(start.audio.output.voice, "cedar");
  assert.match(start.input[0].content[0].text, /Joe's Coffee/);
  demo.receive({ type: "session.output_audio.delta", delta: voiced }); // "Thanks for calling…", waiting
  demo.receive({ type: "session.output_transcript.delta", delta: "Thanks for calling Joe's Coffee", start_ms: 0 });
  twilio.receive({ event: "media", media: { payload: voiced } });
  quietFor(t, 1_000);
  assert.equal(live.readyState, 1, "no switch before Mia's hand-over line");
  assert.ok(demo.ofType("session.input_audio.append").length >= 40, "the waiting session hears silence, so it can speak");
  assert.equal(callerAudio(demo).length, 0, "and no caller audio before the switch");

  live.receive({ type: "session.output_transcript.delta", delta: "Thanks! I'm connecting you", start_ms: 20_000 });
  live.receive({ type: "session.output_transcript.delta", delta: " to Sam now.", start_ms: 20_000 });
  live.receive({ type: "session.output_audio.delta", delta: voiced });
  const mia = media(twilio).length;
  quietFor(t, 250);
  assert.equal(live.readyState, 1, "no switch while Mia is talking");
  quietFor(t, 500);
  assert.equal(live.readyState, 3, "Mia's session is closed");
  assert.equal(live.ofType("session.close").length, 1);
  assert.equal(media(twilio).at(-1), voiced, "the agent's waiting greeting plays at once");
  assert.equal(twilio.sent.at(-2).event, "clear", "typing queued while waiting is dropped first");
  assert.ok(media(twilio).slice(mia, -1).every((payload) => payload !== voiced), "nothing else was said in between");

  const fed = demo.ofType("session.input_audio.append").length;
  quietFor(t, 500);
  assert.equal(demo.ofType("session.input_audio.append").length, fed, "no more silence once it's live");
  twilio.receive({ event: "media", media: { payload: voiced } });
  assert.equal(callerAudio(demo).length, 1, "the caller's audio goes to it now");
  const before = media(twilio).length;
  live.receive({ type: "session.output_audio.delta", delta: voiced });
  assert.equal(media(twilio).length, before, "the old session is ignored");
  demo.receive({ type: "session.output_audio.delta", delta: silent });
  assert.equal(media(twilio).length, before, "silence that piled up behind the greeting is skipped");
  demo.receive({ type: "session.output_audio.delta", delta: silent });
  assert.equal(media(twilio).length, before + 1, "then the stream is back in real time");
});

test("saying 'end demo' brings Mia back at once to ask about it and text the booking link", async (t) => {
  const { sockets, texts, threads, twilio, demo } = await demoLive(t);
  demo.receive({ type: "session.output_transcript.delta", delta: "Thanks for calling Joe's Coffee, this is Sam.", start_ms: 0 });
  demo.receive({ type: "session.input_transcript.delta", delta: "Do you have oat milk?", start_ms: 3000 });
  demo.receive({ type: "session.output_transcript.delta", delta: "We do, at no extra charge.", start_ms: 5000 });
  demo.receive({ type: "session.input_transcript.delta", delta: "Great. End demo.", start_ms: 8000 });
  assert.equal(sockets.length, 3, "Mia's session opens as soon as they ask");
  const mia = sockets[2];
  openSession(mia, "live_3");
  mia.receive({ type: "session.output_audio.delta", delta: voiced }); // "Hi, it's Mia again!…", waiting
  demo.receive({ type: "session.output_audio.delta", delta: voiced }); // "Sure, handing you back to Mia."
  const before = media(twilio).length;
  quietFor(t, 750);
  assert.equal(demo.readyState, 3);
  assert.deepEqual(media(twilio).slice(before), [voiced], "Mia speaks the moment the agent finishes");
  const session = mia.ofType("session.start")[0].session;
  assert.equal(session.audio.output.voice, "marin");
  assert.equal(session.input.at(-1).content[0].text, `Start now by saying exactly: "Hi, it's Mia again! How did you like the demo?" Then wait for them to answer.`, "her opening line on its own, last");
  assert.match(session.input[0].content[0].text, /you're texting them a link to book a 15-minute call with the Moowo team/);
  assert.match(session.input[0].content[0].text, /read the text consent script first/, "they never said yes to texts");
  assert.match(session.instructions, /Moowo makes content for cafés like yours/, "Mia remembers the call so far");
  assert.doesNotMatch(session.instructions, /oat milk/, "but not the demo conversation");

  mia.receive(toolCall("send_booking_link"));
  await flush();
  assert.deepEqual(texts, [
    { to: caller, body: `Moowo Media: Book a 15-min call with Moowo: https://cal.com/moowomedia/15min – Mia. ${OPT_OUT_FOOTER}` },
  ]);
  assert.equal(JSON.parse(mia.ofType("response.item.create").at(-1).item.output).ok, true);
  mia.receive(toolCall("send_booking_link"));
  await flush();
  assert.equal(texts.length, 1, "the link is texted once per call");

  twilio.receive({ event: "stop" });
  const saved = threads.get(caller).map((turn) => turn.text).join(" | ");
  assert.match(saved, /Moowo makes content/);
  assert.match(saved, /\[texted\] Moowo Media: Book a 15-min call/);
  assert.doesNotMatch(saved, /oat milk|Sam\./, "demo turns are never saved to Mia's memory");
});

test("a split 'end … demo', or the agent's own hand-back line, also brings Mia back", async (t) => {
  for (const [who, deltas] of [
    ["user", ["Great. End", " demo."]],
    ["assistant", ["Sure, handing you", " back to Mia now."]],
  ]) {
    const { sockets, demo } = await demoLive(t);
    const type = who === "user" ? "session.input_transcript.delta" : "session.output_transcript.delta";
    demo.receive({ type, delta: deltas[0], start_ms: 1000 });
    demo.receive({ type: who === "user" ? "session.output_transcript.delta" : "session.input_transcript.delta", delta: "Mm", start_ms: 1500 });
    demo.receive({ type, delta: deltas[1], start_ms: 2000 });
    quietFor(t, 3_000);
    assert.equal(sockets.length, 3, who);
    t.mock.timers.reset();
  }
});

test("the demo agent's end_demo tool also hands back to Mia", async (t) => {
  const { sockets } = await demoLive(t);
  sockets[1].receive(toolCall("end_demo"));
  await flush();
  quietFor(t, 3_000);
  assert.equal(sockets.length, 3);
  assert.equal(sockets[1].ofType("response.create").length, 0);
});

test("demos are capped: the agent wraps up, then Mia comes back", async (t) => {
  const { sockets, config, demo } = await demoLive(t, { env: { DEMO_MAX_CALL_SECONDS: "30" } });
  for (let elapsed = 0; elapsed < config.demoMaxCallSeconds * 1000; elapsed += 5_000) {
    demo.receive({ type: "session.input_transcript.delta", delta: " and", start_ms: Date.now() });
    t.mock.timers.tick(5_000);
  }
  assert.equal(demo.ofType("session.instructions.append").length, 1);
  quietFor(t, 5_000);
  assert.equal(sockets.length, 3);
});

test("an unreadable site keeps Mia on the line to ask about the business", async (t) => {
  const { live, sockets } = await intoDemo(t, { makeBrief: async () => ({ thin: true }) });
  const output = JSON.parse(live.ofType("response.item.create").at(-1).item.output);
  assert.equal(output.ok, false);
  assert.equal(output.thin, true);
  quietFor(t, 10_000);
  assert.equal(sockets.length, 1);
});

// A demo whose build waits until the test resolves it.
async function buildingDemo(t, env) {
  let build;
  const ctx = setup(t, { env, makeBrief: () => new Promise((resolve) => (build = resolve)) });
  ctx.startLive();
  ctx.live.receive({ type: "session.output_audio.delta", delta: voiced }); // "This takes a few seconds…"
  ctx.live.receive(toolCall("start_business_demo", { website: "joescoffee.com", details: "" }));
  await flush();
  const built = async (result) => {
    build(result);
    await flush();
    await flush();
  };
  return { ...ctx, built };
}

test("while a demo builds, typing plays in Mia's silences and through the switch, never over speech", async (t) => {
  const { live, twilio, sockets, built } = await buildingDemo(t);
  let from = media(twilio).length;
  stream(t, live, 600);
  assert.ok(media(twilio).slice(from).every((payload) => payload === silent), "no typing right after Mia speaks");
  from = media(twilio).length;
  stream(t, live, 400);
  const typed = media(twilio).slice(from);
  assert.equal(typed.length, 20, "typing rides on Mia's own stream, adding no audio or delay");
  assert.ok(typed.some((payload) => payload !== silent));
  live.receive({ type: "session.output_audio.delta", delta: voiced });
  assert.equal(media(twilio).at(-1), voiced, "Mia's speech goes through untouched");

  await built({ brief: sampleBrief() });
  handOver(live);
  const demo = sockets[1];
  openSession(demo, "live_demo");
  from = media(twilio).length;
  quietFor(t, 1_500);
  assert.equal(live.readyState, 1, "the switch waits for the agent's first words");
  const gap = media(twilio).slice(from);
  assert.ok(gap.length > 0 && gap.some((payload) => payload !== silent), "typing fills the wait");

  demo.receive({ type: "session.output_audio.delta", delta: voiced }); // "Thanks for calling Joe's Coffee…"
  quietFor(t, 250);
  assert.equal(live.readyState, 3);
  assert.deepEqual(twilio.sent.slice(-2).map((message) => message.event), ["clear", "media"], "queued typing is dropped, so the agent isn't delayed");
  assert.equal(media(twilio).at(-1), voiced);
  quietFor(t, 2_000);
  from = media(twilio).length;
  stream(t, demo, 200);
  assert.ok(media(twilio).slice(from).every((payload) => payload === silent), "typing stops once the demo agent speaks");
});

test("typing stops if the demo can't be built, and the silent-line hang-up waits for the build", async (t) => {
  const { live, twilio, built } = await buildingDemo(t);
  quietFor(t, 45_000);
  assert.equal(twilio.readyState, 1, "a long build isn't mistaken for a dead line");
  assert.ok(media(twilio).some((payload) => payload !== silent));
  await built({ thin: true });
  assert.equal(JSON.parse(live.ofType("response.item.create").at(-1).item.output).thin, true);
  const from = media(twilio).length;
  quietFor(t, 1_000);
  stream(t, live, 200);
  assert.ok(media(twilio).slice(from).every((payload) => payload === silent));
});

test("DEMO_HOLD_SOUND=false keeps the line as it is while a demo builds", async (t) => {
  const { live, twilio } = await buildingDemo(t, { DEMO_HOLD_SOUND: "false" });
  quietFor(t, 2_000);
  stream(t, live, 400);
  assert.ok(media(twilio).slice(1).every((payload) => payload === silent));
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
const said = (socket, role, text, startMs) =>
  socket.receive({ type: role === "user" ? "session.input_transcript.delta" : "session.output_transcript.delta", delta: text, start_ms: startMs });
const outputOf = (socket) => JSON.parse(socket.ofType("response.item.create").at(-1).item.output);
const demoTextArgs = (kind, args = {}) => ({ kind, details: "", item: "", unit_price: 0, quantity: 1, ...args });

test("on a call, the demo agent texts samples only after a yes to the consent script, within five texts", async (t) => {
  const payments = fakePayments();
  const ctx = setup(t, { payments });
  const { live, sockets, texts, twilio, threads } = ctx;
  ctx.startLive();
  said(live, "assistant", `This takes a few seconds. During the demo, Sam can text you a confirmation. ${TEXT_CONSENT_SCRIPT}`, 0);
  said(live, "user", "Yes please.", 9000);
  said(live, "assistant", "Great. What do customers usually call you about?", 10_000);
  for (const message of ["Our email is hello@moowomedia.com – Mia, Moowo", "Recap: more catering orders – Mia, Moowo"]) {
    live.receive(toolCall("send_text", { message }));
    await flush();
  }
  assert.equal(texts.length, 2);
  live.receive(toolCall("start_business_demo", { website: "joescoffee.com", details: "" }));
  await flush();
  assert.doesNotMatch(outputOf(live).next, /consent script/, "they already said yes, so Mia doesn't ask again");
  const demo = sockets[1];
  openSession(demo, "live_demo");
  demo.receive({ type: "session.output_audio.delta", delta: voiced });
  handOver(live);
  quietFor(t, 1_000);
  assert.equal(live.readyState, 3);

  demo.receive(toolCall("send_demo_text", demoTextArgs("confirmation", { details: "Table for 2, Saturday at 7pm." })));
  await flush();
  assert.equal(outputOf(demo).ok, true);
  assert.equal(texts[2].body, "Moowo demo · Joe's Coffee: Table for 2, Saturday at 7pm. Sample confirmation, nothing was really booked.");
  demo.receive(toolCall("send_demo_text", demoTextArgs("payment_link", { item: "Cake", unit_price: 30 })));
  await flush();
  assert.equal(
    texts[3].body,
    "Moowo demo · Joe's Coffee: pay for Cake ($1.00 sample deposit) here: https://buy.stripe.com/test_1 Test checkout, no real charge.",
    "no stated price for cake, so never a made-up one",
  );
  assert.deepEqual(payments.made, [{ name: "Cake – Joe's Coffee (Moowo demo)", amountCents: 100 }]);
  demo.receive(toolCall("send_demo_text", demoTextArgs("confirmation", { details: "Another" })));
  await flush();
  assert.equal(outputOf(demo).ok, false, "two demo texts at most");
  assert.equal(texts.length, 4);

  said(demo, "user", "Great, end demo.", 20_000);
  const mia = sockets[2];
  openSession(mia, "live_3");
  assert.match(mia.ofType("session.start")[0].session.input[0].content[0].text, /already said yes to texts on this call, so don't ask again/);
  mia.receive({ type: "session.output_audio.delta", delta: voiced });
  quietFor(t, 3_000);
  mia.receive(toolCall("send_booking_link"));
  await flush();
  assert.equal(outputOf(mia).ok, true, "the booking link always keeps its place");
  assert.equal(texts.length, 5);

  twilio.receive({ event: "stop" });
  const saved = threads.get(caller).map((turn) => turn.text).join(" | ");
  assert.match(saved, /Book a 15-min call/);
  assert.doesNotMatch(saved, /Moowo demo ·/, "demo texts stay out of Mia's memory");
});

test("without a yes to texts, the demo agent's texts are refused and Mia asks before the booking link", async (t) => {
  const { demo, texts, sockets } = await demoLive(t, { payments: fakePayments() });
  demo.receive(toolCall("send_demo_text", demoTextArgs("confirmation", { details: "Table for 2" })));
  await flush();
  assert.equal(outputOf(demo).ok, false);
  assert.equal(outputOf(demo).needs_consent, true);
  assert.ok(outputOf(demo).reason.includes(TEXT_CONSENT_SCRIPT), "the agent is given the script to read");
  assert.equal(texts.length, 0);
  said(demo, "user", "No thanks. End demo.", 5000);
  openSession(sockets[2], "live_3");
  assert.match(sockets[2].ofType("session.start")[0].session.input[0].content[0].text, /read the text consent script first/);
});

test("the demo agent can read the consent script itself, and texts the payment link on a yes", async (t) => {
  const payments = fakePayments();
  const { demo, texts } = await demoLive(t, { payments });
  said(demo, "user", "Can I pay for the cake now?", 2000);
  demo.receive(toolCall("send_demo_text", demoTextArgs("payment_link", { item: "Cake" })));
  await flush();
  assert.equal(outputOf(demo).needs_consent, true);
  said(demo, "assistant", `Sure. ${TEXT_CONSENT_SCRIPT}`, 4000);
  said(demo, "user", "Yes, go ahead.", 12_000);
  demo.receive(toolCall("send_demo_text", demoTextArgs("payment_link", { item: "Cake" }))); // before it speaks again
  await flush();
  assert.equal(outputOf(demo).ok, true);
  assert.match(texts[0].body, /pay for Cake \(\$1\.00 sample deposit\) here: https:\/\/buy\.stripe\.com\/test_1/);
});

test("demo agents offer to text a payment link, with the sample deposit when no price is stated", () => {
  const session = demoSession(testConfig(), { brief: sampleBrief(), website: "joescoffee.com" }, { paymentLinks: true });
  assert.match(session.instructions, /If you'd like to pay now, I can text you a secure payment link\./);
  assert.match(session.instructions, /\$1\.00 sample deposit[^.]*never make up a price or wait for the team to price it/);
  assert.match(session.delegation.responses.instructions, /never refuse or defer a payment link because of the price/);
});

test("a 'no' to the consent script doesn't count as a yes", async (t) => {
  const ctx = setup(t, { payments: fakePayments() });
  ctx.startLive();
  said(ctx.live, "assistant", TEXT_CONSENT_SCRIPT, 0);
  said(ctx.live, "user", "Yeah, no, please don't.", 5000);
  said(ctx.live, "assistant", "No problem.", 6000);
  ctx.live.receive(toolCall("start_business_demo", { website: "joescoffee.com", details: "" }));
  await flush();
  openSession(ctx.sockets[1], "live_demo");
  ctx.sockets[1].receive({ type: "session.output_audio.delta", delta: voiced });
  handOver(ctx.live);
  quietFor(t, 1_000);
  assert.equal(ctx.live.readyState, 3);
  ctx.sockets[1].receive(toolCall("send_demo_text", demoTextArgs("confirmation", { details: "Table for 2" })));
  await flush();
  assert.equal(outputOf(ctx.sockets[1]).ok, false);
});

test("a yes said just as Mia hands over to the demo still counts", async (t) => {
  const ctx = setup(t, { payments: fakePayments() });
  ctx.startLive();
  ctx.live.receive(toolCall("start_business_demo", { website: "joescoffee.com", details: "" }));
  await flush();
  said(ctx.live, "assistant", `${TEXT_CONSENT_SCRIPT} Oh, it's ready: here's Sam.`, 0);
  openSession(ctx.sockets[1], "live_demo");
  ctx.sockets[1].receive({ type: "session.output_audio.delta", delta: voiced });
  ctx.live.receive({ type: "session.output_audio.delta", delta: voiced });
  said(ctx.live, "user", "Yes, sure.", 9000); // the switch comes before Mia speaks again
  quietFor(t, 1_000);
  assert.equal(ctx.live.readyState, 3, "switched to the demo agent");
  ctx.sockets[1].receive(toolCall("send_demo_text", demoTextArgs("confirmation", { details: "Table for 2" })));
  await flush();
  assert.equal(outputOf(ctx.sockets[1]).ok, true);
  assert.equal(ctx.texts.length, 1);
});

test("the switch into the demo waits for Mia's hand-over line, not a pause mid-script", async (t) => {
  const ctx = setup(t, { payments: fakePayments() });
  const { live, sockets, texts } = ctx;
  ctx.startLive();
  live.receive(toolCall("start_business_demo", { website: "joescoffee.com", details: "" }));
  await flush();
  const demo = sockets[1];
  openSession(demo, "live_demo");
  demo.receive({ type: "session.output_audio.delta", delta: voiced }); // its greeting, ready
  said(live, "assistant", "It takes a few seconds. I can text that to the number you're calling from.", 1000);
  live.receive({ type: "session.output_audio.delta", delta: voiced });
  quietFor(t, 1_200); // Mia pauses between sentences
  assert.equal(live.readyState, 1, "a pause isn't the hand-over");
  said(live, "assistant", ` ${TEXT_CONSENT_SCRIPT}`, 1000);
  said(live, "user", "Yes please. Most people call us about cake orders.", 9000);
  quietFor(t, 1_000);
  assert.equal(live.readyState, 1, "they get to answer");
  said(live, "assistant", "Got it, cake orders. I'm connecting you to Sam now.", 12_000);
  live.receive({ type: "session.output_audio.delta", delta: voiced });
  quietFor(t, 1_000);
  assert.equal(live.readyState, 3, "switched after the hand-over line");
  assert.match(demo.ofType("session.instructions.append")[0].content, /Updated notes[\s\S]*Them: Yes please\. Most people call us about cake orders\./);
  demo.receive(toolCall("send_demo_text", demoTextArgs("confirmation", { details: "Cake for Saturday" })));
  await flush();
  assert.equal(outputOf(demo).ok, true, "their yes counted");
  assert.equal(texts.length, 1);
});

test("if Mia never says the hand-over line, the demo starts at a long pause", async (t) => {
  const { live, sockets } = await intoDemo(t);
  openSession(sockets[1], "live_demo");
  sockets[1].receive({ type: "session.output_audio.delta", delta: voiced });
  for (let elapsed = 0; elapsed < 45_000; elapsed += 1_000) {
    live.receive({ type: "session.output_audio.delta", delta: voiced }); // talking, with short pauses
    quietFor(t, 1_000);
  }
  assert.equal(live.readyState, 1, "never mid-sentence, even past the grace time");
  quietFor(t, 2_000);
  assert.equal(live.readyState, 3);
});

test("what the caller tells Mia while the demo builds shapes the demo agent", async (t) => {
  let build;
  const ctx = setup(t, { makeBrief: () => new Promise((resolve) => (build = resolve)) });
  ctx.startLive();
  said(ctx.live, "user", "It's joescoffee.com", 0);
  ctx.live.receive(toolCall("start_business_demo", { website: "joescoffee.com", details: "" }));
  await flush();
  said(ctx.live, "assistant", `It takes a few seconds. ${TEXT_CONSENT_SCRIPT}`, 1000);
  said(ctx.live, "user", "Yes.", 9000);
  said(ctx.live, "assistant", "What do customers usually call you about?", 10_000);
  said(ctx.live, "user", "Mostly catering orders for offices.", 13_000);
  build({ brief: sampleBrief() });
  await flush();
  await flush();
  openSession(ctx.sockets[1], "live_demo");
  const { instructions } = ctx.sockets[1].ofType("session.start")[0].session;
  assert.match(instructions, /Mia: What do customers usually call you about\?\nThem: Mostly catering orders for offices\./);
  assert.doesNotMatch(instructions, /Message and data rates|joescoffee\.com\nThem/, "not the consent script, nor what came before the build");
});

test("after DEMO_MAX_TURNS caller turns, the agent answers, hands back, and Mia is already waiting", async (t) => {
  const { demo, sockets, live } = await demoLive(t, { env: { DEMO_MAX_TURNS: "2" } });
  said(demo, "assistant", "Thanks for calling Joe's Coffee.", 0);
  said(demo, "user", "Do you have oat milk?", 2000);
  said(demo, "assistant", "We do.", 4000);
  assert.equal(demo.ofType("session.instructions.append").length, 0);
  said(demo, "user", "And are you open Sunday?", 6000);
  assert.match(demo.ofType("session.instructions.append")[0].content, /last question for this demo/);
  assert.equal(sockets.length, 3, "Mia's session opens while the agent answers");
  const mia = sockets[2];
  openSession(mia, "live_3");
  mia.receive({ type: "session.output_audio.delta", delta: voiced });
  quietFor(t, 3_000);
  assert.equal(demo.readyState, 1, "the agent gets to answer first");
  said(demo, "assistant", "Yes, 7 to 3. I'll hand you back to Mia now.", 8000);
  demo.receive({ type: "session.output_audio.delta", delta: voiced });
  quietFor(t, 1_000);
  assert.equal(demo.readyState, 3, "then Mia takes over");
  assert.equal(live.readyState, 3);
});

test("if the session opened early fails, the switch opens it again instead of dropping the call", async (t) => {
  const { sockets, live, twilio } = await intoDemo(t);
  sockets[1].emit("error", new Error("boom"));
  handOver(live);
  quietFor(t, 1_000);
  assert.equal(sockets.length, 3);
  assert.equal(live.readyState, 3);
  assert.equal(twilio.readyState, 1, "the call carries on");
  openSession(sockets[2], "live_demo_again");
  assert.match(sockets[2].ofType("session.start")[0].session.instructions, /You are Sam/);
});

test("hanging up mid-demo ends the demo so later texts go to Mia", async (t) => {
  const { twilio, sockets, demos } = await intoDemo(t);
  quietFor(t, 7_000);
  openSession(sockets[1], "live_demo");
  twilio.receive({ event: "stop" });
  assert.equal(demos.store.active(caller), null);
  assert.equal(sockets[1].readyState, 3);
});

test("a text sent to the number mid-call is passed to the live session", (t) => {
  const { live, liveCalls, twilio, threads, startLive } = setup(t);
  startLive();
  liveCalls.get(caller).deliverText("joescoffee.com");
  const note = live.ofType("session.instructions.append").at(-1);
  assert.equal(note.delegation_id, null);
  assert.match(note.content, /texted this number during the call: "joescoffee\.com"/);
  twilio.receive({ event: "stop" });
  assert.equal(liveCalls.has(caller), false);
  assert.match(threads.get(caller).at(-1).text, /\[texted\] joescoffee\.com/);
});

test("hidden caller IDs get no shared memory, no mid-call texts and no demo", async (t) => {
  const { live, threads, liveCalls, twilio, startLive } = setup(t, { from: "anonymous" });
  threads.add("anonymous", "user", "My secret project is called Falcon", "call");
  startLive();
  const session = live.ofType("session.start")[0].session;
  assert.doesNotMatch(session.instructions, /Falcon/, "another hidden caller's words never leak in");
  assert.match(session.instructions, /This caller's number is hidden/);
  assert.match(session.input[0].content[0].text, /Hi, this is Mia/, "greeted as a new caller");
  assert.equal(liveCalls.size, 0);

  live.receive(toolCall("start_business_demo", { website: "joescoffee.com", details: "" }));
  await flush();
  const output = JSON.parse(live.ofType("response.item.create").at(-1).item.output);
  assert.equal(output.ok, false);
  assert.match(output.reason, /caller ID/);

  live.receive({ type: "session.input_transcript.delta", delta: "I run a bakery", start_ms: 1000 });
  twilio.receive({ event: "stop" });
  assert.equal(threads.get("anonymous").length, 1, "nothing from this call was saved");
});

test("helpers", () => {
  assert.equal(isVoiced(voiced), true);
  assert.equal(isVoiced(silent), false);
  assert.deepEqual(cleanTranscript([{ role: "user", text: " . ", channel: "call" }]), []);
  let clock = 0;
  const registry = createCallRegistry({ ttlMs: 10, now: () => clock });
  const token = registry.register({ from: caller });
  assert.equal(registry.claim(token).from, caller);
  assert.equal(registry.claim(token), null, "tokens are single-use");
  const stale = registry.register({ from: caller });
  clock = 20;
  assert.equal(registry.claim(stale), null, "tokens expire");
});

test("Mia knows Moowo's packages, starting prices and clients, without promising results", () => {
  const { instructions, delegation } = phoneSession(testConfig());
  for (const text of [instructions, delegation.responses.instructions]) {
    assert.match(text, /Brand Studio, \$5,000 a month/);
    assert.match(text, /Content Engine, \$8,000 a month/);
    assert.match(text, /Growth Partnership, \$12,000 a month/);
    assert.match(text, /Two-month minimum/);
    assert.match(text, /Blue North Medical Group and Cherylxxw/);
    assert.match(text, /never promise it/);
    assert.match(text, /AI UGC: .*\$1,350/);
    assert.match(text, /Creator UGC/);
    assert.match(text, /voice, text and social-message assistants \(like you\)/);
    assert.match(text, /Ad management, Facebook and Instagram: from \$1,000 setup/);
    assert.match(text, /Email and SMS marketing for online stores, on Klaviyo/);
  }
  assert.match(delegation.responses.instructions, /Prices only as stated in the approved knowledge/);
});
