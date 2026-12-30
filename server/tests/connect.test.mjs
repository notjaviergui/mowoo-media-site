import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../app.js";
import { createLinkStore, isState, newState } from "../connect/store.js";
import { keyMatches } from "../connect/key.js";
import { testConfig } from "./helpers.mjs";

const KEY = "studio-key-for-tests-0123456789";
const DAY = 24 * 60 * 60 * 1000;

const connectConfig = (env = {}) =>
  testConfig({
    STUDIO_CONNECT_KEY: KEY,
    META_APP_ID: "meta-app",
    META_APP_SECRET: "meta-secret",
    META_LOGIN_CONFIG_ID: "cfg-1",
    TIKTOK_CLIENT_KEY: "tt-key",
    TIKTOK_CLIENT_SECRET: "tt-secret",
    GOOGLE_CLIENT_ID: "g-client",
    GOOGLE_CLIENT_SECRET: "g-secret",
    X_CLIENT_ID: "x-client",
    X_CLIENT_SECRET: "x-secret",
    ...env,
  });

// Records every log line so tests can check that no token ever reaches the logs.
const recordingLog = () => {
  const lines = [];
  const add = (...args) => lines.push(args.join(" "));
  return { lines, info: add, warn: add, error: add };
};

// Answers fetches by URL prefix and records what was sent.
function stubFetch(routes) {
  const calls = [];
  const fetchStub = async (input, init = {}) => {
    const url = String(input);
    const body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body;
    calls.push({ url, method: init.method ?? "GET", body, headers: init.headers ?? {} });
    const match = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!match) throw new Error(`unexpected fetch ${url}`);
    const answer = routes[match];
    const { status = 200, json } = typeof answer === "function" ? answer(url, init) : answer;
    return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
  };
  return { fetch: fetchStub, calls };
}

const GRAPH = "https://graph.facebook.com/v26.0";
const PERMISSIONS = ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"];
const granted = (names) => ({ json: { data: names.map((permission) => ({ permission, status: "granted" })) } });
const page = (id, username) => ({ name: username, instagram_business_account: { id, username } });

const instagramRoutes = (overrides = {}) => ({
  [`${GRAPH}/oauth/access_token`]: (url) =>
    url.includes("fb_exchange_token")
      ? { json: { access_token: "FB-LONG", token_type: "bearer", expires_in: 5184000 } }
      : { json: { access_token: "FB-SHORT", token_type: "bearer" } },
  [`${GRAPH}/me/permissions`]: granted(PERMISSIONS),
  [`${GRAPH}/me/accounts`]: { json: { data: [page("1789", "lunacafe"), { name: "Page without Instagram" }] } },
  ...overrides,
});

async function serve(t, { env, fetch, store, log = recordingLog() } = {}) {
  const config = connectConfig(env);
  const connectStore = store ?? createLinkStore({ log });
  const { app } = createApp(config, { log, connectStore, fetch });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  return { base: `http://127.0.0.1:${server.address().port}`, store: connectStore, log };
}

const createLink = (base, body = { clientName: "Luna Café", platforms: ["instagram", "tiktok", "youtube"] }, headers = { Authorization: `Bearer ${KEY}` }) =>
  fetch(`${base}/connect/links`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

const location = (response) => new URL(response.headers.get("location"));
const noFollow = { redirect: "manual" };

// --- Store ---

test("link states are long, random and checked for shape", () => {
  const a = newState();
  assert.ok(isState(a));
  assert.notEqual(a, newState());
  for (const bad of ["", "short", `${a}x`, `${a.slice(0, 42)}!`, null, ["x"]]) assert.equal(isState(bad), false);
});

test("the store keeps links on disk across restarts, privately, and drops them after 14 days", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "connect-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "nested", "links.json");
  let clock = Date.parse("2026-12-01T00:00:00Z");
  const now = () => clock;

  const first = createLinkStore({ path, now });
  const link = first.create({ clientName: "Luna", platforms: ["instagram"] });
  first.addAccount(link.state, { platform: "instagram", accountID: "1", username: "a", accessToken: "T1" });
  assert.equal(statSync(path).mode & 0o777, 0o600);

  const second = createLinkStore({ path, now });
  assert.equal(second.get(link.state).clientName, "Luna");
  assert.equal(second.get(link.state).accounts[0].accessToken, "T1");

  clock += 14 * DAY - 1;
  assert.ok(second.get(link.state));
  clock += 1;
  assert.equal(second.get(link.state), null);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).links, {});
});

