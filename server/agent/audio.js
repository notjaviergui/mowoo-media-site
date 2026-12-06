// Phone audio helpers: Twilio streams 8 kHz G.711 μ-law, and GPT-Live speaks it natively.

const RATE = 8000;

// μ-law byte → linear sample.
export const MULAW_TO_LINEAR = new Int16Array(256).map((_, byte) => {
  const u = ~byte & 0xff;
  const magnitude = ((((u & 0x0f) << 3) + 0x84) << ((u >> 4) & 7)) - 0x84;
  return u & 0x80 ? -magnitude : magnitude;
});

// Linear sample → μ-law byte (G.711).
export function linearToMulaw(value) {
  let sample = Math.max(-32635, Math.min(32635, Math.round(value)));
  const sign = sample < 0 ? 0x80 : 0;
  if (sign) sample = -sample;
  sample += 0x84;
  let exponent = 7;
  for (let mask = 0x4000; (sample & mask) === 0 && exponent > 0; mask >>= 1) exponent -= 1;
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

// Small seeded generator, so the sound is the same on every call and in tests.
function seeded(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One key: a crisp click on the way down, a body tone, and a softer click on release.
function keystroke(out, at, random, { strength, pitch }) {
  const strike = (start, level, tone) => {
    let previous = 0;
    for (let i = 0; i < 0.04 * RATE && start + i < out.length; i += 1) {
      const t = i / RATE;
      const noise = random() * 2 - 1;
      const click = (noise - previous * 0.7) * Math.exp(-t / 0.003);
      previous = noise;
      const body = Math.sin(2 * Math.PI * pitch * t) * Math.exp(-t / 0.01);
      out[start + i] += level * (0.8 * click + tone * body);
    }
  };
  strike(at, strength, 0.6);
  strike(at + Math.round((0.05 + random() * 0.03) * RATE), strength * 0.35, 0.2);
}

// Soft keyboard typing: short bursts of words with thinking pauses. Ends in a pause, so it loops.
export function typingSound({ seconds = 12, seed = 11, peak = 5000 } = {}) {
  const random = seeded(seed);
  const out = new Float32Array(seconds * RATE);
  const end = seconds - 1;
  let time = 0.05; // start typing straight away
  while (time < end) {
    const words = 2 + Math.floor(random() * 4);
    for (let word = 0; word < words && time < end; word += 1) {
      const letters = 2 + Math.floor(random() * 6);
      for (let key = 0; key < letters && time < end; key += 1) {
        keystroke(out, Math.round(time * RATE), random, { strength: 0.6 + random() * 0.4, pitch: 450 + random() * 250 });
        time += 0.07 + random() * 0.09;
      }
      keystroke(out, Math.round(time * RATE), random, { strength: 0.9, pitch: 380 }); // space bar
      time += 0.12 + random() * 0.15;
    }
    time += 0.4 + random() * 0.8;
  }
  let loudest = 0;
  for (const value of out) loudest = Math.max(loudest, Math.abs(value));
  return Int16Array.from(out, (value) => Math.round((value / (loudest || 1)) * peak));
}

let typing = null;

// Plays the typing loop into the call: under the agent's silent audio, or on its own between
// sessions. It fades in each time it resumes, and pauses (rather than skips) while muted.
export function createHoldAudio({ sound = (typing ??= typingSound()), fadeMs = 250 } = {}) {
  let cursor = 0;
  let gain = 0;
  const step = 1 / ((fadeMs * RATE) / 1000);
  const next = () => {
    const value = sound[cursor] * gain;
    cursor = (cursor + 1) % sound.length;
    gain = Math.min(1, gain + step);
    return value;
  };
  return {
    mix(base64) {
      const bytes = Buffer.from(base64, "base64");
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = linearToMulaw(MULAW_TO_LINEAR[bytes[i]] + next());
      return bytes.toString("base64");
    },
    alone(byteCount) {
      const bytes = Buffer.alloc(byteCount);
      for (let i = 0; i < byteCount; i += 1) bytes[i] = linearToMulaw(next());
      return bytes.toString("base64");
    },
    mute() {
      gain = 0;
    },
  };
}
