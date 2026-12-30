import express from "express";
import { createInstagram } from "./instagram.js";
import { createKeyCheck } from "./key.js";
import { isState, shortState } from "./store.js";
import { createTikTok } from "./tiktok.js";
import { createX } from "./x.js";
import { createYouTube } from "./youtube.js";

const MAX_NAME = 80;

export const createPlatforms = (options) =>
  Object.fromEntries([createInstagram(options), createTikTok(options), createYouTube(options), createX(options)].map((p) => [p.id, p]));

export const redirectUri = (config, platform) => `${config.publicBaseUrl}/connect/${platform}/callback`;

const one = (value) => (typeof value === "string" ? value : "");

// Client connect links: the Mac app creates a link, the client opens it on their phone and
// signs in to each platform, this server swaps each code for tokens at once, and the Mac
// app collects the tokens a single time.
export function createConnectRouter({ config, store, platforms, fetch: fetchImpl, log = console, cors, now = Date.now }) {
  platforms ??= createPlatforms({ config, fetch: fetchImpl ?? fetch, now });
  const router = express.Router();

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  const requireKey = createKeyCheck({ config, notSetUp: "Connect links are not set up on this server.", now });

  const pageUrl = (state, params = {}) => {
    const url = new URL(config.connectPageUrl);
    if (isState(state)) url.searchParams.set("l", state);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return url.href;
  };

  router.post("/links", requireKey, express.json({ limit: "4kb" }), (req, res) => {
    const clientName = one(req.body?.clientName).trim().replace(/\s+/g, " ");
    const wanted = Array.isArray(req.body?.platforms) ? req.body.platforms : [];
    const requested = [...new Set(wanted)].filter((p) => Object.hasOwn(platforms, p));
    if (!clientName || clientName.length > MAX_NAME) {
      return res.status(400).json({ error: `clientName is required (up to ${MAX_NAME} characters).` });
    }
    if (!requested.length || requested.length !== wanted.length) {
      return res.status(400).json({ error: `platforms must list one or more of: ${Object.keys(platforms).join(", ")}.` });
    }
    const link = store.create({ clientName, platforms: requested });
    log.info?.(`[connect] link ${shortState(link.state)} created for ${requested.join(", ")}`);
    res.status(201).json({
      state: link.state,
      url: pageUrl(link.state),
      clientName,
      platforms: requested,
      expiresAt: new Date(link.expiresAt).toISOString(),
    });
  });

  router.get("/links/:state", requireKey, (req, res) => {
    const result = store.collect(req.params.state);
    if (!result) return res.status(404).json({ error: "No such link, or it expired." });
    if (result.accounts.length) {
      log.info?.(`[connect] link ${shortState(result.state)}: handed over ${result.accounts.length} account(s)`);
    }
    res.json(result);
  });

  // Studio renews a TikTok, YouTube or X sign-in here: those tokens were issued to this server's
  // app, so only this server's secrets can refresh them. Nothing is stored; the answer goes
  // straight back. Instagram sign-ins can't be renewed: the client connects again.
  router.post("/refresh", requireKey, express.json({ limit: "8kb" }), async (req, res) => {
    const id = one(req.body?.platform);
    const refreshToken = one(req.body?.refreshToken);
    const platform = Object.hasOwn(platforms, id) ? platforms[id] : null;
    if (!platform?.refresh) return res.status(400).json({ error: "platform must be tiktok, youtube or x." });
    if (!refreshToken || refreshToken.length > 4096) return res.status(400).json({ error: "refreshToken is required." });
    if (!platform.configured) return res.status(503).json({ error: `${platform.label} isn't set up on this server.` });
    try {
      const t = await platform.refresh({ refreshToken });
      const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
      res.json({
        platform: id,
        accessToken: t.accessToken,
        refreshToken: t.refreshToken,
        accessTokenExpiresAt: iso(t.accessTokenExpiresAt),
        refreshTokenExpiresAt: iso(t.refreshTokenExpiresAt),
      });
    } catch (error) {
      const expired = error.code === "expired";
      log.warn?.(`[connect] ${id} refresh failed: ${error.message}`);
      res.status(expired ? 410 : 502).json({ error: expired ? "expired" : "failed" });
    }
  });

  // For the page: who the link is for and what's connected. No tokens.
  router.get("/link-info/:state", ...(cors ? [cors] : []), (req, res) => {
    const info = store.publicInfo(req.params.state);
    if (!info) return res.status(404).json({ error: "This link has expired or doesn't exist." });
    res.json(info);
  });

  const platformFor = (req, res, next) => {
    const platform = Object.hasOwn(platforms, req.params.platform) ? platforms[req.params.platform] : null;
    if (!platform) return res.status(404).json({ error: "Unknown platform." });
    req.platform = platform;
    next();
  };

  // Checks shared by start and callback. Returns an error code for the page, or null.
  const problem = (platform, state) => {
    const link = store.get(state);
    if (!link) return "expired";
    if (!link.platforms.includes(platform.id)) return "not_requested";
    if (!platform.configured || !config.publicBaseUrl) return "not_configured";
    return null;
  };

  router.get("/:platform/start", platformFor, (req, res) => {
    const { platform } = req;
    const state = one(req.query.l);
    const error = problem(platform, state);
    if (error) return res.redirect(303, pageUrl(state, { error, platform: platform.id }));
    res.redirect(
      303,
      platform.authorizeUrl({ state, redirectUri: redirectUri(config, platform.id), another: req.query.another === "1" }),
    );
  });

  router.get("/:platform/callback", platformFor, async (req, res) => {
    const { platform } = req;
    const state = one(req.query.state);
    const fail = (error) => res.redirect(303, pageUrl(state, { error, platform: platform.id }));

    const error = problem(platform, state);
    if (error) return fail(error);
    const denied = one(req.query.error);
    const code = one(req.query.code);
    if (denied || !code) {
      log.info?.(`[connect] link ${shortState(state)}: ${platform.id} sign-in ${denied ? `not allowed (${denied.slice(0, 40)})` : "returned no code"}`);
      return fail(denied === "access_denied" || one(req.query.error_reason) === "user_denied" ? "denied" : "failed");
    }

    try {
      // Instagram can hand back several accounts from one sign-in.
      const accounts = [await platform.exchange({ code, redirectUri: redirectUri(config, platform.id), state })].flat();
      for (const account of accounts) {
        if (!store.addAccount(state, account)) return fail("expired");
        log.info?.(`[connect] link ${shortState(state)}: ${platform.id} connected (${account.username || account.accountID})`);
      }
      res.redirect(303, pageUrl(state, { done: platform.id }));
    } catch (failure) {
      // ConnectError messages never include tokens or response bodies.
      log.warn?.(`[connect] link ${shortState(state)}: ${platform.id} failed: ${failure.code ? failure.message : failure.name}`);
      fail(failure.code ?? "failed");
    }
  });

  return router;
}