test("a damaged store file starts empty instead of crashing", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "connect-store-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "links.json");
  writeFileSync(path, "{not json");
  const log = recordingLog();
  const store = createLinkStore({ path, log });
  assert.equal(store.size, 0);
  assert.match(log.lines[0], /couldn't read the link store/);
});

test("several Instagram accounts fit on one link; reconnecting one replaces its tokens", () => {
  const store = createLinkStore();
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram"] });
  store.addAccount(state, { platform: "instagram", accountID: "1", username: "one", accessToken: "A" });
  store.addAccount(state, { platform: "instagram", accountID: "2", username: "two", accessToken: "B" });
  store.addAccount(state, { platform: "instagram", accountID: "1", username: "one", accessToken: "A2" });
  const accounts = store.get(state).accounts;
  assert.deepEqual(accounts.map((a) => [a.accountID, a.accessToken]), [["1", "A2"], ["2", "B"]]);
});

test("collecting hands tokens over once, then only new ones", () => {
  const store = createLinkStore();
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram", "youtube"] });
  store.addAccount(state, { platform: "instagram", accountID: "1", username: "one", accessToken: "A", scopes: ["x"] });

  const first = store.collect(state);
  assert.equal(first.accounts.length, 1);
  assert.equal(first.accounts[0].accessToken, "A");
  assert.deepEqual(first.waitingFor, ["youtube"]);
  assert.equal(store.get(state).accounts[0].accessToken, undefined);
  assert.equal(store.publicInfo(state).accounts.length, 1, "still shows as connected on the page");

  assert.equal(store.collect(state).accounts.length, 0);
  store.addAccount(state, { platform: "youtube", accountID: "UC1", username: "@luna", accessToken: "Y", refreshToken: "R" });
  const later = store.collect(state);
  assert.deepEqual(later.accounts.map((a) => a.platform), ["youtube"]);
  assert.equal(later.accounts[0].refreshToken, "R");
  assert.deepEqual(later.waitingFor, []);
});

// --- Shared key ---

test("the shared key is compared exactly", () => {
  assert.equal(keyMatches(KEY, KEY), true);
  assert.equal(keyMatches(`${KEY}x`, KEY), false);
  assert.equal(keyMatches("", KEY), false);
  assert.equal(keyMatches(undefined, ""), false);
});

test("creating and collecting links needs the shared key", async (t) => {
  const { base, store } = await serve(t);
  assert.equal((await createLink(base, undefined, {})).status, 401);
  assert.equal((await createLink(base, undefined, { Authorization: "Bearer nope" })).status, 401);
  assert.equal((await createLink(base, undefined, { "X-Studio-Key": KEY })).status, 201);
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram"] });
  assert.equal((await fetch(`${base}/connect/links/${state}`)).status, 401);
  assert.equal((await fetch(`${base}/connect/links/${state}`, { headers: { "X-Studio-Key": "wrong" } })).status, 401);
  assert.equal((await fetch(`${base}/connect/links/${state}`, { headers: { Authorization: `Bearer ${KEY}` } })).status, 200);
});

test("without STUDIO_CONNECT_KEY the Studio routes are off", async (t) => {
  const { base } = await serve(t, { env: { STUDIO_CONNECT_KEY: "" } });
  assert.equal((await createLink(base, undefined, { Authorization: "Bearer " })).status, 503);
});

test("repeated wrong keys are slowed down", async (t) => {
  const { base } = await serve(t);
  for (let i = 0; i < 20; i += 1) assert.equal((await createLink(base, undefined, { Authorization: "Bearer guess" })).status, 401);
  assert.equal((await createLink(base)).status, 429);
});

// --- Creating a link and the page's info ---

test("a new link has an unguessable state, the page URL and a 14-day expiry", async (t) => {
  const { base } = await serve(t);
  const response = await createLink(base);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.ok(isState(body.state));
  assert.equal(body.url, `https://moowomedia.com/connect?l=${body.state}`);
  assert.deepEqual(body.platforms, ["instagram", "tiktok", "youtube"]);
  const days = (Date.parse(body.expiresAt) - Date.now()) / DAY;
  assert.ok(days > 13.99 && days <= 14);
});

test("link requests are validated", async (t) => {
  const { base } = await serve(t);
  for (const body of [
    { clientName: "", platforms: ["instagram"] },
    { clientName: "x".repeat(81), platforms: ["instagram"] },
    { clientName: "Luna", platforms: [] },
    { clientName: "Luna", platforms: ["instagram", "myspace"] },
    { clientName: "Luna" },
  ]) {
    assert.equal((await createLink(base, body)).status, 400, JSON.stringify(body));
  }
});

