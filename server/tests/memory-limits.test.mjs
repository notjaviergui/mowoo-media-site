import test from "node:test";
import assert from "node:assert/strict";
import { createThreadStore } from "../agent/memory.js";
import { createRateLimiter, createSlots, takeAll } from "../agent/limits.js";
import { instructionsFor, greetingInput } from "../agent/prompt.js";
import { loadConfig, originAllowed } from "../agent/config.js";

test("origins: the site, and any localhost port for development", () => {
  const config = loadConfig({});
  assert.equal(originAllowed(config, "https://www.moowomedia.com"), true);
  assert.equal(originAllowed(config, "http://localhost:5180"), true);
  assert.equal(originAllowed(config, "http://localhost:5180.evil.com"), false);
  assert.equal(originAllowed(config, "http://localhost.evil.com"), false);
  assert.equal(originAllowed(config, "https://evil.example"), false);
  assert.equal(originAllowed(config, undefined), false);
});

test("threads keep recent turns per number and expire them", () => {
  let clock = 0;
  const threads = createThreadStore({ ttlMs: 1000, maxTurns: 3, now: () => clock });
  threads.add("+13055550123", "user", "  hi  ", "text");
  threads.add("+13055550123", "assistant", "hello", "text");
  threads.add("+13055550123", "user", "", "text");
  assert.deepEqual(
    threads.get("+13055550123").map((turn) => turn.text),
    ["hi", "hello"],
  );
  threads.add("+13055550123", "user", "a", "call");
  threads.add("+13055550123", "user", "b", "call");
  assert.deepEqual(
    threads.get("+13055550123").map((turn) => turn.text),
    ["hello", "a", "b"],
  );
  clock = 1500;
  assert.deepEqual(threads.get("+13055550123"), []);
  assert.equal(threads.size, 0);
});

test("rate limiter allows a fixed number of hits per window", () => {
  let clock = 0;
  const limiter = createRateLimiter({ limit: 2, windowMs: 100, now: () => clock });
  assert.equal(limiter.take("a"), true);
  assert.equal(limiter.take("a"), true);
  assert.equal(limiter.take("a"), false);
  assert.equal(limiter.take("b"), true);
  clock = 150;
  assert.equal(limiter.take("a"), true);
});

test("takeAll takes from every limiter or from none", () => {
  const perNumber = createRateLimiter({ limit: 5, windowMs: 60_000 });
  const total = createRateLimiter({ limit: 1, windowMs: 60_000 });
  assert.equal(perNumber.has("a"), true);
  assert.equal(takeAll([[perNumber, "a"], [total, "all"]]), true);
  assert.equal(takeAll([[perNumber, "a"], [total, "all"]]), false);
  for (let i = 0; i < 4; i += 1) assert.equal(perNumber.take("a"), true, "the failed takeAll used nothing");
  assert.equal(perNumber.has("a"), false);
});

test("slots cap concurrent sessions and release once", () => {
  const slots = createSlots(1);
  const release = slots.acquire();
  assert.equal(slots.acquire(), null);
  release();
  release();
  assert.equal(slots.used, 0);
  assert.ok(slots.acquire());
});

test("each channel gets the shared persona plus its own notes and history", () => {
  const phone = instructionsFor("phone", [{ role: "user", text: "Do you do TikTok?", channel: "text" }]);
  assert.match(phone, /You are Mia/);
  assert.match(phone, /Channel: phone call/);
  assert.match(phone, /Them \(text\): Do you do TikTok\?/);
  assert.match(instructionsFor("sms"), /under 300 characters/);
  for (const channel of ["sms", "phone"]) {
    assert.match(instructionsFor(channel), /Stripe test payment links are something the business demo shows/);
    assert.match(instructionsFor(channel), /don't send them to email/);
  }
  assert.match(instructionsFor("web"), /cannot send texts/);
  assert.throws(() => instructionsFor("fax"));
  assert.match(greetingInput(false).content[0].text, /Hi, this is Mia/);
  assert.match(greetingInput(true).content[0].text, /earlier/);
});
