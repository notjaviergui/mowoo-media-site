import test from "node:test";
import assert from "node:assert/strict";
import { createHoldAudio, linearToMulaw, MULAW_TO_LINEAR, typingSound } from "../agent/audio.js";
import { silent } from "./helpers.mjs";

test("μ-law encoding matches the decoder", () => {
  assert.equal(linearToMulaw(0), 0xff, "silence");
  for (let byte = 0; byte < 256; byte += 1) {
    if (byte === 0x7f) continue; // "negative zero" decodes to 0, which encodes as 0xff
    assert.equal(linearToMulaw(MULAW_TO_LINEAR[byte]), byte);
  }
  assert.equal(MULAW_TO_LINEAR[linearToMulaw(99_999)], 32_124, "loud samples clip instead of wrapping");
});

test("the typing sound is soft, the same every time, and ends quietly so it loops", () => {
  const sound = typingSound();
  assert.deepEqual(sound, typingSound());
  assert.equal(sound.reduce((loudest, sample) => Math.max(loudest, Math.abs(sample)), 0), 5000);
  const quiet = (from, to) => sound.subarray(from * 8000, to * 8000).every((sample) => Math.abs(sample) < 50);
  assert.ok(!quiet(0, 0.1), "typing starts straight away");
  assert.ok(quiet(11.2, 12), "a pause at the end");
  let keys = 0;
  for (let i = 1; i < sound.length; i += 1) if (Math.abs(sound[i]) > 1500 && Math.abs(sound[i - 1]) <= 1500) keys += 1;
  assert.ok(keys > 40, `bursts of keystrokes (${keys})`);
});

test("hold audio fades in under silence, and pauses while muted", () => {
  const level = (base64) => Math.max(...[...Buffer.from(base64, "base64")].map((byte) => Math.abs(MULAW_TO_LINEAR[byte])));
  const hold = createHoldAudio({ sound: new Int16Array(8000).fill(4000) });
  const first = hold.mix(silent);
  assert.equal(Buffer.from(first, "base64").length, 160);
  assert.ok(level(first) < 3000, "fading in");
  hold.alone(8 * 300);
  assert.ok(level(hold.mix(silent)) > 3800, "full level after the fade");
  hold.mute();
  assert.ok(level(hold.mix(silent)) < 3000, "fades in again after a pause");
});