test("the page's link info shows who and what, never tokens, and allows the site's origin", async (t) => {
  const { base, store } = await serve(t);
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram", "tiktok"] });
  store.addAccount(state, { platform: "instagram", accountID: "1789", username: "lunacafe", accessToken: "SECRET", refreshToken: "R" });
  const response = await fetch(`${base}/connect/link-info/${state}`, { headers: { Origin: "https://moowomedia.com" } });
  assert.equal(response.headers.get("access-control-allow-origin"), "https://moowomedia.com");
  const text = await response.text();
  assert.doesNotMatch(text, /SECRET|"R"|1789/);
  const info = JSON.parse(text);
  assert.equal(info.clientName, "Luna");
  assert.deepEqual(info.platforms, ["instagram", "tiktok"]);
  assert.deepEqual(info.accounts.map((a) => [a.platform, a.username]), [["instagram", "lunacafe"]]);

  assert.equal((await fetch(`${base}/connect/link-info/${newState()}`)).status, 404);
  assert.equal((await fetch(`${base}/connect/link-info/nope`)).status, 404);
});

// --- Start ---

test("start sends the client to each platform with the link's state and the fixed redirect URI", async (t) => {
  const { base, store } = await serve(t);
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram", "tiktok", "youtube"] });

  const ig = location(await fetch(`${base}/connect/instagram/start?l=${state}`, noFollow));
  assert.equal(ig.origin + ig.pathname, "https://www.facebook.com/v26.0/dialog/oauth");
  assert.equal(ig.searchParams.get("client_id"), "meta-app");
  assert.equal(ig.searchParams.get("config_id"), "cfg-1");
  assert.equal(ig.searchParams.get("redirect_uri"), "https://agent.example.com/connect/instagram/callback");
  assert.equal(ig.searchParams.get("scope"), null);
  assert.equal(ig.searchParams.get("response_type"), "code");
  assert.equal(ig.searchParams.get("state"), state);
  assert.equal(ig.searchParams.get("auth_type"), null);
  const another = location(await fetch(`${base}/connect/instagram/start?l=${state}&another=1`, noFollow));
  assert.equal(another.searchParams.get("auth_type"), "rerequest");

  const tt = location(await fetch(`${base}/connect/tiktok/start?l=${state}`, noFollow));
  assert.equal(tt.origin + tt.pathname, "https://www.tiktok.com/v2/auth/authorize/");
  assert.equal(tt.searchParams.get("client_key"), "tt-key");
  assert.equal(tt.searchParams.get("scope"), "user.info.basic,video.publish,video.upload");
  assert.equal(tt.searchParams.get("redirect_uri"), "https://agent.example.com/connect/tiktok/callback");
  assert.equal(tt.searchParams.get("state"), state);

  const yt = location(await fetch(`${base}/connect/youtube/start?l=${state}`, noFollow));
  assert.equal(yt.origin + yt.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(yt.searchParams.get("scope"), "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly");
  assert.equal(yt.searchParams.get("access_type"), "offline");
  assert.equal(yt.searchParams.get("prompt"), "consent");
  assert.equal(yt.searchParams.get("redirect_uri"), "https://agent.example.com/connect/youtube/callback");
  assert.equal(yt.searchParams.get("state"), state);
});

test("start refuses unknown links, unrequested platforms and missing credentials", async (t) => {
  const { base, store } = await serve(t, { env: { TIKTOK_CLIENT_SECRET: "" } });
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram", "tiktok"] });

  const unknown = location(await fetch(`${base}/connect/instagram/start?l=${newState()}`, noFollow));
  assert.equal(unknown.origin + unknown.pathname, "https://moowomedia.com/connect");
  assert.equal(unknown.searchParams.get("error"), "expired");

  const garbage = location(await fetch(`${base}/connect/instagram/start?l=../../etc`, noFollow));
  assert.equal(garbage.searchParams.get("error"), "expired");
  assert.equal(garbage.searchParams.get("l"), null);

  const youtube = location(await fetch(`${base}/connect/youtube/start?l=${state}`, noFollow));
  assert.equal(youtube.searchParams.get("error"), "not_requested");
  assert.equal(youtube.searchParams.get("l"), state);

  const tiktok = location(await fetch(`${base}/connect/tiktok/start?l=${state}`, noFollow));
  assert.equal(tiktok.searchParams.get("error"), "not_configured");
  assert.equal(tiktok.searchParams.get("platform"), "tiktok");

  assert.equal((await fetch(`${base}/connect/myspace/start?l=${state}`, noFollow)).status, 404);
});

// --- Callbacks ---

test("Instagram callback swaps the code for a long-lived token and stores the Page's Instagram account", async (t) => {
  const stub = stubFetch(instagramRoutes());
  const { base, store, log } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram"] });

  const response = await fetch(`${base}/connect/instagram/callback?code=abc123&state=${state}`, noFollow);
  const back = location(response);
  assert.equal(back.href, `https://moowomedia.com/connect?l=${state}&done=instagram`);

  const [exchange, long, permissions, pages] = stub.calls;
  const exchangeUrl = new URL(exchange.url);
  assert.equal(exchangeUrl.searchParams.get("client_id"), "meta-app");
  assert.equal(exchangeUrl.searchParams.get("client_secret"), "meta-secret");
  assert.equal(exchangeUrl.searchParams.get("code"), "abc123");
  assert.equal(exchangeUrl.searchParams.get("redirect_uri"), "https://agent.example.com/connect/instagram/callback");
  assert.equal(new URL(long.url).searchParams.get("fb_exchange_token"), "FB-SHORT");
  assert.equal(permissions.headers.Authorization, "Bearer FB-LONG");
  assert.equal(pages.headers.Authorization, "Bearer FB-LONG");

  assert.equal(store.get(state).accounts.length, 1);
  const [account] = store.get(state).accounts;
  assert.equal(account.platform, "instagram");
  assert.equal(account.accountID, "1789");
  assert.equal(account.username, "lunacafe");
  assert.equal(account.accessToken, "FB-LONG");
  assert.ok(account.accessTokenExpiresAt > Date.now() + 59 * DAY);
  assert.deepEqual(account.scopes, PERMISSIONS);

  assert.ok(log.lines.some((line) => /instagram connected \(lunacafe\)/.test(line)));
  assert.ok(log.lines.every((line) => !/FB-SHORT|FB-LONG|abc123|meta-secret/.test(line)), "no tokens, codes or secrets in logs");
});

test("one sign-in stores every Instagram account on the chosen Pages", async (t) => {
  const stub = stubFetch(
    instagramRoutes({ [`${GRAPH}/me/accounts`]: { json: { data: [page("1", "acct1"), page("2", "acct2")] } } }),
  );
  const { base, store } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram"] });
  await fetch(`${base}/connect/instagram/callback?code=a&state=${state}`, noFollow);
  assert.deepEqual(store.get(state).accounts.map((a) => a.username), ["acct1", "acct2"]);
});

test("Pages with no Instagram account get a clear error", async (t) => {
  const stub = stubFetch(instagramRoutes({ [`${GRAPH}/me/accounts`]: { json: { data: [{ name: "Luna" }] } } }));
  const { base, store } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram"] });
  const back = location(await fetch(`${base}/connect/instagram/callback?code=a&state=${state}`, noFollow));
  assert.equal(back.searchParams.get("error"), "no_instagram_account");
  assert.equal(store.get(state).accounts.length, 0);
});

test("TikTok callback exchanges with a form post and reads the account", async (t) => {
  const stub = stubFetch({
    "https://open.tiktokapis.com/v2/oauth/token/": {
      json: {
        access_token: "TT-ACCESS",
        expires_in: 86400,
        open_id: "open-1",
        refresh_token: "TT-REFRESH",
        refresh_expires_in: 31536000,
        scope: "user.info.basic,video.publish,video.upload",
        token_type: "Bearer",
      },
    },
    "https://open.tiktokapis.com/v2/user/info/": {
      json: { data: { user: { open_id: "open-1", display_name: "Luna Café" } }, error: { code: "ok", message: "" } },
    },
  });
  const { base, store, log } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["tiktok"] });

  const back = location(await fetch(`${base}/connect/tiktok/callback?code=tt-code&state=${state}`, noFollow));
  assert.equal(back.searchParams.get("done"), "tiktok");

  const [token, info] = stub.calls;
  assert.equal(token.headers["Content-Type"], "application/x-www-form-urlencoded");
  assert.deepEqual(token.body, {
    client_key: "tt-key",
    client_secret: "tt-secret",
    code: "tt-code",
    grant_type: "authorization_code",
    redirect_uri: "https://agent.example.com/connect/tiktok/callback",
  });
  assert.equal(info.headers.Authorization, "Bearer TT-ACCESS");

  const [account] = store.get(state).accounts;
  assert.deepEqual(
    [account.accountID, account.username, account.accessToken, account.refreshToken],
    ["open-1", "Luna Café", "TT-ACCESS", "TT-REFRESH"],
  );
  assert.ok(account.refreshTokenExpiresAt > Date.now() + 364 * DAY);
  assert.ok(log.lines.every((line) => !/TT-ACCESS|TT-REFRESH|tt-code/.test(line)));
});

