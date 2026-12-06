import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { createHoldAudio, MULAW_TO_LINEAR } from "./audio.js";
import { endDemoTool, startDemoTool } from "./demos.js";
import {
  delegateInstructions,
  demoDelegateInstructions,
  demoGreetingInput,
  demoInstructions,
  greetingInput,
  instructionsFor,
  postDemoInput,
} from "./prompt.js";
import { toSms } from "./sms.js";
import { canText, firstText, isHiddenCaller, maskNumber } from "./twilio.js";

const OPEN = 1;
// While a business demo is being built the caller hears soft typing, in Mia's silences and in the
// gap while the call switches voices, until the demo agent starts speaking.
const HOLD_AFTER_VOICE_MS = 700; // typing waits this long after anyone on our side stops talking
const HOLD_MAX_MS = 120_000;
const HOLD_AHEAD_MS = 80; // typing queued at Twilio while no session is streaming
const MAX_TEXTS_PER_CALL = 2;
const BYE = /\b(good ?bye|bye|take care|have a (good|great|nice) (one|day|night|weekend))\b/i;
const END_DEMO = /\b(end|stop|exit|finish) (the |this )?demo\b/i;
// The demo agent's own hand-back line ("I'll hand you back to Mia").
const HAND_BACK = /\b(hand(ing)?|pass(ing)?|transfer(ring)?|send(ing)?|put(ting)?) you back\b|\bback (over )?to Mia\b/i;
const PCMU = { type: "audio/pcmu", rate: 8000 };
export const LIVE_URL = "wss://api.openai.com/v1/live/sessions";

