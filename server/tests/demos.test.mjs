import test from "node:test";
import assert from "node:assert/strict";
import { CrawlError } from "../agent/crawl.js";
import { createDemoService, createDemoStore, hostOf } from "../agent/demos.js";
import { briefText, isThin } from "../agent/brief.js";
import { quietLog, sampleBrief, sampleCrawl, testConfig } from "./helpers.mjs";

const number = "+13055550123";

function service({ crawl, makeBrief, store, env } = {}) {
  const crawled = [];
  const demos = createDemoService({
    config: testConfig(env),
    store: store ?? createDemoStore({ sweepMs: 0 }),
    crawl:
      crawl ??
      (async (website) => {
        crawled.push(website);
        return sampleCrawl(hostOf(website));
      }),
    makeBrief: makeBrief ?? (async () => ({ brief: sampleBrief() })),
    log: quietLog,
  });
  return { demos, crawled };
}

test("demos are deleted 30 minutes after they're created, and expiry is reported", () => {
  let clock = 0;
  const expired = [];
  const store = createDemoStore({ now: () => clock, sweepMs: 0, onExpire: (key, demo) => expired.push([key, demo.active]) });
  store.put(number, { website: "joescoffee.com", brief: sampleBrief() });
  store.addTurn(number, "user", "Do you have oat milk?");
  clock = 29 * 60_000;
  assert.equal(store.active(number).turns.length, 1);
  clock = 30 * 60_000;
  assert.equal(store.get(number), null);
  assert.equal(store.size, 0);
  assert.deepEqual(expired, [[number, true]]);

  store.put("+13055550999", { website: "a.com", brief: sampleBrief() });
  store.end("+13055550999");
  clock += 31 * 60_000;
  store.sweep();
  assert.equal(store.size, 0);
  assert.deepEqual(expired.at(-1), ["+13055550999", false]);
});

test("a demo can be ended and resumed with a fresh conversation", () => {
  const store = createDemoStore({ sweepMs: 0 });
  store.put(number, { website: "joescoffee.com", brief: sampleBrief() });
  for (let i = 0; i < 45; i += 1) store.addTurn(number, "user", `message ${i}`);
  assert.equal(store.get(number).turns.length, 40, "turns are capped");
  store.end(number);
  assert.equal(store.active(number), null);
  assert.equal(store.resume(number).turns.length, 0);
  assert.ok(store.active(number));
});

test("starting a demo crawls the site, builds a brief and stores it", async () => {
  const { demos, crawled } = service();
  const result = await demos.start({ number, website: "JoesCoffee dot com", channel: "text" });
  assert.equal(result.ok, true);
  assert.deepEqual(crawled, ["JoesCoffee dot com"]);
  assert.equal(result.demo.website, "joescoffee.com");
  assert.equal(result.demo.brief.agentName, "Sam");
  assert.equal(demos.store.active(number).channel, "text");
});

test("asking again for the same site reuses the demo without crawling again", async () => {
  const { demos, crawled } = service();
  await demos.start({ number, website: "joescoffee.com" });
  const again = await demos.start({ number, website: "https://www.joescoffee.com/" });
  assert.equal(again.reused, true);
  const retry = await demos.start({ number, website: "" });
  assert.equal(retry.reused, true);
  assert.equal(crawled.length, 1);
});

test("demos are limited per number per day", async () => {
  const { demos } = service({ env: { DEMOS_PER_NUMBER_PER_DAY: "2" } });
  assert.equal((await demos.start({ number, website: "one.com" })).ok, true);
  assert.equal((await demos.start({ number, website: "two.com" })).ok, true);
  const third = await demos.start({ number, website: "three.com" });
  assert.equal(third.code, "limit");
});

