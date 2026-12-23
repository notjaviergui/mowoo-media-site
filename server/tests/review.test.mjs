import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../app.js";
import { authorize, createR2, presign } from "../review/r2.js";
import { createReviewStore } from "../review/store.js";
import { createFakeR2 } from "./fake-r2.mjs";
import { quietLog, testConfig } from "./helpers.mjs";

const KEY = "studio-key-for-tests-0123456789";
const SITE = "https://moowomedia.com";
const DAY = 24 * 60 * 60 * 1000;

// Amazon's published examples for signing S3 requests, so the signing is checked against someone else's numbers.
// https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html and sig-v4-header-based-auth.html
const example = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  region: "us-east-1",
  now: Date.UTC(2013, 4, 24),
};

test("signed addresses match Amazon's example", () => {
  const url = presign({ method: "GET", url: "https://examplebucket.s3.amazonaws.com/test.txt", expires: 86400, ...example });
  assert.match(url, /X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/);
});

test("signed requests match Amazon's examples", () => {
  const get = authorize({ method: "GET", url: "https://examplebucket.s3.amazonaws.com/test.txt", headers: { range: "bytes=0-9" }, ...example });
  assert.match(get.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  const list = authorize({ method: "GET", url: "https://examplebucket.s3.amazonaws.com/", query: { "max-keys": "2", prefix: "J" }, ...example });
  assert.match(list.authorization, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
});

// The real server, over HTTP, with files kept in memory.
async function setUp(t, env = {}) {
  let time = Date.UTC(2026, 11, 23, 12);
  const now = () => time;
  const r2 = createFakeR2({ now });
  const endpoint = await r2.listen();
  const lines = [];
  const add = (...args) => lines.push(args.join(" "));
  const config = testConfig({
    STUDIO_CONNECT_KEY: KEY, R2_ENDPOINT: endpoint, R2_BUCKET: "reviews", R2_ACCESS_KEY_ID: "id", R2_SECRET_ACCESS_KEY: "secret-key", ...env,
  });
  const log = { info: add, warn: add, error: add };
  const store = createReviewStore({ storage: createR2(config, { now }), ttlMs: config.reviewLinkDays * DAY, now, log });
  const { app } = createApp(config, { log, reviewStore: store });
  const server = app.listen(0);
  await new Promise((done) => server.once("listening", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await r2.close();
  });
  const call = async (method, path, { body, key = KEY, headers = {} } = {}) => {
    const response = await fetch(`${base}/review${path}`, {
      method,
      headers: { ...(key && { authorization: `Bearer ${key}` }), ...(body && { "content-type": "application/json" }), ...headers },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, json: await response.json().catch(() => null) };
  };
  const page = (method, path, body) => call(method, path, { body, key: null, headers: { origin: SITE } });

  const clientID = randomUUID();
  const video = (title = "Meet the team") => ({ id: randomUUID(), title, durationSec: 20, width: 720, height: 1280, videoBytes: 5, posterBytes: 3 });
  const upload = async (uploads) => {
    for (const u of uploads) {
      assert.equal((await fetch(u.videoURL, { method: "PUT", headers: { "content-type": "video/mp4" }, body: "video" })).status, 200);
      assert.equal((await fetch(u.posterURL, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: "jpg" })).status, 200);
    }
  };
  const draft = async (videos = [video()], client = clientID) =>
    (await call("POST", "/links", { body: { clientID: client, clientName: "Luna Café", videos } })).json;
  const live = async (videos, client) => {
    const link = await draft(videos, client);
    await upload(link.uploads);
    const activated = await call("POST", `/links/${link.state}/activate`);
    assert.equal(activated.status, 200);
    return { ...link, activated: activated.json };
  };
  const collect = async (state) => (await call("GET", `/links/${state}/feedback`)).json;
  const confirm = (state, items) =>
    call("POST", `/links/${state}/feedback/confirm`, { body: { items: items.map(({ id, withdrawn }) => ({ id, withdrawn })) } });
  return { r2, base, call, page, clientID, video, upload, draft, live, collect, confirm, store, lines, wait: (ms) => (time += ms) };
}

test("a client opens the link, writes a note, approves, and Studio collects each once", async (t) => {
  const s = await setUp(t);
  const [a, b] = [s.video("Meet the team"), s.video("Three stretches")];
  const link = await s.live([a, b]);
  assert.match(link.url, /^https:\/\/moowomedia\.com\/review\?l=[\w-]{43}$/);

  const { status, json: info, headers } = await s.page("GET", `/link-info/${link.state}`);
  assert.equal(status, 200);
  assert.equal(headers.get("access-control-allow-origin"), SITE);
  assert.equal(headers.get("cache-control"), "no-store");
  assert.deepEqual(info.videos.map((v) => v.title), ["Meet the team", "Three stretches"]);
  assert.equal(await (await fetch(info.videos[0].videoURL)).text(), "video");
  assert.ok(!JSON.stringify(info).includes(s.clientID));

  const note = randomUUID(), yes = randomUUID();
  const send = () => s.page("PUT", `/links/${link.state}/feedback/${note}`, { videoID: a.id, kind: "note", atSec: 12.5, text: " Cut this pause " });
  assert.equal((await send()).status, 200);
  assert.equal((await send()).status, 200); // the phone wasn't sure the first arrived
  s.wait(1000);
  assert.equal((await s.page("PUT", `/links/${link.state}/feedback/${yes}`, { videoID: b.id, kind: "approve" })).status, 200);

  const got = await s.collect(link.state);
  assert.equal(got.status, "active");
  assert.deepEqual(got.items.map(({ id, videoID, kind, atSec, text, withdrawn }) => ({ id, videoID, kind, atSec, text, withdrawn })), [
    { id: note, videoID: a.id, kind: "note", atSec: 12.5, text: "Cut this pause", withdrawn: false },
    { id: yes, videoID: b.id, kind: "approve", atSec: null, text: "", withdrawn: false },
  ]);
  assert.equal((await s.collect(link.state)).items.length, 2, "kept until Studio confirms");
  await s.confirm(link.state, got.items);
  assert.equal((await s.collect(link.state)).items.length, 0);
  assert.equal((await s.page("GET", `/link-info/${link.state}`)).json.feedback.length, 2, "the client still sees what they said");
});

test("taking something back reaches Studio whenever it happens", async (t) => {
  const s = await setUp(t);
  const v = s.video();
  const { state } = await s.live([v]);
  const [early, late] = [randomUUID(), randomUUID()];
  for (const id of [early, late]) await s.page("PUT", `/links/${state}/feedback/${id}`, { videoID: v.id, kind: "approve" });

  // Withdrawn between Studio reading it and confirming it.
  const seen = (await s.collect(state)).items;
  await s.page("DELETE", `/links/${state}/feedback/${early}`);
  await s.confirm(state, seen);
  let left = (await s.collect(state)).items;
  assert.deepEqual(left.map((i) => [i.id, i.withdrawn]), [[early, true]]);
  await s.confirm(state, left);

  // Withdrawn after Studio had it.
  await s.page("DELETE", `/links/${state}/feedback/${late}`);
  left = (await s.collect(state)).items;
  assert.deepEqual(left.map((i) => [i.id, i.withdrawn]), [[late, true]]);
  await s.confirm(state, left);
  assert.equal((await s.collect(state)).items.length, 0);
  assert.equal((await s.page("GET", `/link-info/${state}`)).json.feedback.length, 0);
});

test("a new link replaces the client's old one only once it's live", async (t) => {
  const s = await setUp(t);
  const v = s.video();
  const old = await s.live([v]);
  const other = await s.live([s.video()], randomUUID());
  await s.page("PUT", `/links/${old.state}/feedback/${randomUUID()}`, { videoID: v.id, kind: "note", atSec: 1, text: "Louder" });

  const next = await s.draft([s.video("New cut")]);
  assert.equal((await s.page("GET", `/link-info/${next.state}`)).status, 404, "a draft can't be opened");
  const early = await s.call("POST", `/links/${next.state}/activate`);
  assert.equal(early.status, 409);
  assert.equal((await s.page("GET", `/link-info/${old.state}`)).status, 200, "the old link works while videos upload");

  await s.upload(next.uploads);
  const live = await s.call("POST", `/links/${next.state}/activate`);
  assert.equal(live.json.replaced, old.state);
  const again = await s.call("POST", `/links/${next.state}/activate`);
  assert.deepEqual(again.json, live.json, "repeating it is safe");

  const closed = await s.page("GET", `/link-info/${old.state}`);
  assert.deepEqual([closed.status, closed.json.error], [410, "replaced"]);
  assert.equal((await s.page("PUT", `/links/${old.state}/feedback/${randomUUID()}`, { videoID: v.id, kind: "approve" })).status, 410);
  assert.ok(![...s.r2.files.keys()].some((key) => key.startsWith(`media/${old.state}/`)), "its videos are deleted");
  assert.deepEqual((await s.collect(old.state)).items.map((i) => i.text), ["Louder"], "its notes aren't");
  assert.equal((await s.page("GET", `/link-info/${other.state}`)).status, 200, "other clients keep theirs");
});

test("an upload of the wrong size doesn't go live", async (t) => {
  const s = await setUp(t);
  const link = await s.draft();
  await s.upload(link.uploads);
  await fetch(link.uploads[0].videoURL, { method: "PUT", headers: { "content-type": "video/mp4" }, body: "vid" });
  assert.equal((await s.call("POST", `/links/${link.state}/activate`)).status, 409);
});

test("stopping a link, and dropping a draft", async (t) => {
  const s = await setUp(t);
  const link = await s.live([s.video()]);
  assert.equal((await s.call("DELETE", `/links/${link.state}`)).status, 200);
  assert.deepEqual((await s.page("GET", `/link-info/${link.state}`)).json, { error: "stopped" });
  const draft = await s.draft();
  await s.upload(draft.uploads);
  await s.call("DELETE", `/links/${draft.state}`);
  assert.ok(![...s.r2.files.keys()].some((key) => key.includes(draft.state)));
  assert.equal((await s.call("DELETE", `/links/${draft.state}`)).status, 404);
});

test("links expire, keep their notes for a while, then everything goes", async (t) => {
  const s = await setUp(t);
  const v = s.video();
  const link = await s.live([v]);
  await s.page("PUT", `/links/${link.state}/feedback/${randomUUID()}`, { videoID: v.id, kind: "note", atSec: null, text: "Love it" });
  s.wait(14 * DAY + 1000);
  assert.deepEqual((await s.page("GET", `/link-info/${link.state}`)).json, { error: "expired" });
  await s.store.sweep();
  assert.ok(![...s.r2.files.keys()].some((key) => key.startsWith("media/")));
  const late = await s.collect(link.state);
  assert.deepEqual([late.status, late.items[0].text, late.items[0].atSec], ["expired", "Love it", null]);
  s.wait(15 * DAY);
  await s.store.sweep();
  assert.equal(s.r2.files.size, 0);
});

test("the sweep leaves a working link alone", async (t) => {
  const s = await setUp(t);
  const link = await s.live([s.video()]);
  s.wait(13 * DAY);
  assert.equal(await s.store.sweep(), 0);
  assert.equal((await s.page("GET", `/link-info/${link.state}`)).status, 200);
});

test("Studio's routes need the key, and the page can't reach them", async (t) => {
  const s = await setUp(t);
  const link = await s.live([s.video()]);
  for (const [method, path] of [
    ["POST", "/links"], ["POST", `/links/${link.state}/activate`], ["GET", `/links/${link.state}/feedback`],
    ["POST", `/links/${link.state}/feedback/confirm`], ["DELETE", `/links/${link.state}`],
  ]) {
    assert.equal((await s.call(method, path, { key: "wrong", body: method === "POST" ? {} : undefined })).status, 401, `${method} ${path}`);
  }
  const elsewhere = await s.call("GET", `/link-info/${link.state}`, { key: null, headers: { origin: "https://evil.example" } });
  assert.equal(elsewhere.headers.get("access-control-allow-origin"), null);
  const preflight = await fetch(`${s.base}/review/links/${link.state}/feedback/${randomUUID()}`, {
    method: "OPTIONS", headers: { origin: SITE, "access-control-request-method": "PUT", "access-control-request-headers": "content-type" },
  });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get("access-control-allow-methods"), /PUT/);
});

test("bad requests are refused", async (t) => {
  const s = await setUp(t);
  const v = s.video();
  const { state } = await s.live([v]);
  const post = (body) => s.call("POST", "/links", { body }).then((r) => r.status);
  const ok = { clientID: s.clientID, clientName: "Luna", videos: [v] };
  assert.equal(await post({ ...ok, clientID: "../x" }), 400);
  assert.equal(await post({ ...ok, clientName: " " }), 400);
  assert.equal(await post({ ...ok, videos: [] }), 400);
  assert.equal(await post({ ...ok, videos: [v, v] }), 400);
  assert.equal(await post({ ...ok, videos: [{ ...v, videoBytes: 2 ** 40 }] }), 400);
  const put = (id, body) => s.page("PUT", `/links/${state}/feedback/${id}`, body).then((r) => r.status);
  const note = { videoID: v.id, kind: "note", atSec: 1, text: "Hi" };
  assert.equal(await put("not-an-id", note), 400);
  assert.equal(await put(randomUUID(), { ...note, text: "  " }), 400);
  assert.equal(await put(randomUUID(), { ...note, text: "x".repeat(2001) }), 400);
  assert.equal(await put(randomUUID(), { ...note, atSec: "1" }), 400);
  assert.equal(await put(randomUUID(), { ...note, kind: "delete" }), 400);
  assert.equal(await put(randomUUID(), { ...note, videoID: randomUUID() }), 400);
  assert.equal((await s.page("GET", "/link-info/nope")).status, 404);
  assert.equal((await s.collect(state)).items.length, 0);
});

test("a storage failure says so, and no secret or full link reaches the log", async (t) => {
  const s = await setUp(t);
  const v = s.video();
  const { state } = await s.live([v]);
  s.r2.fail(true);
  const down = await s.page("PUT", `/links/${state}/feedback/${randomUUID()}`, { videoID: v.id, kind: "note", atSec: 1, text: "private words" });
  assert.equal(down.status, 502);
  s.r2.fail(false);
  const log = s.lines.join("\n");
  assert.match(log, /InternalError/);
  for (const secret of [state, KEY, "secret-key", "private words", "X-Amz"]) assert.ok(!log.includes(secret), secret);
});

test("without R2 settings the server says review links are off", async () => {
  const { app } = createApp(testConfig({ STUDIO_CONNECT_KEY: KEY }), { log: quietLog });
  const server = app.listen(0);
  await new Promise((done) => server.once("listening", done));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${base}/review/link-info/x`)).status, 503);
  assert.equal((await fetch(`${base}/review/links/x/feedback`, { headers: { authorization: `Bearer ${KEY}` } })).status, 503);
  assert.equal((await (await fetch(`${base}/healthz`)).json()).review, false);
  server.close();
});