test("a TikTok error answered with status 200 is still a failure", async (t) => {
  const stub = stubFetch({
    "https://open.tiktokapis.com/v2/oauth/token/": { json: { error: "invalid_grant", error_description: "Code expired", log_id: "x" } },
  });
  const { base, store } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["tiktok"] });
  const back = location(await fetch(`${base}/connect/tiktok/callback?code=old&state=${state}`, noFollow));
  assert.equal(back.searchParams.get("error"), "failed");
  assert.equal(store.get(state).accounts.length, 0);
});

test("YouTube callback keeps the refresh token and names the channel", async (t) => {
  const stub = stubFetch({
    "https://oauth2.googleapis.com/token": {
      json: {
        access_token: "YT-ACCESS",
        expires_in: 3599,
        refresh_token: "YT-REFRESH",
        scope: "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload",
        token_type: "Bearer",
      },
    },
    "https://www.googleapis.com/youtube/v3/channels": {
      json: { items: [{ id: "UC123", snippet: { title: "Luna Café", customUrl: "@lunacafe" } }] },
    },
  });
  const { base, store } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["youtube"] });

  const back = location(await fetch(`${base}/connect/youtube/callback?code=g-code&state=${state}`, noFollow));
  assert.equal(back.searchParams.get("done"), "youtube");
  assert.equal(stub.calls[0].body.client_secret, "g-secret");
  assert.equal(stub.calls[0].body.grant_type, "authorization_code");
  assert.equal(new URL(stub.calls[1].url).searchParams.get("mine"), "true");
  assert.equal(stub.calls[1].headers.Authorization, "Bearer YT-ACCESS");

  const [account] = store.get(state).accounts;
  assert.deepEqual([account.accountID, account.username, account.refreshToken], ["UC123", "@lunacafe", "YT-REFRESH"]);
});

