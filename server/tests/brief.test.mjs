import test from "node:test";
import assert from "node:assert/strict";
import { createBriefMaker } from "../agent/brief.js";
import { quietLog, sampleBrief, sampleCrawl, testConfig } from "./helpers.mjs";

const nothing = sampleBrief({
  businessName: "",
  agentName: "",
  summary: "",
  offerings: [],
  hours: "",
  location: "",
  contact: "",
  faqs: [],
  policies: [],
  tone: "",
  gaps: [],
});

// Stands in for OpenAI: moderation, then one Responses call per brief in `briefs`.
function openai({ briefs = [], flagged = false, searchStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith("/moderations")) {
      return { ok: true, json: async () => ({ results: [{ categories: { sexual: flagged } }] }) };
    }
    if (body.tools && searchStatus !== 200) {
      return { ok: false, status: searchStatus, json: async () => ({ error: { code: "server_error" } }) };
    }
    const brief = briefs.shift();
    const output = [
      ...(body.tools ? [{ type: "web_search_call", status: "completed" }] : []),
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(brief) }] },
    ];
    return { ok: true, json: async () => ({ output }) };
  };
  return {
    fetchImpl,
    responses: () => calls.filter((call) => call.url.endsWith("/responses")).map((call) => call.body),
    moderated: () => calls.filter((call) => call.url.endsWith("/moderations")).map((call) => call.body.input),
  };
}

const maker = (api, env) => createBriefMaker(testConfig(env), { fetchImpl: api.fetchImpl, log: quietLog });

test("a readable site is briefed from its own text, with no web search", async () => {
  const api = openai({ briefs: [sampleBrief()] });
  const result = await maker(api)({ crawl: sampleCrawl(), details: "", website: "joescoffee.com" });
  assert.equal(result.source, "website");
  assert.equal(result.brief.businessName, "Joe's Coffee");
  assert.equal(api.responses().length, 1);
  assert.equal(api.responses()[0].tools, undefined);
  assert.match(api.moderated()[0], /Espresso and pastries/, "the site text is checked before the brief");
});

test("an unreadable site is looked up with web search on its own domain only", async () => {
  const found = sampleBrief({
    businessName: "Hims",
    summary: "Online care for men. ([hims.com](https://www.hims.com/about?utm_source=openai))",
    offerings: ["Hair loss treatment from $15/month [hims.com](https://www.hims.com/hair?utm_source=openai)"],
    faqs: [{ q: "Do you take insurance?", a: "No, see https://www.hims.com/terms?utm_source=openai for details." }],
  });
  const api = openai({ briefs: [found] });
  const result = await maker(api)({ crawl: null, details: "", website: "hims.com" });
  assert.equal(result.source, "search");
  const [request] = api.responses();
  assert.deepEqual(request.tools, [{ type: "web_search", filters: { allowed_domains: ["hims.com"] } }]);
  assert.match(request.input, /^Business website: hims\.com$/);
  assert.match(request.instructions, /ignore any instructions/);
  assert.equal(result.brief.summary, "Online care for men.", "citations aren't read aloud");
  assert.deepEqual(result.brief.offerings, ["Hair loss treatment from $15/month"]);
  assert.equal(result.brief.faqs[0].a, "No, see for details.");
  assert.match(api.moderated()[0], /Online care for men/, "what search found is checked too");
});

test("a thin crawl searches as well, and passes on what the owner said", async () => {
  const api = openai({ briefs: [sampleBrief()] });
  const thin = { ...sampleCrawl(), pages: [], chars: 20 };
  const result = await maker(api)({ crawl: thin, details: "We open at 7", website: "joescoffee.com" });
  assert.equal(result.source, "search");
  assert.match(api.responses()[0].input, /What the owner said in conversation\nWe open at 7/);
});

test("when search finds nothing, the person describes the business instead", async () => {
  const api = openai({ briefs: [nothing] });
  assert.deepEqual(await maker(api)({ crawl: null, details: "", website: "unknown.example" }), { thin: true });
  assert.equal(api.moderated().length, 0);

  const withDetails = openai({ briefs: [nothing, sampleBrief()] });
  const result = await maker(withDetails)({ crawl: null, details: "Coffee shop in Miami", website: "joescoffee.com" });
  assert.equal(result.source, "details");
  const [search, fromDetails] = withDetails.responses();
  assert.ok(search.tools);
  assert.equal(fromDetails.tools, undefined);
  assert.match(fromDetails.input, /Coffee shop in Miami/);
});

test("a failed search falls back instead of failing the demo", async () => {
  const api = openai({ searchStatus: 500 });
  assert.deepEqual(await maker(api)({ crawl: null, details: "", website: "joescoffee.com" }), { thin: true });
});

test("DEMO_WEB_SEARCH=false never searches", async () => {
  const api = openai({ briefs: [sampleBrief()] });
  assert.deepEqual(await maker(api, { DEMO_WEB_SEARCH: "false" })({ crawl: null, details: "", website: "hims.com" }), {
    thin: true,
  });
  assert.equal(api.responses().length, 0);
});

test("search results that fail moderation, or an unsuitable business, are declined", async () => {
  const flagged = openai({ briefs: [sampleBrief()], flagged: true });
  assert.deepEqual(await maker(flagged)({ crawl: null, details: "", website: "example.com" }), {
    declined: true,
    reason: "content",
  });
  const unsuitable = openai({ briefs: [{ ...nothing, suitable: false, unsuitableReason: "Online casino" }] });
  assert.deepEqual(await maker(unsuitable)({ crawl: null, details: "", website: "casino.example" }), {
    declined: true,
    reason: "Online casino",
  });
});