// GPT-Live hands tool work to a backend model ("responses" delegation); these run on our server.
export const phoneTools = [
  {
    type: "function",
    name: "send_text",
    description:
      "Text the caller at the number they are calling from. Use only after the caller asks for something in writing or agrees to a text.",
    parameters: {
      type: "object",
      properties: {
        message: {
          type: "string",
          description: "Plain-text SMS under 300 characters, signed as Mia from Moowo.",
        },
      },
      required: ["message"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "send_booking_link",
    description: "Text the caller the link to book a 15-minute call with the Moowo team. The server writes the text.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  startDemoTool,
  {
    type: "function",
    name: "end_call",
    description: "Hang up. Use only after Mia has said goodbye and the caller is finished.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
];

const delegation = (config, instructions, tools) => ({
  type: "responses",
  responses: { model: config.delegateModel, instructions, tools, tool_choice: "auto", reasoning: { effort: "low" } },
});

const HIDDEN_NOTE = `

# This caller's number is hidden
You can't text them, and the business demo needs a caller ID you can see, so don't offer either. If they ask, say they can call back without hiding their number, or text this number.`;

// Twilio streams 8 kHz μ-law; GPT-Live speaks it natively (audio/pcmu), so no resampling.
export function phoneSession(config, history = [], { afterDemo = null, hiddenCaller = false } = {}) {
  return {
    model: config.voiceModel,
    instructions: instructionsFor("phone", history, { bookingUrl: config.bookingUrl }) + (hiddenCaller ? HIDDEN_NOTE : ""),
    audio: { format: PCMU, output: { voice: config.voice } },
    input: [afterDemo ? postDemoInput(afterDemo) : greetingInput(history.length > 0)],
    delegation: delegation(config, delegateInstructions({ bookingUrl: config.bookingUrl }), phoneTools),
  };
}

// The business's test agent: its own voice, instructions built from the website brief, and one
// tool to hand back to Mia. (GPT-Live fixes voice and instructions at session start, so the call
// moves to a new session rather than updating Mia's.)
export function demoSession(config, demo) {
  return {
    model: config.voiceModel,
    instructions: demoInstructions(demo, "phone"),
    audio: { format: PCMU, output: { voice: config.demoVoice } },
    input: [demoGreetingInput(demo.brief)],
    delegation: delegation(config, demoDelegateInstructions(demo), [endDemoTool]),
  };
}

// Drops stray punctuation fragments and joins what is left back into whole turns.
export function cleanTranscript(entries) {
  const turns = [];
  for (const entry of entries) {
    const text = entry.text.replace(/\s+/g, " ").replace(/^[\s.,!?]+/, "").trim();
    if (!text) continue;
    const last = turns.at(-1);
    if (last && last.role === entry.role && last.channel === entry.channel) last.text += ` ${text}`;
    else turns.push({ role: entry.role, text, channel: entry.channel });
  }
  return turns;
}

// Tells Mia's speech apart from the silence GPT-Live streams between turns (its output is
// continuous, real-time audio).
export function isVoiced(base64, threshold = 600) {
  const bytes = Buffer.from(base64 ?? "", "base64");
  let loud = 0;
  for (const byte of bytes) if (Math.abs(MULAW_TO_LINEAR[byte]) > threshold && ++loud > 8) return true;
  return false;
}

// The voice webhook (signature-checked) gives each call a one-time token that its media stream
// must present, so nobody can open a stream, or choose who gets texted, directly.
export function createCallRegistry({ ttlMs = 30_000, now = Date.now } = {}) {
  const calls = new Map();
  return {
    register(call) {
      for (const [token, entry] of calls) if (entry.expires <= now()) calls.delete(token);
      const token = randomUUID();
      calls.set(token, { ...call, expires: now() + ttlMs });
      return token;
    },
    claim(token) {
      const entry = calls.get(token);
      calls.delete(token);
      return entry && entry.expires > now() ? entry : null;
    },
  };
}

export const connectLive = (config) =>
  new WebSocket(LIVE_URL, { headers: { Authorization: `Bearer ${config.openaiKey}` } });

export function bridgeCall({
  twilio,
  config,
  registry,
  slots,
  threads,
  optedOut,
  sendSms,
  demos = null, // createDemoService(): "try an agent for your business"
  liveCalls = null, // Map of number → this call, so texts sent mid-call reach it
  connect = () => connectLive(config),
  log = console,
  timers = { setTimeout, clearTimeout, setInterval, clearInterval },
  now = Date.now,
}) {
  let live = null; // the current GPT-Live socket (Mia's, or the demo agent's)
  let ready = false;
  let segment = 0; // increments with each Live session on this call
  let mode = "mia";
  let demo = null; // the demo record while the business agent is on the line
  let demoTried = false;
  let demoTimers = [];
  let swap = null; // pending move to another Live session
  let call = null;
  let streamSid = null;
  let release = null;
  let closed = false;
  let startedAt = now();
  let lastVoiceAt = 0;
  let lastHeardAt = 0;
  let hangup = null; // { mark, afterMs, timers } once Mia is ending the call
  let textsSent = 0;
  let bookingSent = false;
  let hold = null; // { audio, cancel } while the caller hears typing
  let lastAudioAt = 0; // when the current session last streamed audio
  let heldUntil = 0; // how far ahead typing alone has been queued at Twilio
  const notes = []; // texts that arrived while a session was starting
  const transcript = []; // { role, text, channel, startMs, segment }
  const pending = new Set();

  const toTwilio = (message) => twilio.readyState === OPEN && twilio.send(JSON.stringify(message));
  const sendTo = (socket, message) => socket?.readyState === OPEN && socket.send(JSON.stringify(message));
  const toLive = (message) => sendTo(live, message);
  const track = (id, clear) => {
    const entry = { id, clear };
    pending.add(entry);
    return () => {
      clear(id);
      pending.delete(entry);
    };
  };
  const later = (ms, fn) => track(timers.setTimeout(fn, ms), timers.clearTimeout);
  const every = (ms, fn) => track(timers.setInterval(fn, ms), timers.clearInterval);
  // Hidden caller IDs all look alike, so they get no memory, no mid-call texts and no demos.
  const known = () => Boolean(call) && !isHiddenCaller(call.from);

  // Live streams transcript fragments with session-timeline times but no turn boundaries.
  // Split on speaker change, and fold late fragments back into the turn they belong to.
  function hear(role, delta, startMs = Number.MAX_SAFE_INTEGER) {
    if (!delta) return;
    const same = (entry) => entry?.role === role && entry.segment === segment;
    const last = transcript.at(-1);
    const previous = transcript.at(-2);
    if (same(last)) last.text += delta;
    else if (last && same(previous) && startMs < last.startMs) previous.text += delta;
    else transcript.push({ role, text: delta, channel: mode === "demo" ? "demo" : "call", startMs, segment });

    if (role === "user") {
      lastHeardAt = now();
      if (hangup && startMs > hangup.afterMs) cancelHangup(); // They kept talking: let Mia answer.
    }
    const [them, agent] = [transcript.at(-2), transcript.at(-1)];
    if (mode === "demo") {
      // Fragments can split "end" from "demo", so read everything the caller said in this demo.
      const said = (who) =>
        transcript
          .filter((entry) => entry.role === who && entry.segment === segment)
          .map((entry) => entry.text)
          .join(" ")
          .replace(/[^\p{L}\p{N}']+/gu, " ");
      if (END_DEMO.test(said("user"))) leaveDemo("asked");
      else if (role === "assistant" && HAND_BACK.test(said("assistant"))) leaveDemo("handed-back");
      else if (agent?.role === "assistant" && them?.role === "user" && BYE.test(them.text) && BYE.test(agent.text)) {
        leaveDemo("goodbye");
      }
      return;
    }
    if (agent?.role === "assistant" && them?.role === "user" && BYE.test(them.text) && BYE.test(agent.text)) {
      hangUpAfterSpeech(agent.startMs);
    }
  }

  function finish(reason) {
    if (closed) return;
    closed = true;
    pending.forEach(({ id, clear }) => clear(id));
    hold = null;
    release?.();
    if (call && liveCalls?.get(call.from) === handle) liveCalls.delete(call.from);
    if (call && demoTried) demos?.store.end(call.from); // Texts go back to Mia after the call.
    if (known()) {
      // Demo turns stay out of Mia's memory; they're deleted with the demo.
      const kept = transcript.filter((entry) => entry.channel !== "demo");
      for (const entry of cleanTranscript(kept)) threads.add(call.from, entry.role, entry.text, entry.channel);
    }
    try {
      toLive({ type: "session.close" });
      live?.close();
    } catch {}
    try {
      if (twilio.readyState === OPEN) twilio.close(); // Ends <Connect>, which ends the call.
    } catch {}
    if (call) {
      const secs = Math.round((now() - startedAt) / 1000);
      log.info?.(`[call] ${maskNumber(call.from)} ended (${reason}) after ${secs}s, ${transcript.length} turns`);
    }
  }

  // Once Mia has stopped talking, mark the stream; hang up when Twilio has played up to it.
  function hangUpAfterSpeech(afterMs = 0) {
    if (hangup || closed) return;
    const askedAt = now();
    hangup = { mark: null, afterMs, timers: [] };
    hangup.timers.push(
      every(250, () => {
        if (!hangup || hangup.mark || now() - askedAt < 800 || now() - lastVoiceAt < 900) return;
        hangup.mark = "hangup";
        toTwilio({ event: "mark", streamSid, mark: { name: "hangup" } });
      }),
      later(15_000, () => finish("hangup-timeout")),
    );
  }
  function cancelHangup() {
    hangup?.timers.forEach((cancel) => cancel());
    hangup = null;
  }

  // Opens a GPT-Live session and makes it the one the caller hears. Events from earlier
  // sessions are ignored once they've been replaced.
  function openLive(session) {
    const previous = live;
    const socket = connect();
    live = socket;
    ready = false;
    segment += 1;
    const current = () => socket === live && !closed;
    socket.on("open", () => current() && sendTo(socket, { type: "session.start", session }));
    socket.on("message", (raw) => {
      if (!current()) return;
      try {
        onLive(JSON.parse(raw), socket);
      } catch {}
    });
    socket.on("error", (error) => {
      if (!current()) return;
      log.error?.(`[call] live socket error: ${error.message}`);
      finish("live-error");
    });
    socket.on("close", () => current() && finish("live-closed"));
    if (previous) {
      try {
        sendTo(previous, { type: "session.close" });
        previous.close();
      } catch {}
    }
  }

  function startHold() {
    if (hold || closed || !config.demoHoldSound) return;
    hold = { audio: createHoldAudio(), cancel: [every(20, fillGap), later(HOLD_MAX_MS, stopHold)] };
  }

  function stopHold() {
    hold?.cancel.forEach((cancel) => cancel());
    hold = null;
  }

  // No session is streaming (the call is switching voices): keep a little typing queued.
  function fillGap() {
    const at = now();
    if (at - lastAudioAt < 100 || at - lastVoiceAt < HOLD_AFTER_VOICE_MS) return;
    const from = Math.max(heldUntil, at);
    const frames = Math.floor((at + HOLD_AHEAD_MS - from) / 20);
    if (frames < 1) return;
    toTwilio({ event: "media", streamSid, media: { payload: hold.audio.alone(frames * 160) } });
    heldUntil = from + frames * 20;
  }

  // Agent audio on its way to the caller: typing goes under its silences only, and stops for good
  // once the demo agent speaks.
  function withHold(delta, voice) {
    if (heldUntil > now()) toTwilio({ event: "clear", streamSid }); // drop queued typing, not speech
    heldUntil = 0;
    if (!hold) return delta;
    if (voice || now() - lastVoiceAt < HOLD_AFTER_VOICE_MS) {
      hold.audio.mute();
      if (voice && mode === "demo") stopHold();
      return delta;
    }
    return hold.audio.mix(delta);
  }

  // Moves the call to another session once whoever is speaking has finished: waits up to
  // graceMs for the current agent to start its hand-over line, then for 900 ms of quiet.
  function swapWhenQuiet(next, { graceMs = 2_500, maxMs = 15_000 } = {}) {
    if (closed || swap) return;
    const askedAt = now();
    const go = () => {
      swap?.forEach((cancel) => cancel());
      swap = null;
      if (!closed) next();
    };
    swap = [
      every(250, () => {
        if (now() - askedAt < 800) return;
        if (lastVoiceAt < askedAt && now() - askedAt < graceMs) return;
        if (now() - lastVoiceAt < 900) return;
        go();
      }),
      later(maxMs, go),
    ];
  }

  function enterDemo(record) {
    mode = "demo";
    demo = record;
    demoTried = true;
    log.info?.(`[call] ${maskNumber(call.from)} switched to the demo agent for ${record.website}`);
    openLive(demoSession(config, record));
    // Keep the demo short: ask the agent to wrap up, then hand back to Mia regardless.
    demoTimers = [
      later(config.demoMaxCallSeconds * 1000, () => {
        toLive({
          type: "session.instructions.append",
          delegation_id: null,
          content: "The demo time is up. In one short sentence, thank them and say you're handing them back to Mia.",
        });
        demoTimers.push(later(2_000, () => leaveDemo("time-limit")));
      }),
    ];
  }

  function leaveDemo(reason) {
    if (mode !== "demo" || swap) return;
    log.info?.(`[call] ${maskNumber(call.from)} leaving the demo (${reason})`);
    swapWhenQuiet(() => {
      demoTimers.forEach((cancel) => cancel());
      demoTimers = [];
      const finished = demo;
      mode = "mia";
      demo = null;
      demos?.store.end(call.from);
      const history = [...threads.get(call.from), ...cleanTranscript(transcript.filter((entry) => entry.channel !== "demo"))];
      openLive(phoneSession(config, history, { afterDemo: finished }));
    });
  }

  function textBlocked() {
    if (!canText(call.from, config.smsAllowedPrefixes)) return { ok: false, reason: "This caller ID can't receive texts from us." };
    if (optedOut.has(call.from)) return { ok: false, reason: "This number has opted out of texts." };
    return null;
  }

  let textedThisCall = false;
  async function text(message) {
    const body = textedThisCall ? message : firstText(message); // First one names us and says how to stop.
    await sendSms({ to: call.from, body });
    textedThisCall = true;
    transcript.push({ role: "assistant", text: `[texted] ${body}`, channel: "text", startMs: -1, segment: null });
    return { ok: true, sent_to: "the number they are calling from", message: body };
  }

  async function sendText(args) {
    const blocked = textBlocked();
    if (blocked) return blocked;
    if (textsSent >= MAX_TEXTS_PER_CALL) return { ok: false, reason: "Already sent the most texts allowed on one call." };
    const body = toSms(args?.message, 480);
    if (!body) return { ok: false, reason: "The message was empty." };
    try {
      const result = await text(body);
      textsSent += 1;
      return result;
    } catch (error) {
      log.error?.(`[call] text to ${maskNumber(call.from)} failed: ${error.message}`);
      return { ok: false, reason: "The text could not be sent." };
    }
  }

  // The booking link is a fixed text, so the URL is always exact.
  async function sendBookingLink() {
    const blocked = textBlocked();
    if (blocked) return blocked;
    if (bookingSent) return { ok: false, reason: "The booking link was already texted on this call." };
    try {
      bookingSent = true;
      return await text(`Book a 15-min call with Moowo: ${config.bookingUrl} – Mia`);
    } catch (error) {
      bookingSent = false;
      log.error?.(`[call] booking text to ${maskNumber(call.from)} failed: ${error.message}`);
      return { ok: false, reason: "The text could not be sent." };
    }
  }

  let nextDemo = null;
  async function startDemo(args) {
    if (!demos) return { ok: false, reason: "Business demos aren't available right now." };
    if (!known()) {
      return {
        ok: false,
        reason: "Business demos need a caller ID we can see. They can call back without hiding their number, or text this number.",
      };
    }
    if (mode !== "mia" || nextDemo) return { ok: false, reason: "A demo is already starting." };
    startHold(); // until the demo agent speaks, or the build fails
    const outcome = await demos.start({
      number: call.from,
      website: args?.website,
      details: args?.details,
      channel: "call",
    });
    if (closed) return { ok: false, reason: "The call ended." };
    if (!outcome.ok) {
      stopHold();
      return { ok: false, reason: outcome.reason, thin: Boolean(outcome.thin) };
    }
    nextDemo = outcome.demo;
    return {
      ok: true,
      agentName: outcome.demo.brief.agentName,
      businessName: outcome.demo.brief.businessName,
      next: "Call no other tool now. Say one short sentence handing over; the switch happens as soon as you finish speaking.",
    };
  }

  async function onToolCall(item, socket) {
    const reply = (output, more = true) => {
      if (socket !== live) return; // That session has been replaced.
      sendTo(socket, {
        type: "response.item.create",
        item: { type: "function_call_output", call_id: item.call_id, output: JSON.stringify(output) },
      });
      if (more) sendTo(socket, { type: "response.create" });
    };
    let args = {};
    try {
      args = JSON.parse(item.arguments || "{}");
    } catch {}

    switch (item.name) {
      case "end_call":
        hangUpAfterSpeech(transcript.findLast((entry) => entry.role === "assistant")?.startMs ?? 0);
        return reply({ ok: true }, false);
      case "end_demo":
        reply({ ok: true }, false);
        return leaveDemo("tool");
      case "send_text":
        return reply(await sendText(args));
      case "send_booking_link":
        return reply(await sendBookingLink());
      case "start_business_demo": {
        const output = await startDemo(args);
        reply(output);
        if (output.ok && socket === live) {
          const record = nextDemo;
          // Give Mia time to say her hand-over line, then switch voices.
          swapWhenQuiet(() => {
            nextDemo = null;
            enterDemo(record);
          }, { graceMs: 6_000 });
        } else nextDemo = null;
        return;
      }
      default:
        return reply({ ok: false, reason: `Unknown tool ${item.name}` });
    }
  }

  // A text the caller sends to this number mid-call (a website that's hard to say, for example).
  function deliverText(body) {
    const clean = String(body).replace(/\s+/g, " ").trim().slice(0, 300);
    if (!clean || closed) return;
    transcript.push({ role: "user", text: `[texted] ${clean}`, channel: "text", startMs: -1, segment: null });
    const note = {
      type: "session.instructions.append",
      delegation_id: null,
      content: `Note: the caller just texted this number during the call: "${clean}". Respond to it out loud now.`,
    };
    if (ready) toLive(note);
    else notes.push(note);
  }
  const handle = { deliverText };

  function onLive(event, socket) {
    switch (event.type) {
      case "session.started":
        ready = true;
        log.info?.(`[call] ${maskNumber(call.from)} ${mode === "demo" ? "demo" : "live"} session started`);
        notes.splice(0).forEach(toLive);
        break;
      case "session.output_audio.delta": {
        const voice = isVoiced(event.delta);
        if (voice) lastVoiceAt = now();
        lastAudioAt = now();
        const payload = withHold(event.delta, voice);
        toTwilio({ event: "media", streamSid, media: { payload } });
        break;
      }
      case "session.input_transcript.delta":
        hear("user", event.delta, event.start_ms);
        break;
      case "session.output_transcript.delta":
        hear("assistant", event.delta, event.start_ms);
        break;
      case "response.event": {
        const inner = event.event;
        if (inner?.type === "response.output_item.done" && inner.item?.type === "function_call") {
          onToolCall(inner.item, socket).catch((error) => log.error?.(`[call] tool error: ${error.message}`));
        }
        break;
      }
      case "session.closed":
        finish(`live-${event.reason || "closed"}`);
        break;
      case "error":
        log.error?.(`[call] live error: ${event.error?.code || event.error?.type || "unknown"}`);
        break;
    }
  }

  function startLive() {
    openLive(phoneSession(config, known() ? threads.get(call.from) : [], { hiddenCaller: !known() }));

    // A line left open in silence (both sides quiet for 40s) is hung up, unless a demo is building.
    lastHeardAt = now();
    every(5_000, () => {
      if (!hold && now() - Math.max(lastHeardAt, lastVoiceAt) > 40_000) finish("silence");
    });

    // Keep demo calls bounded: ask Mia to wrap up, then end regardless.
    later(config.maxCallSeconds * 1000, () => {
      toLive({
        type: "session.instructions.append",
        delegation_id: null,
        content:
          "This demo call has reached its time limit. In one or two short sentences, say you need to wrap up, mention they can text this number or email hello@moowomedia.com, and say goodbye.",
      });
      later(4_000, hangUpAfterSpeech);
      later(40_000, () => finish("time-limit"));
    });
  }

  twilio.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    switch (message.event) {
      case "start": {
        streamSid = message.start?.streamSid;
        call = registry.claim(message.start?.customParameters?.token);
        if (!call) {
          log.warn?.("[call] media stream rejected: unknown or expired token");
          return finish("bad-token");
        }
        release = slots.acquire();
        if (!release) return finish("busy");
        startedAt = now();
        if (known()) liveCalls?.set(call.from, handle);
        log.info?.(`[call] ${maskNumber(call.from)} connected`);
        startLive();
        break;
      }
      case "media":
        if (ready) toLive({ type: "session.input_audio.append", audio: message.media?.payload });
        break;
      case "mark":
        if (message.mark?.name === "hangup" && hangup?.mark === "hangup") finish("ended-by-mia");
        break;
      case "stop":
        finish("caller-hung-up");
        break;
    }
  });
  twilio.on("close", () => finish("stream-closed"));
  twilio.on("error", () => finish("stream-error"));

  return { finish, deliverText };
}
