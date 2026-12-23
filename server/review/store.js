import { isState, newState, shortState } from "../connect/store.js";

const DAY = 24 * 60 * 60 * 1000;
export const LINK_TTL_MS = 14 * DAY;
// How long a finished link's notes wait for MOOWO Studio to collect them.
const GRACE_MS = 14 * DAY;
// Signed addresses: long enough to upload on a slow line, and to watch without reloading.
const UPLOAD_SECONDS = 6 * 60 * 60;
const WATCH_SECONDS = 6 * 60 * 60;
export const MAX_FEEDBACK = 300;

const iso = (ms) => new Date(ms).toISOString();
const linkKey = (state) => `links/${state}.json`;
const clientKey = (clientID) => `clients/${clientID}.json`;
const mediaPrefix = (state) => `media/${state}/`;
const videoKey = (state, id) => `${mediaPrefix(state)}${id}.mp4`;
const posterKey = (state, id) => `${mediaPrefix(state)}${id}.jpg`;
const feedbackPrefix = (state) => `feedback/${state}/`;

// Review links in a private bucket: one active link per client, its videos, and what the client said.
//
// A note or an approval is a file that's never changed. Taking it back adds a second file next to it, and
// MOOWO Studio confirming either adds a third or fourth. So two requests at once can't undo each other, and
// repeating any of them changes nothing:
//   feedback/<state>/<id>.json       what the client said
//   feedback/<state>/<id>.withdrawn  the client took it back
//   feedback/<state>/<id>.got        Studio has it
//   feedback/<state>/<id>.gone       Studio knows it was taken back
export function createReviewStore({ storage, ttlMs = LINK_TTL_MS, now = Date.now, log = console } = {}) {
  const readJson = async (key) => {
    const text = await storage.get(key);
    return text === null ? null : JSON.parse(text);
  };
  const writeJson = (key, value) => storage.put(key, JSON.stringify(value));
  const removeAll = async (prefix) => {
    for (const { key } of await storage.list(prefix)) await storage.delete(key);
  };

  const find = async (state) => (isState(state) ? readJson(linkKey(state)) : null);

  // draft → active → replaced or stopped. An active link past its date reads as expired.
  const statusOf = (link) => (link.status === "active" && link.expiresAt <= now() ? "expired" : link.status);

  async function feedback(state) {
    const items = new Map();
    for (const { key } of await storage.list(feedbackPrefix(state))) {
      const [id, kind] = key.slice(feedbackPrefix(state).length).split(".");
      items.set(id, { ...items.get(id), id, [kind]: true });
    }
    return [...items.values()].filter((item) => item.json);
  }
  const said = async (state, items) =>
    (await Promise.all(items.map(async (item) => ({ ...(await readJson(`${feedbackPrefix(state)}${item.id}.json`)), withdrawn: Boolean(item.withdrawn) }))))
      .filter((item) => item.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const waiting = (item) => (item.withdrawn ? !item.gone : !item.got);

  // Stops a link: its videos go now, its notes stay until Studio has them.
  async function retire(state, status) {
    const link = await find(state);
    if (!link) return;
    if (link.status === "active") await writeJson(linkKey(state), { ...link, status, endedAt: now() });
    await removeAll(mediaPrefix(state));
    log.info?.(`[review] link ${shortState(state)} ${status}`);
  }

  async function erase(state) {
    await removeAll(mediaPrefix(state));
    await removeAll(feedbackPrefix(state));
    await storage.delete(linkKey(state));
  }

  return {
    // A draft: nobody can open it until every upload is in and it's activated.
    async create({ clientID, clientName, videos }) {
      const state = newState();
      const createdAt = now();
      const link = { state, clientID, clientName, status: "draft", createdAt, expiresAt: createdAt + ttlMs, videos };
      await writeJson(linkKey(state), link);
      return {
        state,
        expiresAt: iso(link.expiresAt),
        uploads: videos.map(({ id }) => ({
          id,
          videoURL: storage.uploadUrl(videoKey(state, id), "video/mp4", UPLOAD_SECONDS),
          posterURL: storage.uploadUrl(posterKey(state, id), "image/jpeg", UPLOAD_SECONDS),
        })),
      };
    },

    // Puts the link live in place of the client's previous one. Safe to repeat if the answer got lost.
    async activate(state) {
      const link = await find(state);
      if (!link) return { status: "missing" };
      if (link.status !== "draft" && link.status !== "active") return { status: link.status };
      if (link.status === "draft") {
        const sizes = await Promise.all(
          link.videos.flatMap((v) => [
            storage.size(videoKey(state, v.id)).then((size) => size === v.videoBytes),
            storage.size(posterKey(state, v.id)).then((size) => size === v.posterBytes),
          ]),
        );
        if (sizes.includes(false)) return { status: "incomplete" };
        const previous = (await readJson(clientKey(link.clientID)))?.state;
        if (previous && previous !== state) link.replaces = previous;
        link.status = "active";
        await writeJson(linkKey(state), link);
        await writeJson(clientKey(link.clientID), { state });
      }
      if (link.replaces) await retire(link.replaces, "replaced");
      return { status: "active", expiresAt: iso(link.expiresAt), replaced: link.replaces ?? null };
    },

    // What Studio hasn't confirmed yet. Works after the link ended too.
    async collect(state) {
      const link = await find(state);
      if (!link) return null;
      return {
        state,
        status: statusOf(link),
        expiresAt: iso(link.expiresAt),
        items: await said(state, (await feedback(state)).filter(waiting)),
      };
    },

    async confirm(state, items) {
      const link = await find(state);
      if (!link) return false;
      const known = new Map((await feedback(state)).map((item) => [item.id, item]));
      for (const { id, withdrawn } of items) {
        const item = known.get(id);
        if (!item || (withdrawn && !item.withdrawn)) continue;
        const kind = withdrawn ? "gone" : "got";
        if (!item[kind]) await storage.put(`${feedbackPrefix(state)}${id}.${kind}`, "", "text/plain");
      }
      return true;
    },

    // Studio stops the link. A draft disappears completely.
    async stop(state) {
      const link = await find(state);
      if (!link) return false;
      if (link.status === "draft") {
        await erase(state);
        return true;
      }
      await retire(state, "stopped");
      if ((await readJson(clientKey(link.clientID)))?.state === state) await storage.delete(clientKey(link.clientID));
      return true;
    },

    // For the client's page.
    async open(state) {
      const link = await find(state);
      if (!link || link.status === "draft") return { status: "missing" };
      const status = statusOf(link);
      if (status !== "active") return { status };
      const items = await said(state, (await feedback(state)).filter((item) => !item.withdrawn));
      return {
        status,
        clientName: link.clientName,
        expiresAt: iso(link.expiresAt),
        videos: link.videos.map(({ id, title, durationSec, width, height }) => ({
          id,
          title,
          durationSec,
          width,
          height,
          videoURL: storage.downloadUrl(videoKey(state, id), WATCH_SECONDS),
          posterURL: storage.downloadUrl(posterKey(state, id), WATCH_SECONDS),
        })),
        feedback: items.map(({ withdrawn, ...item }) => item),
      };
    },

    // "ok", or why not. The id comes from the client's phone, so sending the same note again keeps one.
    async say(state, { id, videoID, kind, atSec, text }) {
      const link = await find(state);
      if (!link || link.status === "draft") return "missing";
      const status = statusOf(link);
      if (status !== "active") return status;
      const video = link.videos.find((v) => v.id === videoID);
      if (!video) return "unknown_video";
      const items = await feedback(state);
      if (items.some((item) => item.id === id)) return "ok";
      if (items.length >= MAX_FEEDBACK) return "full";
      const at = kind === "note" && atSec !== null ? Math.min(atSec, video.durationSec) : null;
      await writeJson(`${feedbackPrefix(state)}${id}.json`, { id, videoID, kind, atSec: at, text, createdAt: iso(now()) });
      return "ok";
    },

    async withdraw(state, id) {
      const link = await find(state);
      if (!link || link.status === "draft") return "missing";
      const status = statusOf(link);
      if (status !== "active") return status;
      const item = (await feedback(state)).find((i) => i.id === id);
      if (item && !item.withdrawn) await storage.put(`${feedbackPrefix(state)}${id}.withdrawn`, "", "text/plain");
      return "ok";
    },

    // Deletes what no link needs any more. Links last `ttlMs` from when they're made, before their videos are
    // uploaded, so a video older than that is always past its link's end.
    async sweep() {
      const older = (ms) => ({ modified }) => modified < now() - ms;
      const old = [
        ...(await storage.list("media/")).filter(older(ttlMs)),
        ...(await storage.list("links/")).filter(older(ttlMs + GRACE_MS)),
        ...(await storage.list("feedback/")).filter(older(ttlMs + GRACE_MS)),
        ...(await storage.list("clients/")).filter(older(ttlMs + GRACE_MS)),
      ];
      for (const { key } of old) await storage.delete(key);
      if (old.length) log.info?.(`[review] deleted ${old.length} expired file(s)`);
      return old.length;
    },
  };
}
