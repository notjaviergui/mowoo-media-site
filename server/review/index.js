import express from "express";
import { createRateLimiter } from "../agent/limits.js";
import { createKeyCheck } from "../connect/key.js";
import { shortState } from "../connect/store.js";

const HOUR = 60 * 60 * 1000;
const MAX_NAME = 80;
const MAX_TITLE = 160;
const MAX_VIDEOS = 40;
const MAX_VIDEO_BYTES = 1024 ** 3;
const MAX_POSTER_BYTES = 5 * 1024 ** 2;
export const MAX_NOTE = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (value) => typeof value === "string" && UUID.test(value);
const words = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
const within = (value, low, high) => typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;

function readVideos(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_VIDEOS) return null;
  const videos = list.map((v) => {
    const ok =
      isId(v?.id) && words(v.title) && within(v.durationSec, 0, 4 * 3600) && within(v.width, 1, 8192) && within(v.height, 1, 8192) &&
      within(v.videoBytes, 1, MAX_VIDEO_BYTES) && within(v.posterBytes, 1, MAX_POSTER_BYTES);
    return ok && {
      id: v.id.toLowerCase(),
      title: words(v.title).slice(0, MAX_TITLE),
      durationSec: v.durationSec,
      width: Math.round(v.width),
      height: Math.round(v.height),
      videoBytes: v.videoBytes,
      posterBytes: v.posterBytes,
    };
  });
  return videos.every(Boolean) && new Set(videos.map((v) => v.id)).size === videos.length ? videos : null;
}

function readFeedback(body) {
  const { videoID, kind, atSec = null, text = "" } = body ?? {};
  if (!isId(videoID) || typeof text !== "string") return null;
  if (kind === "approve") return { videoID: videoID.toLowerCase(), kind, atSec: null, text: "" };
  const note = text.trim();
  if (kind !== "note" || !note || note.length > MAX_NOTE || (atSec !== null && !within(atSec, 0, 4 * 3600))) return null;
  return { videoID: videoID.toLowerCase(), kind, atSec, text: note };
}

// Client review links: the Mac app uploads small copies of the videos and gets one link per client. The client
// watches, writes notes and approves on the page. The app collects what they said and confirms it.
export function createReviewRouter({ config, store, log = console, cors, now = Date.now }) {
  const router = express.Router();
  const opens = createRateLimiter({ limit: 600, windowMs: HOUR, now });
  const writes = createRateLimiter({ limit: 200, windowMs: HOUR, now });
  const json = express.json({ limit: "64kb" });
  let sweeping = false;

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (cors && /^\/(link-info\/|links\/[^/]+\/feedback\/[^/]+$)/.test(req.path)) return cors(req, res, next);
    next();
  });

  const ready = (req, res, next) =>
    store ? next() : res.status(503).json({ error: "Review links are not set up on this server (its R2 settings are missing)." });
  const requireKey = [createKeyCheck({ config, notSetUp: "Review links are not set up on this server.", now }), ready];
  const limited = (limiter) => (req, res, next) =>
    limiter.take(req.ip) ? next() : res.status(429).json({ error: "Too many requests. Try again in a while." });

  // Storage failures become one plain answer; the reason stays in the log.
  const route = (handler) => async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      log.error?.(`[review] ${req.method} failed: ${error.message}`);
      res.status(502).json({ error: "The video storage didn't answer. Try again." });
    }
  };
  const gone = (res) => res.status(404).json({ error: "No such link, or it expired." });

  router.post("/links", requireKey, json, route(async (req, res) => {
    const clientID = req.body?.clientID;
    const clientName = words(req.body?.clientName);
    const videos = readVideos(req.body?.videos);
    if (!isId(clientID) || !clientName || clientName.length > MAX_NAME) {
      return res.status(400).json({ error: `clientID and clientName (up to ${MAX_NAME} characters) are required.` });
    }
    if (!videos) return res.status(400).json({ error: `videos must list 1 to ${MAX_VIDEOS} videos with their id, title, length and sizes.` });
    const link = await store.create({ clientID: clientID.toLowerCase(), clientName, videos });
    const url = new URL(config.reviewPageUrl);
    url.searchParams.set("l", link.state);
    log.info?.(`[review] link ${shortState(link.state)} drafted with ${videos.length} video(s)`);
    res.status(201).json({ ...link, url: url.href });
    if (!sweeping) {
      sweeping = true;
      store.sweep().catch((error) => log.warn?.(`[review] clean-up failed: ${error.message}`)).finally(() => (sweeping = false));
    }
  }));

  router.post("/links/:state/activate", requireKey, route(async (req, res) => {
    const result = await store.activate(req.params.state);
    if (result.status === "active") return res.json(result);
    if (result.status === "missing") return gone(res);
    if (result.status === "incomplete") return res.status(409).json({ error: "Not every video finished uploading." });
    res.status(410).json({ error: `This link was already ${result.status}.` });
  }));

  router.get("/links/:state/feedback", requireKey, route(async (req, res) => {
    const result = await store.collect(req.params.state);
    result ? res.json(result) : gone(res);
  }));

  router.post("/links/:state/feedback/confirm", requireKey, json, route(async (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || !items.every((i) => isId(i?.id) && typeof i.withdrawn === "boolean")) {
      return res.status(400).json({ error: "items must list each id and whether it was withdrawn." });
    }
    const known = await store.confirm(req.params.state, items.map((i) => ({ id: i.id.toLowerCase(), withdrawn: i.withdrawn })));
    known ? res.json({ ok: true }) : gone(res);
  }));

  router.delete("/links/:state", requireKey, route(async (req, res) => {
    (await store.stop(req.params.state)) ? res.json({ ok: true }) : gone(res);
  }));

  // For the page.
  const answer = (res, status) => {
    if (status === "ok") return res.json({ ok: true });
    if (status === "missing") return res.status(404).json({ error: "missing" });
    if (status === "unknown_video") return res.status(400).json({ error: "unknown_video" });
    if (status === "full") return res.status(409).json({ error: "full" });
    res.status(410).json({ error: status }); // expired, replaced or stopped
  };

  router.get("/link-info/:state", ready, limited(opens), route(async (req, res) => {
    const { status, ...info } = await store.open(req.params.state);
    status === "active" ? res.json(info) : answer(res, status);
  }));

  router.put("/links/:state/feedback/:id", ready, limited(writes), json, route(async (req, res) => {
    const item = readFeedback(req.body);
    if (!isId(req.params.id) || !item) return res.status(400).json({ error: "invalid" });
    answer(res, await store.say(req.params.state, { id: req.params.id.toLowerCase(), ...item }));
  }));

  router.delete("/links/:state/feedback/:id", ready, limited(writes), route(async (req, res) => {
    if (!isId(req.params.id)) return res.status(400).json({ error: "invalid" });
    answer(res, await store.withdraw(req.params.state, req.params.id.toLowerCase()));
  }));

  return router;
}