test("a Google account without a channel, or with posting unticked, gets a clear error", async (t) => {
  const token = (scope) => ({ json: { access_token: "A", expires_in: 3599, scope } });
  const full = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
  let scope = full;
  const stub = stubFetch({
    "https://oauth2.googleapis.com/token": () => token(scope),
    "https://www.googleapis.com/youtube/v3/channels": { json: { items: [] } },
  });
  const { base, store } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["youtube"] });

  assert.equal(location(await fetch(`${base}/connect/youtube/callback?code=a&state=${state}`, noFollow)).searchParams.get("error"), "no_channel");
  scope = "https://www.googleapis.com/auth/youtube.readonly";
  assert.equal(location(await fetch(`${base}/connect/youtube/callback?code=b&state=${state}`, noFollow)).searchParams.get("error"), "missing_permission");
  assert.equal(store.get(state).accounts.length, 0);
});

test("callbacks check the state before spending the code", async (t) => {
  const stub = stubFetch(instagramRoutes());
  const { base, store } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["tiktok"] });

  const unknown = location(await fetch(`${base}/connect/instagram/callback?code=x&state=${newState()}`, noFollow));
  assert.equal(unknown.searchParams.get("error"), "expired");
  const missing = location(await fetch(`${base}/connect/instagram/callback?code=x`, noFollow));
  assert.equal(missing.searchParams.get("error"), "expired");
  const other = location(await fetch(`${base}/connect/instagram/callback?code=x&state=${state}`, noFollow));
  assert.equal(other.searchParams.get("error"), "not_requested");
  assert.equal(stub.calls.length, 0);
});

test("a cancelled sign-in or a failed exchange goes back to the page with an error", async (t) => {
  const stub = stubFetch(
    instagramRoutes({ [`${GRAPH}/oauth/access_token`]: { status: 400, json: { error: { code: 100, message: "Invalid code" } } } }),
  );
  const { base, store, log } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram"] });

  const denied = location(await fetch(`${base}/connect/instagram/callback?error=access_denied&error_reason=user_denied&state=${state}`, noFollow));
  assert.equal(denied.href, `https://moowomedia.com/connect?l=${state}&error=denied&platform=instagram`);
  assert.equal(stub.calls.length, 0);

  const failed = location(await fetch(`${base}/connect/instagram/callback?code=bad&state=${state}`, noFollow));
  assert.equal(failed.searchParams.get("error"), "failed");
  assert.ok(log.lines.some((line) => /instagram code exchange: HTTP 400 \(100\)/.test(line)));
  assert.ok(log.lines.every((line) => !/Invalid code|bad|meta-secret/.test(line)));
});

