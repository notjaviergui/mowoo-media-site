import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { CONSENT_SCRIPT_VERSION, createConsentLog, createLogConsentStore } from "../agent/consent.js";
import { createSlots } from "../agent/limits.js";
import { createThreadStore } from "../agent/memory.js";
import { bridgeCall, createCallRegistry } from "../agent/phone.js";
import { TEXT_CONSENT_SCRIPT } from "../agent/prompt.js";
import { createSmsAgent } from "../agent/sms.js";
import { createRateLimiter } from "../agent/limits.js";
import { FakeSocket, quietLog, testConfig } from "./helpers.mjs";

const caller = "+13055550123";
const moowo = "+17864630490";
const flush = () => new Promise((resolve) => setImmediate(resolve));
const said = (socket, role, text, startMs) =>
  socket.receive({ type: role === "user" ? "session.input_transcript.delta" : "session.output_transcript.delta", delta: text, start_ms: startMs });
const toolCall = (name, args = {}) => ({
  type: "response.event",
  delegation_id: "item_1",
  event: {
    type: "response.output_item.done",
    item: { type: "function_call", call_id: `call_${name}`, name, arguments: JSON.stringify(args) },
  },
});
const outputOf = (socket) => JSON.parse(socket.ofType("response.item.create").at(-1).item.output);

const memoryStore = () => {
  const saved = [];
  return { saved, save: async (record) => saved.push(record) };
};

function call(t, { from = caller, store = memoryStore(), log = quietLog } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const registry = createCallRegistry();
  const threads = createThreadStore();
  const texts = [];
  const twilio = new FakeSocket();
  const live = new FakeSocket();
  const consentLog = createConsentLog({ store, log, now: () => Date.parse("2026-12-08T15:00:00Z") });
  bridgeCall({
    twilio,
    config: testConfig(),
    registry,
    slots: createSlots(2),
    threads,
    optedOut: new Set(),
    sendSms: async (message) => texts.push(message),
    consentLog,
    connect: () => live,
    log,
  });
  const token = registry.register({ from, to: moowo, callSid: "CA123" });
  twilio.receive({ event: "start", start: { streamSid: "MZ1", customParameters: { token } } });
  live.emit("open");
  live.receive({ type: "session.started", session: { id: "live_1" } });
  return { twilio, live, threads, texts, store };
}

test("a yes to the consent script is stored with the call, the script version and both turns", async (t) => {
  const { live, store, texts } = call(t);
  said(live, "assistant", `Sure. ${TEXT_CONSENT_SCRIPT}`, 0);
  said(live, "user", "Yes, please.", 9000);
  said(live, "assistant", "Great, sending it now.", 10_000);
  said(live, "assistant", " Anything else?", 10_500); // more of the same turn: still one record
  await flush();
  assert.deepEqual(store.saved, [
    {
      at: "2026-12-08T15:00:00.000Z",
      type: "sms_consent",
      decision: "yes",
      channel: "call",
      callerNumber: caller,
      moowoNumber: moowo,
      callSid: "CA123",
      agent: "Mia",
      scriptVersion: CONSENT_SCRIPT_VERSION,
      askedText: `Sure. ${TEXT_CONSENT_SCRIPT}`,
      answerText: "Yes, please.",
      source: "transcript",
    },
  ]);
  live.receive(toolCall("send_text", { message: "Email us at hello@moowomedia.com – Mia, Moowo" }));
  await flush();
  assert.equal(texts.length, 1);
  assert.equal(store.saved.length, 1, "the text after a recorded yes adds no second record");
});

test("a no is stored too, and nothing is texted", async (t) => {
  const { live, store, texts, threads, twilio } = call(t);
  said(live, "assistant", TEXT_CONSENT_SCRIPT, 0);
  said(live, "user", "No thanks.", 9000);
  said(live, "assistant", "No problem, our email is hello at moowo media dot com.", 10_000);
  await flush();
  assert.equal(store.saved.length, 1);
  assert.equal(store.saved[0].decision, "no");
  assert.equal(store.saved[0].answerText, "No thanks.");
  twilio.receive({ event: "stop" });
  assert.ok(threads.get(caller).length > 0, "the call itself is remembered");
  const memory = JSON.stringify(threads.get(caller));
  assert.doesNotMatch(memory, /sms_consent|sha256:|CA123/, "consent records stay out of Mia's 24-hour memory");
  assert.equal(texts.length, 0);
});

