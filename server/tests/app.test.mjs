import test from "node:test";
import assert from "node:assert/strict";
import twilio from "twilio";
import { createApp } from "../app.js";
import { createWebCallHandler, webSession } from "../agent/web.js";
import { createRateLimiter } from "../agent/limits.js";
import { quietLog, testConfig } from "./helpers.mjs";

async function serve(t, app) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

// Signs as Twilio would, against the public URL the server is configured with.
const signed = (path, params) => ({
  method: "POST",
  headers: {
    "Content-Type": "application/x-www-form-urlencoded",
    "X-Twilio-Signature": twilio.getExpectedTwilioSignature("token", `https://agent.example.com${path}`, params),
  },
  body: new URLSearchParams(params),
});

test("Twilio webhooks reject unsigned or wrongly signed requests", async (t) => {
  const { app } = createApp(testConfig(), { log: quietLog, sms: { handleInbound: async () => "replied" } });
  const base = await serve(t, app);
  const params = { From: "+13055550123", To: "+17864630490", CallSid: "CA1" };
  assert.equal((await fetch(`${base}/twilio/voice`, { method: "POST", body: new URLSearchParams(params) })).status, 403);
  const tampered = signed("/twilio/voice", params);
  tampered.body = new URLSearchParams({ ...params, From: "+19995550000" });
  assert.equal((await fetch(`${base}/twilio/voice`, tampered)).status, 403);
});

test("an incoming call gets a media stream with a one-time token", async (t) => {
  const { app, registry } = createApp(testConfig(), { log: quietLog });
  const base = await serve(t, app);
  const response = await fetch(`${base}/twilio/voice`, signed("/twilio/voice", { From: "+13055550123", To: "+17864630490", CallSid: "CA1" }));
  const twiml = await response.text();
  assert.equal(response.status, 200);
  assert.match(twiml, /<Connect><Stream url="wss:\/\/agent\.example\.com\/twilio\/media">/);
  const token = twiml.match(/name="token" value="([^"]+)"/)[1];
  assert.equal(registry.claim(token).from, "+13055550123");
});

test("calls get a polite message when voice isn't configured", async (t) => {
  const { app } = createApp(testConfig({ OPENAI_API_KEY: "" }), { log: quietLog });
  const base = await serve(t, app);
  const twiml = await (await fetch(`${base}/twilio/voice`, signed("/twilio/voice", { From: "+13055550123" }))).text();
  assert.match(twiml, /<Say>.*hello at moowo media/);
  assert.match(twiml, /<Hangup\/>/);
});

test("calls are limited per number, hidden caller IDs share one limit, and there's a daily total", async (t) => {
  const { app } = createApp(
    testConfig({ CALLS_PER_NUMBER_PER_HOUR: "2", CALLS_PER_NUMBER_PER_DAY: "3", CALLS_PER_DAY: "5" }),
    { log: quietLog },
  );
  const base = await serve(t, app);
  const call = async (From) => (await fetch(`${base}/twilio/voice`, signed("/twilio/voice", { From, CallSid: "CA1" }))).text();
  const connected = /<Connect><Stream/;

  assert.match(await call("+13055550123"), connected);
  assert.match(await call("+13055550123"), connected);
  const third = await call("+13055550123");
  assert.doesNotMatch(third, connected);
  assert.match(third, /already talked with this number a lot today/);

  assert.match(await call("anonymous"), connected);
  assert.match(await call("+266696687"), connected, "Twilio's keypad spelling of ANONYMOUS");
  assert.match(await call("+7378742833"), /already talked with this number/, "RESTRICTED shares the hidden-caller limit");

  assert.match(await call("+13055550999"), connected);
  const overDaily = await call("+13055550888");
  assert.match(overDaily, /can't take calls right now/, "the day's total is used up");
});

test("webhooks are refused when Twilio isn't configured", async (t) => {
  const { app } = createApp(testConfig({ TWILIO_AUTH_TOKEN: "" }), { log: quietLog });
  const base = await serve(t, app);
  assert.equal((await fetch(`${base}/twilio/sms`, { method: "POST", body: new URLSearchParams({ Body: "hi" }) })).status, 503);
});

test("an incoming text is acknowledged at once and handed to Mia", async (t) => {
  const inbound = [];
  const { app } = createApp(testConfig(), {
    log: quietLog,
    sms: { handleInbound: async (message) => inbound.push(message) && "replied" },
  });
  const base = await serve(t, app);
  const response = await fetch(`${base}/twilio/sms`, signed("/twilio/sms", { From: "+13055550123", To: "+17864630490", Body: "Hi Mia", NumMedia: "0", MessageSid: "SM1" }));
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<Response\/>/);
  assert.deepEqual(inbound, [{ from: "+13055550123", to: "+17864630490", body: "Hi Mia", numMedia: "0", messageSid: "SM1" }]);
});