// Pages held in a business portfolio can be missing from /me/accounts. The token's grant
// still names what the person ticked.
const grantOf = (scopes) => ({ json: { data: { granular_scopes: Object.entries(scopes).map(([scope, target_ids]) => ({ scope, target_ids })) } } });
const connectWith = async (t, overrides) => {
  const stub = stubFetch(instagramRoutes({ [`${GRAPH}/me/accounts`]: { json: { data: [] } }, ...overrides }));
  const { base, store, log } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram"] });
  const back = location(await fetch(`${base}/connect/instagram/callback?code=a&state=${state}`, noFollow));
  return { back, accounts: store.get(state).accounts, calls: stub.calls, log };
};

test("an Instagram account ticked at sign-in is found when /me/accounts is empty", async (t) => {
  const { back, accounts, calls } = await connectWith(t, {
    [`${GRAPH}/debug_token`]: grantOf({ instagram_content_publish: ["555"], pages_show_list: ["900"] }),
    [`${GRAPH}/900`]: { json: { id: "900" } },
    [`${GRAPH}/555`]: { json: { id: "555", username: "moowomedia" } },
  });
  assert.equal(back.searchParams.get("done"), "instagram");
  assert.deepEqual(accounts.map((a) => [a.accountID, a.username]), [["555", "moowomedia"]]);
  const debug = new URL(calls.find((c) => c.url.startsWith(`${GRAPH}/debug_token`)).url);
  assert.equal(debug.searchParams.get("input_token"), "FB-LONG");
  assert.equal(debug.searchParams.get("access_token"), "meta-app|meta-secret");
});

test("a ticked Page is read directly when the grant names no Instagram account", async (t) => {
  const { accounts } = await connectWith(t, {
    [`${GRAPH}/debug_token`]: grantOf({ pages_show_list: ["900"] }),
    [`${GRAPH}/900`]: { json: { id: "900", ...page("555", "moowomedia") } },
  });
  assert.deepEqual(accounts.map((a) => a.username), ["moowomedia"]);
});

test("an Instagram account that wasn't ticked is left out", async (t) => {
  const { accounts } = await connectWith(t, {
    [`${GRAPH}/me/accounts`]: { json: { data: [page("1", "ticked"), page("2", "unticked")] } },
    [`${GRAPH}/debug_token`]: grantOf({ instagram_content_publish: ["1"] }),
  });
  assert.deepEqual(accounts.map((a) => a.username), ["ticked"]);
});

test("finding nothing logs what Facebook listed, without tokens", async (t) => {
  const { back, log } = await connectWith(t, { [`${GRAPH}/debug_token`]: grantOf({}) });
  assert.equal(back.searchParams.get("error"), "no_instagram_account");
  assert.ok(log.lines.some((line) => /0 Pages listed, 0 Pages and 0 Instagram accounts in the grant/.test(line)));
  assert.ok(log.lines.every((line) => !/FB-LONG|meta-secret/.test(line)));
});

test("Instagram without the publishing permission is refused", async (t) => {
  const stub = stubFetch(instagramRoutes({ [`${GRAPH}/me/permissions`]: granted(["instagram_basic", "pages_show_list", "pages_read_engagement"]) }));
  const { base, store } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram"] });
  const back = location(await fetch(`${base}/connect/instagram/callback?code=a&state=${state}`, noFollow));
  assert.equal(back.searchParams.get("error"), "missing_permission");
  assert.equal(store.get(state).accounts.length, 0);
});

// --- Collecting ---

test("Studio collects the tokens once, then they're gone from the server", async (t) => {
  const stub = stubFetch(instagramRoutes());
  const { base, store } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["instagram", "tiktok"] });
  await fetch(`${base}/connect/instagram/callback?code=abc&state=${state}`, noFollow);

  const auth = { headers: { Authorization: `Bearer ${KEY}` } };
  const first = await (await fetch(`${base}/connect/links/${state}`, auth)).json();
  assert.equal(first.clientName, "Luna");
  assert.deepEqual(first.waitingFor, ["tiktok"]);
  assert.equal(first.accounts.length, 1);
  const [account] = first.accounts;
  assert.equal(account.platform, "instagram");
  assert.equal(account.accountID, "1789");
  assert.equal(account.username, "lunacafe");
  assert.equal(account.accessToken, "FB-LONG");
  assert.equal(account.refreshToken, null);
  assert.ok(Date.parse(account.accessTokenExpiresAt) > Date.now());
  assert.deepEqual(account.scopes, PERMISSIONS);

  const second = await (await fetch(`${base}/connect/links/${state}`, auth)).json();
  assert.deepEqual(second.accounts, []);
  assert.equal(JSON.stringify(store.get(state)).includes("FB-LONG"), false);
  assert.equal((await fetch(`${base}/connect/links/${newState()}`, auth)).status, 404);
});

