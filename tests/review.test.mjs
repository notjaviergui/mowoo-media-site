import test from "node:test";
import assert from "node:assert/strict";
import {
  applyOutbox, clock, loadOutbox, nextToReview, outboxRequest, outboxResult, progressLine, readReviewLink, retryDelay, reviewMessage,
  reviewVideos, saveOutbox, videoStatus,
} from "../src/lib/review.mjs";
import { routes } from "../scripts/spa-routes.mjs";

const STATE = "a".repeat(20) + "B-_" + "9".repeat(20);
const memory = () => {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k), kept };
};
const note = (id, videoID, atSec, text = "Louder") => ({ id, videoID, kind: "note", atSec, text });
const yes = (id, videoID) => ({ id, videoID, kind: "approve", atSec: null, text: "" });

test("the review page reads its link", () => {
  assert.equal(readReviewLink(`?l=${STATE}`), STATE);
  assert.equal(readReviewLink("?l=short"), "");
  assert.equal(readReviewLink(""), "");
});

test("times read like a player's", () => {
  assert.deepEqual([0, 9.9, 75.4, 3600].map(clock), ["0:00", "0:09", "1:15", "60:00"]);
  assert.equal(clock(undefined), "0:00");
});

test("each way a link ends has plain words", () => {
  for (const problem of ["replaced", "expired", "stopped", "missing", "unavailable", "load"]) assert.ok(reviewMessage(problem), problem);
  assert.match(reviewMessage("replaced"), /newer link/);
});

test("what wasn't sent is kept, and a damaged outbox is dropped", () => {
  const storage = memory();
  const outbox = [{ op: "say", item: note("1", "a", 4) }, { op: "withdraw", id: "2" }];
  saveOutbox(storage, STATE, outbox);
  assert.deepEqual(loadOutbox(storage, STATE), outbox);
  assert.deepEqual(loadOutbox(storage, "other"), []);
  saveOutbox(storage, STATE, []);
  assert.equal(storage.kept.size, 0);
  storage.setItem(`moowo-review-${STATE}`, "{oops");
  assert.deepEqual(loadOutbox(storage, STATE), []);
  storage.setItem(`moowo-review-${STATE}`, '[null,{"op":"say"},{"op":"withdraw","id":"2"}]');
  assert.deepEqual(loadOutbox(storage, STATE), [{ op: "withdraw", id: "2" }]);
});

test("the page shows the server's list with unsent changes on top", () => {
  const list = applyOutbox([note("1", "a", 4), yes("2", "b")], [{ op: "say", item: note("3", "a", 1) }, { op: "withdraw", id: "2" }]);
  assert.deepEqual(list.map((i) => [i.id, Boolean(i.sending)]), [["1", false], ["3", true]]);
});

test("requests carry only what the server needs", () => {
  const [url, options] = outboxRequest("https://api.example.com", STATE, { op: "say", item: { ...note("1", "a", 4), createdAt: "x" } });
  assert.equal(url, `https://api.example.com/review/links/${STATE}/feedback/1`);
  assert.deepEqual(JSON.parse(options.body), { videoID: "a", kind: "note", atSec: 4, text: "Louder" });
  assert.equal(outboxRequest("https://api.example.com", STATE, { op: "withdraw", id: "1" })[1].method, "DELETE");
});

test("only a lost connection or a busy server is retried", () => {
  assert.deepEqual([200, 0, 429, 502, 404, 410, 400, 409].map(outboxResult), ["sent", "again", "again", "again", "closed", "closed", "refused", "refused"]);
  assert.deepEqual([0, 1, 9].map(retryDelay), [2000, 4000, 60000]);
});

test("cards, order and progress follow what the client said", () => {
  const videos = ["a", "b", "c"].map((id) => ({ id, title: id }));
  const list = reviewVideos(videos, [note("1", "a", 9), note("2", "a", 2), note("3", "a", null), yes("4", "b")]);
  assert.deepEqual(list[0].notes.map((n) => n.id), ["3", "2", "1"]);
  assert.deepEqual(list.map(videoStatus), ["3 notes", "Approved", "To review"]);
  assert.equal(videoStatus({ approved: false, notes: [1] }), "1 note");
  assert.equal(nextToReview(list, "a"), "c");
  assert.equal(nextToReview(list, "c"), null);
  assert.equal(nextToReview(reviewVideos(videos, []), "c"), "a");
  assert.equal(progressLine(list), "1 of 3 left to review");
  assert.equal(progressLine(reviewVideos(videos, [])), "3 to review");
  assert.match(progressLine(reviewVideos(videos, videos.map((v) => yes(v.id, v.id)))), /Thank you/);
});

test("/review is built as its own page so the link returns 200", () => assert.ok(routes.includes("review")));
