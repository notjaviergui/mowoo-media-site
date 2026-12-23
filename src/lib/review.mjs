// Pure helpers for the client review page (/review?l=<link>). Tested in tests/review.test.mjs.

const STATE = /^[A-Za-z0-9_-]{43}$/;

export const readReviewLink = (search) => {
  const state = new URLSearchParams(search).get("l") ?? "";
  return STATE.test(state) ? state : "";
};

export const reviewInfoUrl = (apiBase, state) => `${apiBase}/review/link-info/${state}`;
export const feedbackUrl = (apiBase, state, id) => `${apiBase}/review/links/${state}/feedback/${id}`;

export function reviewMessage(problem) {
  switch (problem) {
    case "replaced":
      return "There’s a newer link for your videos. Look for the latest message from your MOOWO Media contact.";
    case "expired":
      return "This link has expired. Ask your MOOWO Media contact for a new one.";
    case "stopped":
    case "missing":
      return "This link doesn’t work any more. Ask your MOOWO Media contact for a new one.";
    case "unavailable":
      return "Reviewing videos isn’t available right now. Please email us and we’ll sort it out.";
    case "load":
      return "We couldn’t load your videos. Check your connection and try again.";
    default:
      return "";
  }
}

// 75.4 → "1:15"
export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// The outbox: what the client did that the server hasn't answered yet, oldest first. It's kept in the browser,
// so closing the page on a bad connection loses nothing.
//   { op: "say", item: { id, videoID, kind, atSec, text, createdAt } }  or  { op: "withdraw", id }

const outboxKey = (state) => `moowo-review-${state}`;

export function loadOutbox(storage, state) {
  try {
    const list = JSON.parse(storage.getItem(outboxKey(state)) ?? "[]");
    return Array.isArray(list) ? list.filter((o) => (o?.op === "say" && o.item?.id) || (o?.op === "withdraw" && o.id)) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(storage, state, outbox) {
  try {
    if (outbox.length) storage.setItem(outboxKey(state), JSON.stringify(outbox));
    else storage.removeItem(outboxKey(state));
  } catch {
    // Private browsing: it still sends, it just isn't kept.
  }
}

// What the client has said so far: the server's list with the outbox applied to it.
export function applyOutbox(feedback, outbox) {
  const items = new Map((feedback ?? []).map((item) => [item.id, item]));
  for (const entry of outbox) {
    if (entry.op === "say") items.set(entry.item.id, { ...entry.item, sending: true });
    else items.delete(entry.id);
  }
  return [...items.values()];
}

// The request an outbox entry becomes.
export function outboxRequest(apiBase, state, entry) {
  if (entry.op === "withdraw") return [feedbackUrl(apiBase, state, entry.id), { method: "DELETE" }];
  const { id, videoID, kind, atSec, text } = entry.item;
  return [
    feedbackUrl(apiBase, state, id),
    { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ videoID, kind, atSec, text }) },
  ];
}

// What an answer means: "sent", "again" (try later), "closed" (the link ended), or "refused" (it will never work).
export function outboxResult(status) {
  if (status >= 200 && status < 300) return "sent";
  if (status === 404 || status === 410) return "closed";
  if (status === 429 || status >= 500 || !status) return "again";
  return "refused";
}

export const retryDelay = (tries) => Math.min(60_000, 2_000 * 2 ** Math.min(tries, 5));

// Each video with its notes in time order (whole-video notes first) and its approval, if any.
export function reviewVideos(videos, feedback) {
  return (videos ?? []).map((video) => {
    const mine = feedback.filter((item) => item.videoID === video.id);
    const approvals = mine.filter((item) => item.kind === "approve");
    const notes = mine.filter((item) => item.kind === "note").sort((a, b) => (a.atSec ?? -1) - (b.atSec ?? -1));
    return { ...video, notes, approvals, approved: approvals.length > 0 };
  });
}

export function videoStatus(video) {
  if (video.approved) return "Approved";
  if (video.notes.length) return `${video.notes.length} ${video.notes.length === 1 ? "note" : "notes"}`;
  return "To review";
}

// After an approval: the next video still waiting for an answer, looking forward first, then from the start.
export function nextToReview(videos, id) {
  const from = videos.findIndex((video) => video.id === id);
  const order = [...videos.slice(from + 1), ...videos.slice(0, Math.max(from, 0))];
  return order.find((video) => !video.approved && !video.notes.length)?.id ?? null;
}

export function progressLine(videos) {
  const left = videos.filter((video) => !video.approved && !video.notes.length).length;
  if (!videos.length) return "";
  if (!left) return "That’s all of them. Thank you!";
  return left === videos.length ? `${left} to review` : `${left} of ${videos.length} left to review`;
}