test("the site-wide daily demo cap answers 'fully booked' without using anyone's own allowance", async () => {
  const { demos } = service({ env: { DEMOS_PER_DAY: "1", DEMOS_PER_NUMBER_PER_DAY: "2" } });
  assert.equal((await demos.start({ number, website: "one.com" })).ok, true);
  const full = await demos.start({ number: "+13055550999", website: "two.com" });
  assert.equal(full.code, "capacity");
  assert.match(full.reason, /fully booked/);
});

test("one demo is built at a time per number", async () => {
  let finish;
  const { demos } = service({ crawl: () => new Promise((resolve) => (finish = resolve)) });
  const first = demos.start({ number, website: "joescoffee.com" });
  assert.equal((await demos.start({ number, website: "other.com" })).code, "busy");
  finish(sampleCrawl());
  assert.equal((await first).ok, true);
});

test("private, metadata and malformed addresses are refused without crawling", async () => {
  const { demos, crawled } = service();
  for (const website of ["http://169.254.169.254/latest/meta-data", "127.0.0.1", "localhost", "ftp://files.com", "not a site"]) {
    const result = await demos.start({ number, website, details: "" });
    assert.equal(result.ok, false, website);
    assert.equal(result.thin, undefined, website);
  }
  assert.equal(crawled.length, 0);
});

test("an unreadable site goes to the brief maker with its domain, which searches or asks for details", async () => {
  const briefs = [];
  let found = false;
  const { demos } = service({
    crawl: async () => {
      throw new CrawlError("http_403", "That website returned an error.");
    },
    makeBrief: async (input) => {
      briefs.push(input);
      return found || input.details ? { brief: sampleBrief(), source: "search" } : { thin: true };
    },
  });
  const first = await demos.start({ number, website: "https://www.JoesCoffee.com/menu" });
  assert.equal(first.thin, true, "nothing found: ask the person");
  const second = await demos.start({ number, website: "joescoffee.com", details: "Coffee shop in Miami, open 7 to 3" });
  assert.equal(second.ok, true);
  assert.deepEqual(briefs, [
    { crawl: null, details: "", website: "joescoffee.com" },
    { crawl: null, details: "Coffee shop in Miami, open 7 to 3", website: "joescoffee.com" },
  ]);
  found = true;
  const other = service({
    crawl: async () => {
      throw new CrawlError("timeout", "The website took too long to respond.");
    },
    makeBrief: async () => ({ brief: sampleBrief(), source: "search" }),
  });
  const searched = await other.demos.start({ number, website: "hims.com" });
  assert.equal(searched.ok, true, "search found the business: no questions needed");
  assert.equal(searched.demo.website, "hims.com");
  const blocked = await service({
    crawl: async () => {
      throw new CrawlError("blocked", "That address isn't a public website.");
    },
  }).demos.start({ number, website: "rebind.example.com", details: "anything" });
  assert.equal(blocked.code, "blocked", "a refused address never falls back");
});

test("thin, declined and failed briefs are reported, not stored", async () => {
  for (const [makeBrief, code] of [
    [async () => ({ thin: true }), "thin"],
    [async () => ({ declined: true, reason: "content" }), "declined"],
    [async () => { throw new Error("brief_500"); }, "error"],
  ]) {
    const { demos } = service({ makeBrief });
    const result = await demos.start({ number, website: "joescoffee.com" });
    assert.equal(result.code, code);
    assert.equal(demos.store.size, 0);
  }
});

test("brief helpers", () => {
  assert.equal(isThin({ crawl: { chars: 100, structured: [] }, details: "" }), true);
  assert.equal(isThin({ crawl: { chars: 100, structured: [{}] } }), false);
  assert.equal(isThin({ crawl: null, details: "We sell bikes" }), false);
  const text = briefText(sampleBrief(), "joescoffee.com");
  assert.match(text, /Business: Joe's Coffee/);
  assert.match(text, /Q: Do you have oat milk\? A: Yes/);
  assert.match(text, /Not stated on the site .*Parking/);
  assert.equal(hostOf("https://www.JoesCoffee.com/menu"), "joescoffee.com");
  assert.equal(hostOf("10.0.0.1"), null);
});