// --- Renewing TikTok and YouTube sign-ins for Studio ---

const refresh = (base, body, headers = { Authorization: `Bearer ${KEY}` }) =>
  fetch(`${base}/connect/refresh`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

test("Studio renews a TikTok sign-in with the server's secret and gets the rotated refresh token", async (t) => {
  const { fetch: f, calls } = stubFetch({
    "https://open.tiktokapis.com/v2/oauth/token/": {
      json: { access_token: "TT-NEW", refresh_token: "TT-REFRESH-2", expires_in: 86400, refresh_expires_in: 31536000, open_id: "open-1" },
    },
  });
  const { base, log } = await serve(t, { fetch: f });
  const r = await refresh(base, { platform: "tiktok", refreshToken: "TT-REFRESH-1" });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.accessToken, "TT-NEW");
  assert.equal(body.refreshToken, "TT-REFRESH-2");
  assert.ok(Date.parse(body.accessTokenExpiresAt) > Date.now());
  assert.deepEqual(calls[0].body, { client_key: "tt-key", client_secret: "tt-secret", grant_type: "refresh_token", refresh_token: "TT-REFRESH-1" });
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.ok(log.lines.every((line) => !/TT-NEW|TT-REFRESH/.test(line)));
});

test("Studio renews a YouTube sign-in; Google keeps the refresh token", async (t) => {
  const { fetch: f, calls } = stubFetch({
    "https://oauth2.googleapis.com/token": { json: { access_token: "G-NEW", expires_in: 3599, token_type: "Bearer" } },
  });
  const { base } = await serve(t, { fetch: f });
  const body = await (await refresh(base, { platform: "youtube", refreshToken: "G-REFRESH" })).json();
  assert.equal(body.accessToken, "G-NEW");
  assert.equal(body.refreshToken, null);
  assert.equal(body.refreshTokenExpiresAt, null);
  assert.equal(calls[0].body.client_id, "g-client");
  assert.equal(calls[0].body.grant_type, "refresh_token");
});

test("a revoked or expired sign-in answers 410 so Studio asks for a new link", async (t) => {
  const { fetch: f } = stubFetch({
    "https://oauth2.googleapis.com/token": { status: 400, json: { error: "invalid_grant", error_description: "Token has been expired or revoked." } },
    "https://open.tiktokapis.com/v2/oauth/token/": { json: { error: "invalid_grant", error_description: "Refresh token is invalid" } },
  });
  const { base, log } = await serve(t, { fetch: f });
  const yt = await refresh(base, { platform: "youtube", refreshToken: "G-OLD" });
  assert.equal(yt.status, 410);
  assert.deepEqual(await yt.json(), { error: "expired" });
  assert.equal((await refresh(base, { platform: "tiktok", refreshToken: "TT-OLD" })).status, 410);
  assert.ok(log.lines.every((line) => !/G-OLD|TT-OLD|expired or revoked/.test(line)));
});

test("other refresh failures are 502, and the route checks the key and the request", async (t) => {
  const { fetch: f } = stubFetch({ "https://oauth2.googleapis.com/token": { status: 500, json: { error: "backendError" } } });
  const { base } = await serve(t, { fetch: f });
  assert.equal((await refresh(base, { platform: "youtube", refreshToken: "G" })).status, 502);
  assert.equal((await refresh(base, { platform: "youtube", refreshToken: "G" }, { Authorization: "Bearer wrong" })).status, 401);
  assert.equal((await refresh(base, { platform: "instagram", refreshToken: "x" })).status, 400);
  assert.equal((await refresh(base, { platform: "tiktok" })).status, 400);
  assert.equal((await refresh(base, { platform: "tiktok", refreshToken: "x".repeat(5000) })).status, 400);
});

test("a platform without its credentials can't refresh", async (t) => {
  const { base } = await serve(t, { env: { TIKTOK_CLIENT_KEY: "", TIKTOK_CLIENT_SECRET: "" } });
  assert.equal((await refresh(base, { platform: "tiktok", refreshToken: "x" })).status, 503);
});

// --- X ---

const X_SCOPE = "tweet.read tweet.write users.read media offline.access";
const X_BASIC = `Basic ${Buffer.from("x-client:x-secret").toString("base64")}`;
const xToken = { access_token: "X-ACCESS", refresh_token: "X-REFRESH", expires_in: 7200, scope: X_SCOPE, token_type: "bearer" };
const xRoutes = (token = xToken) => ({
  "https://api.x.com/2/oauth2/token": { json: token },
  "https://api.x.com/2/users/me": { json: { data: { id: "77", username: "lunacafe", name: "Luna Café" } } },
});