test("a text sent without a yes the server heard is still recorded", async (t) => {
  const { live, store } = call(t);
  said(live, "assistant", TEXT_CONSENT_SCRIPT, 0);
  said(live, "user", "Mm-hm, that works.", 9000);
  live.receive(toolCall("send_booking_link"));
  await flush();
  assert.equal(store.saved.length, 1);
  assert.equal(store.saved[0].decision, "yes");
  assert.equal(store.saved[0].source, "text_sent");
  assert.equal(store.saved[0].answerText, "Mm-hm, that works.");
});

test("a failing consent store never affects the call", async (t) => {
  const errors = [];
  const log = { ...quietLog, error: (line) => errors.push(line) };
  for (const store of [
    { save: async () => Promise.reject(new Error("store offline")) },
    {
      save() {
        throw new Error("store offline");
      },
    },
  ]) {
    errors.length = 0;
    const { live, texts } = call(t, { store, log });
    said(live, "assistant", TEXT_CONSENT_SCRIPT, 0);
    said(live, "user", "Yes.", 9000);
    said(live, "assistant", "Great, sending it now.", 10_000);
    live.receive(toolCall("send_text", { message: "Email us at hello@moowomedia.com – Mia, Moowo" }));
    await flush();
    assert.equal(outputOf(live).ok, true, "the text still goes out");
    assert.equal(texts.length, 1);
    assert.match(errors.join("\n"), /\[consent\] could not store a sms_consent record: store offline/);
    t.mock.timers.reset();
  }
});

test("hidden caller IDs can't be texted, so nothing is recorded for them", async (t) => {
  const { live, store } = call(t, { from: "anonymous" });
  said(live, "assistant", TEXT_CONSENT_SCRIPT, 0);
  said(live, "user", "Yes.", 9000);
  said(live, "assistant", "Okay.", 10_000);
  await flush();
  assert.equal(store.saved.length, 0);
});

test("STOP and START by text are recorded", async () => {
  const store = memoryStore();
  const sms = createSmsAgent({
    config: testConfig(),
    threads: createThreadStore(),
    optedOut: new Set(),
    limiter: createRateLimiter({ limit: 20, windowMs: 3_600_000 }),
    reply: async () => ({ text: "", calls: [] }),
    sendSms: async () => {},
    consentLog: createConsentLog({ store, log: quietLog }),
    log: quietLog,
  });
  assert.equal(await sms.handleInbound({ from: caller, to: moowo, body: " stop ", messageSid: "SM1" }), "opted_out");
  assert.equal(await sms.handleInbound({ from: caller, to: moowo, body: "START", messageSid: "SM2" }), "opted_in");
  await flush();
  assert.deepEqual(
    store.saved.map(({ at, ...record }) => record),
    [
      { type: "sms_opt_out", channel: "sms", callerNumber: caller, moowoNumber: moowo, messageSid: "SM1", keyword: "STOP" },
      { type: "sms_opt_in", channel: "sms", callerNumber: caller, moowoNumber: moowo, messageSid: "SM2", keyword: "START" },
    ],
  );
});

test("the script version is the sha256 of the script Mia reads", () => {
  assert.equal(CONSENT_SCRIPT_VERSION, `sha256:${createHash("sha256").update(TEXT_CONSENT_SCRIPT).digest("hex")}`);
});

test("by default each record is one tagged JSON line in the server log", async () => {
  const lines = [];
  const consentLog = createConsentLog({ store: createLogConsentStore({ info: (line) => lines.push(line) }), log: quietLog });
  assert.equal(await consentLog.record({ type: "sms_consent", decision: "yes", askedText: "x".repeat(5000) }), true);
  assert.match(lines[0], /^\[consent\] \{"at":"[^"]+Z","type":"sms_consent","decision":"yes","askedText":"x{2000}"\}$/);
});
