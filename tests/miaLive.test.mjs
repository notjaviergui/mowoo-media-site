import test from "node:test";
import assert from "node:assert/strict";
import { applyLiveEvent, describeError, startMiaCall, visibleText } from "../src/lib/miaLive.mjs";

const said = (role, delta, start_ms) => ({
  type: role === "mia" ? "session.output_transcript.delta" : "session.input_transcript.delta",
  delta,
  start_ms,
});

test("live transcript fragments group into turns, late fragments included", () => {
  let turns = [];
  for (const event of [
    said("mia", " Hi,", 0),
    said("mia", " this is Mia.", 300),
    said("visitor", " I run a café", 3000),
    said("mia", " Nice", 5000),
    said("visitor", "?", 4000),
    said("mia", " What's your goal?", 5300),
    { type: "session.usage.updated" },
  ]) {
    turns = applyLiveEvent(turns, event);
  }
  assert.deepEqual(
    turns.map((turn) => [turn.role, visibleText(turn.text)]),
    [
      ["mia", "Hi, this is Mia."],
      ["visitor", "I run a café?"],
      ["mia", "Nice What's your goal?"],
    ],
  );
  assert.equal(visibleText(" . "), "");
});

test("only the latest turns are kept on screen", () => {
  let turns = [];
  for (let i = 0; i < 12; i += 1) turns = applyLiveEvent(turns, said(i % 2 ? "mia" : "visitor", `turn ${i}`, i * 1000));
  assert.equal(turns.length, 8);
  assert.equal(turns.at(-1).text, "turn 11");
});

test("errors read as plain guidance", () => {
  assert.match(describeError({ name: "NotAllowedError" }), /Microphone access is blocked/);
  assert.match(describeError({ name: "NotFoundError" }), /No microphone/);
  assert.equal(describeError({ userMessage: "Mia is busy." }), "Mia is busy.");
  assert.match(describeError(new Error("x")), /call or text instead/);
});

function fakeBrowser({ response }) {
  const calls = { stopped: 0, closed: 0, sent: [] };
  const track = { stop: () => calls.stopped++ };
  const channel = { readyState: "open", send: (data) => calls.sent.push(JSON.parse(data)) };
  class RTCPeerConnection {
    connectionState = "new";
    addTrack() {}
    createDataChannel(name) {
      calls.channelName = name;
      calls.channel = channel;
      return channel;
    }
    async createOffer() {
      return { type: "offer", sdp: "v=0 offer" };
    }
    async setLocalDescription() {}
    async setRemoteDescription(answer) {
      calls.answer = answer;
    }
    close() {
      calls.closed++;
    }
  }
  const env = {
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track] }) } },
    RTCPeerConnection,
    Audio: class {},
    fetch: async (url, init) => {
      calls.request = { url, init };
      return response;
    },
    setTimeout: (fn) => {
      fn.length === 0 && calls.timers?.push(fn);
      return 1;
    },
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
  };
  calls.timers = [];
  return { env, calls };
}

test("starting a call posts the WebRTC offer to our API and applies the answer", async () => {
  const { env, calls } = fakeBrowser({
    response: new Response("v=0 answer", { status: 201, headers: { "X-Mia-Max-Seconds": "120" } }),
  });
  const statuses = [];
  const events = [];
  const stop = await startMiaCall({ apiBase: "https://api.example.com", env, onStatus: (s) => statuses.push(s), onEvent: (e) => events.push(e) });
  assert.equal(calls.request.url, "https://api.example.com/api/agent/call");
  assert.equal(calls.request.init.body, "v=0 offer");
  assert.equal(calls.request.init.headers["Content-Type"], "application/sdp");
  assert.deepEqual(calls.answer, { type: "answer", sdp: "v=0 answer" });
  assert.equal(calls.channelName, "oai-events");

  calls.channel.onmessage({ data: JSON.stringify({ type: "session.started" }) });
  assert.deepEqual(statuses, ["connecting", "live"]);
  assert.equal(events[0].type, "session.started");

  stop();
  stop();
  assert.deepEqual(calls.sent, [{ type: "session.close" }]);
  assert.equal(calls.stopped, 1, "microphone released");
  assert.deepEqual(statuses, ["connecting", "live", "ended"]);
});

test("a refused call cleans up and surfaces the server's message", async () => {
  const { env, calls } = fakeBrowser({
    response: new Response(JSON.stringify({ error: "Mia is busy with other visitors." }), { status: 503 }),
  });
  await assert.rejects(startMiaCall({ apiBase: "https://api.example.com", env }), (error) => {
    assert.equal(describeError(error), "Mia is busy with other visitors.");
    return true;
  });
  assert.equal(calls.stopped, 1);
  assert.equal(calls.closed, 1);
});