const connectX = async (t, token) => {
  const stub = stubFetch(xRoutes(token));
  const { base, store, log } = await serve(t, { fetch: stub.fetch });
  const { state } = store.create({ clientName: "Luna", platforms: ["x"] });
  const start = location(await fetch(`${base}/connect/x/start?l=${state}`, noFollow));
  const back = location(await fetch(`${base}/connect/x/callback?code=x-code&state=${state}`, noFollow));
  return { stub, store, log, state, start, back };
};

test("X sign-in sends a PKCE challenge", async (t) => {
  const { start, state } = await connectX(t);
  assert.equal(start.origin + start.pathname, "https://x.com/i/oauth2/authorize");
  assert.equal(start.searchParams.get("response_type"), "code");
  assert.equal(start.searchParams.get("client_id"), "x-client");
  assert.equal(start.searchParams.get("redirect_uri"), "https://agent.example.com/connect/x/callback");
  assert.equal(start.searchParams.get("scope"), X_SCOPE);
  assert.equal(start.searchParams.get("state"), state);
  assert.equal(start.searchParams.get("code_challenge_method"), "S256");
  assert.match(start.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
});

test("X callback proves the challenge and stores the account", async (t) => {
  const { stub, store, log, state, start, back } = await connectX(t);
  assert.equal(back.searchParams.get("done"), "x");
  const [token, me] = stub.calls;
  const { code_verifier: verifier, ...rest } = token.body;
  assert.deepEqual(rest, {
    client_id: "x-client",
    code: "x-code",
    grant_type: "authorization_code",
    redirect_uri: "https://agent.example.com/connect/x/callback",
  });
  assert.equal(createHash("sha256").update(verifier).digest("base64url"), start.searchParams.get("code_challenge"));
  assert.equal(token.headers.Authorization, X_BASIC);
  assert.equal(me.headers.Authorization, "Bearer X-ACCESS");
  const [account] = store.get(state).accounts;
  assert.deepEqual(
    [account.platform, account.accountID, account.username, account.accessToken, account.refreshToken, account.refreshTokenExpiresAt],
    ["x", "77", "lunacafe", "X-ACCESS", "X-REFRESH", null],
  );
  assert.ok(log.lines.every((line) => !/X-ACCESS|X-REFRESH|x-code|x-secret/.test(line)));
});

test("X without posting permission or a refresh token is refused", async (t) => {
  const results = [
    [{ ...xToken, scope: "tweet.read users.read media offline.access" }, "missing_permission"],
    [{ ...xToken, scope: "tweet.read tweet.write users.read offline.access" }, "missing_permission"],
    [{ ...xToken, refresh_token: undefined }, "failed"],
  ];
  for (const [token, error] of results) {
    const { back, store, state } = await connectX(t, token);
    assert.equal(back.searchParams.get("error"), error);
    assert.equal(store.get(state).accounts.length, 0);
  }
  const old = await connectX(t, { ...xToken, scope: X_SCOPE.replace("media", "media.write") });
  assert.equal(old.back.searchParams.get("done"), "x");
});

test("Studio renews an X sign-in and gets the new refresh token", async (t) => {
  const stub = stubFetch(xRoutes({ ...xToken, access_token: "X-NEW", refresh_token: "X-REFRESH-2" }));
  const { base, log } = await serve(t, { fetch: stub.fetch });
  const r = await refresh(base, { platform: "x", refreshToken: "X-REFRESH-1" });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.deepEqual([body.platform, body.accessToken, body.refreshToken], ["x", "X-NEW", "X-REFRESH-2"]);
  assert.deepEqual(stub.calls[0].body, { client_id: "x-client", grant_type: "refresh_token", refresh_token: "X-REFRESH-1" });
  assert.equal(stub.calls[0].headers.Authorization, X_BASIC);
  assert.ok(log.lines.every((line) => !/X-NEW|X-REFRESH/.test(line)));
});

test("a spent X sign-in asks for a new link; wrong server keys don't", async (t) => {
  for (const [status, error, expected] of [
    [400, "invalid_request", 410],
    [400, "invalid_grant", 410],
    [401, "unauthorized_client", 502],
  ]) {
    const stub = stubFetch({ "https://api.x.com/2/oauth2/token": { status, json: { error } } });
    const { base } = await serve(t, { fetch: stub.fetch });
    assert.equal((await refresh(base, { platform: "x", refreshToken: "R" })).status, expected);
  }
});