test("health check reports configuration without exposing secrets", async (t) => {
  const { app } = createApp(testConfig(), { log: quietLog });
  const base = await serve(t, app);
  const health = await (await fetch(`${base}/healthz`)).json();
  assert.deepEqual(health, { ok: true, voiceModel: "gpt-live-1.1", openai: true, twilio: true, publicBaseUrl: true, paymentLinks: false, connect: false, review: false });
});

test("browser demo: only allowed origins can start a GPT-Live WebRTC session", async (t) => {
  const config = testConfig();
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init });
    return new Response(JSON.stringify({ session: { id: "live_web1" }, transport: { type: "webrtc", sdp: "v=0 answer" } }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  };
  const hangups = [];
  const handler = createWebCallHandler({
    config,
    limiter: createRateLimiter({ limit: 5, windowMs: 60_000 }),
    budget: createRateLimiter({ limit: 1, windowMs: 60_000 }),
    fetchImpl,
    log: quietLog,
    timers: { setTimeout: (fn, ms) => hangups.push({ fn, ms }) },
  });
  const { app } = createApp(config, { log: quietLog, startWebCall: handler });
  const base = await serve(t, app);
  const post = (origin, body = "v=0 offer") =>
    fetch(`${base}/api/agent/call`, { method: "POST", headers: { "Content-Type": "application/sdp", Origin: origin }, body });

  assert.equal((await post("https://evil.example")).status, 403);
  assert.equal((await post("https://www.moowomedia.com", "not sdp")).status, 400);
  const ok = await post("https://www.moowomedia.com");
  assert.equal(ok.status, 201);
  assert.equal(await ok.text(), "v=0 answer");
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://www.moowomedia.com");
  const sent = JSON.parse(requests[0].init.body);
  assert.equal(requests[0].url, "https://api.openai.com/v1/live/sessions");
  assert.deepEqual(sent.transport, { type: "webrtc", sdp: "v=0 offer" });
  assert.equal(sent.session.model, "gpt-live-1.1");
  assert.equal(sent.session.audio.format, undefined, "WebRTC negotiates its own format");
  assert.equal((await post("https://www.moowomedia.com")).status, 503, "site-wide hourly budget spent");

  assert.equal(hangups[0].ms, config.maxWebSeconds * 1000);
  await hangups[0].fn();
  assert.equal(requests.at(-1).url, "https://api.openai.com/v1/live/sessions/live_web1/hangup");
});

test("browser demo: a daily site-wide cap, which doesn't use up a visitor's own quota", async () => {
  const visitor = createRateLimiter({ limit: 2, windowMs: 60_000 });
  const handler = createWebCallHandler({
    config: testConfig(),
    limiter: visitor,
    budget: createRateLimiter({ limit: 10, windowMs: 60_000 }),
    daily: createRateLimiter({ limit: 1, windowMs: 60_000 }),
    fetchImpl: async () =>
      new Response(JSON.stringify({ session: { id: "live_web1" }, transport: { sdp: "v=0 answer" } }), { status: 201 }),
    log: quietLog,
    timers: { setTimeout: () => {} },
  });
  const statuses = [];
  const res = {
    status(code) {
      statuses.push(code);
      return this;
    },
    json: () => {},
    set() {
      return this;
    },
    type() {
      return this;
    },
    send: () => {},
  };
  const req = { ip: "203.0.113.9", body: "v=0 offer", get: () => "https://moowomedia.com" };
  await handler(req, res);
  await handler(req, res);
  assert.deepEqual(statuses, [201, 503]);
  assert.equal(visitor.has(req.ip), true, "the refused attempt didn't count against the visitor");
});

test("web sessions carry the web persona and no tools", () => {
  const session = webSession(testConfig());
  assert.match(session.instructions, /Channel: website voice demo/);
  assert.equal(session.delegation, undefined);
});
