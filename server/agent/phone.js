import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { createHoldAudio, MULAW_TO_LINEAR } from "./audio.js";
import { callConsentRecord } from "./consent.js";
import { endDemoTool, makeDemoText, MAX_DEMO_TEXTS, sendDemoTextTool, startDemoTool } from "./demos.js";
import {
  delegateInstructions,
  demoDelegateInstructions,
  demoGreetingInput,
  demoInstructions,
  greetingInput,
  instructionsFor,
  postDemoInput,
  TEXT_CONSENT_SCRIPT,
} from "./prompt.js";
import { toSms } from "./sms.js";
import { canText, firstText, isHiddenCaller, maskNumber } from "./twilio.js";

const OPEN = 1;
// While a business demo is being built the caller hears soft typing, in Mia's silences and in the
// gap while the call switches voices, until the demo agent starts speaking.
const HOLD_AFTER_VOICE_MS = 700; // typing waits this long after anyone on our side stops talking
const HOLD_MAX_MS = 120_000;
const HOLD_AHEAD_MS = 80; // typing queued at Twilio while no session is streaming
// The consent script promises up to five texts per call: at most two from Mia, two demo samples,
// and the booking link, which always keeps its place.
const MAX_TEXTS_PER_CALL = 5;
const MAX_MIA_TEXTS = 2;
// The consent script's closing question, and the caller's answer to it.
const CONSENT_ASK = /would you like me to text you/i;
const YES = /\b(yes|yeah|yep|yup|sure|ok|okay|please|go ahead|of course|absolutely|definitely|sounds good)\b/i;
const NO = /\b(no|nope|nah|don't|do not|not now|rather not)\b/i;
// A switch to the next session waits for this much quiet from the current speaker, or for a
// longer pause if the hand-over line was never heard.
const SWITCH_QUIET_MS = 500;
const FALLBACK_QUIET_MS = 1_500;
// GPT-Live only moves on while it hears audio, so a session opened early hears this until it's live.
const SILENCE = Buffer.alloc(160, 0xff).toString("base64");
const BYE = /\b(good ?bye|bye|take care|have a (good|great|nice) (one|day|night|weekend))\b/i;
const END_DEMO = /\b(end|stop|exit|finish) (the |this )?demo\b/i;
// The demo agent's own hand-back line ("I'll hand you back to Mia").
// Mia's hand-over line ("I'm connecting you to Sam now"); the agent's name also counts.
const HAND_OVER = /\b(connect(ing)? you|hand(ing)? you (over )?to|put(ting)? you through|pass(ing)? you (over )?to)\b/i;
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
export function phoneSession(config, history = [], { afterDemo = null, hiddenCaller = false, textsAllowed = false } = {}) {
  return {
    model: config.voiceModel,
    instructions: instructionsFor("phone", history, { bookingUrl: config.bookingUrl }) + (hiddenCaller ? HIDDEN_NOTE : ""),
    audio: { format: PCMU, output: { voice: config.voice } },
    input: afterDemo ? postDemoInput(afterDemo, { textsAllowed }) : [greetingInput(history.length > 0)],
    delegation: delegation(config, delegateInstructions({ bookingUrl: config.bookingUrl }), phoneTools),
  };
}

// The business's test agent: its own voice, instructions built from the website brief, a tool to
// hand back to Mia and one to text sample follow-ups. (GPT-Live fixes voice and instructions at
// session start, so the call moves to a new session rather than updating Mia's.)
export function demoSession(config, demo, { ownerNotes = "", paymentLinks = false } = {}) {
  return {
    model: config.voiceModel,
    instructions: demoInstructions(demo, "phone", { ownerNotes, paymentLinks }),
    audio: { format: PCMU, output: { voice: config.demoVoice } },
    input: [demoGreetingInput(demo.brief)],
    delegation: delegation(config, demoDelegateInstructions(demo, { paymentLinks }), [endDemoTool, sendDemoTextTool]),
  };
}

const flat = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

// μ-law is one byte per sample at 8 kHz.
const audioMs = (base64) => Buffer.byteLength(base64 ?? "", "base64") / 8;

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
  payments = null, // createPaymentLinks(): Stripe test-mode links for demo texts
  liveCalls = null, // Map of number → this call, so texts sent mid-call reach it
  consentLog = null, // createConsentLog(): stored proof of each yes or no to the consent script
  connect = () => connectLive(config),
  log = console,
  timers = { setTimeout, clearTimeout, setInterval, clearInterval },
  now = Date.now,
}) {
  let live = null; // the current GPT-Live socket (Mia's, or the demo agent's)
  let prepared = null; // the next session, opened early so the switch has no gap
  let ready = false;
  let segment = 0; // increments with each Live session on this call
  let mode = "mia";
  let demo = null; // the demo record while the business agent is on the line
  let demoTried = false;
  let demoTimers = [];
  let swap = null; // pending move to another Live session
  let demoTurns = 0; // the caller's turns in this demo
  let notesFrom = 0; // transcript index where the demo build started
  let handOver = null; // { name, said } while the demo waits for Mia's hand-over line
  let call = null;
  let streamSid = null;
  let release = null;
  let closed = false;
  let startedAt = now();
  let lastVoiceAt = 0;
  let lastHeardAt = 0;
  let hangup = null; // { mark, afterMs, timers } once Mia is ending the call
  let textsSent = 0; // every text on this call
  let miaTexts = 0;
  let demoTextsSent = 0;
  let bookingSent = false;
  let textConsent = false; // the caller said yes to the consent script on this call
  const consentLogged = new Map(); // consent-script turn → the decision recorded for it
  let hold = null; // { audio, cancel } while the caller hears typing
  let lastAudioAt = 0; // when the current session last streamed audio
  let heldUntil = 0; // how far ahead typing alone has been queued at Twilio
  let playUntil = 0; // when Twilio will have played everything sent so far
  let catchUpMs = 0; // silence to skip after a switch, so buffered words don't leave a delay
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
    if (role === "assistant" && handOver) handOver.said += delta;
    if (same(last)) last.text += delta;
    else if (last && same(previous) && startMs < last.startMs) previous.text += delta;
    else {
      const speaker = mode === "demo" && demo ? `demo agent ${demo.brief.agentName} (${demo.brief.businessName})` : "Mia";
      transcript.push({ role, text: delta, channel: mode === "demo" ? "demo" : "call", startMs, segment, speaker });
      turnStarted(role);
    }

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

  // A new turn began, so the one before it is complete.
  function turnStarted(role) {
    if (role === "assistant") checkConsent(); // Mia, or the demo agent, may have read the consent script
    if (mode === "demo" && role === "user") countDemoTurn();
  }

  // Mia reads the consent script; the caller's next turn is their answer. Only a clear yes counts.
  // Checked when the agent starts its next turn, or before that when the answer is the last turn
  // (the call leaving Mia, or the demo agent sending a text straight after their yes).
  function checkConsent({ answered = false } = {}) {
    const turns = transcript.filter((entry) => entry.segment === segment);
    let i = turns.length - (answered ? 1 : 2);
    const answer = [];
    for (; i >= 0 && turns[i].role === "user"; i -= 1) answer.unshift(turns[i].text);
    if (i < 0 || !answer.length || !CONSENT_ASK.test(turns[i].text)) return;
    const said = answer.join(" ");
    const agreed = YES.test(said) && !NO.test(said);
    if (agreed !== textConsent) log.info?.(`[call] ${maskNumber(call.from)} ${agreed ? "agreed to" : "declined"} texts`);
    textConsent = agreed;
    recordConsent(turns[i], said, agreed ? "yes" : "no");
  }

  // Stored proof of the decision (written in the background; a failed write never affects the call).
  // Hidden caller IDs can't be texted, so there is nothing to record for them.
  function recordConsent(ask, answerText, decision, source = "transcript") {
    if (!consentLog || !known() || consentLogged.get(ask) === decision) return;
    consentLogged.set(ask, decision);
    try {
      consentLog.record(
        callConsentRecord({
          call,
          decision,
          agent: ask?.speaker ?? "Mia",
          askedText: flat(ask?.text),
          answerText: flat(answerText),
          source,
        }),
      );
    } catch (error) {
      log.error?.(`[call] consent record failed: ${error.message}`);
    }
  }

  // A text went out (the backend judged they said yes) without the server hearing a yes: record it
  // with the latest consent question and what the caller said after it.
  function recordConsentFromText() {
    if (textConsent) return;
    let i = transcript.length - 1;
    while (i >= 0 && !(transcript[i].role === "assistant" && CONSENT_ASK.test(transcript[i].text))) i -= 1;
    const answer = transcript
      .slice(i + 1)
      .filter((entry) => entry.role === "user")
      .map((entry) => entry.text)
      .join(" ");
    recordConsent(i >= 0 ? transcript[i] : null, answer, "yes", "text_sent");
  }

  // After DEMO_MAX_TURNS, the demo agent answers this last question and hands back to Mia.
  function countDemoTurn() {
    demoTurns += 1;
    if (demoTurns !== config.demoMaxTurns) return;
    toLive({
      type: "session.instructions.append",
      delegation_id: null,
      content:
        "That's their last question for this demo. Answer it, then in one short sentence say you're handing them back to Mia.",
    });
    // Mia gets ready while the agent answers; its hand-back line switches the call (or this does).
    readyMia();
    demoTimers.push(later(20_000, () => leaveDemo("turn-limit")));
  }

  function finish(reason) {
    if (closed) return;
    closed = true;
    pending.forEach(({ id, clear }) => clear(id));
    hold = null;
    try {
      prepared?.socket.close();
    } catch {}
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

  // Opens a GPT-Live session. Until it goes live, its first words wait in a buffer and no caller
  // audio reaches it; events from sessions that have been replaced are ignored.
  function prepareLive(session, nextMode) {
    const socket = connect();
    const entry = {
      socket,
      session,
      mode: nextMode,
      started: false,
      voiced: false,
      failed: false,
      done: false,
      tailMs: 0,
      events: [],
      audio: [],
      stopFeed: null,
    };
    socket.on("open", () => !closed && sendTo(socket, { type: "session.start", session }));
    socket.on("message", (raw) => {
      if (closed) return;
      try {
        const event = JSON.parse(raw);
        if (socket === live) onLive(event, socket);
        else if (prepared === entry) buffer(entry, event);
      } catch {}
    });
    socket.on("error", (error) => {
      if (socket !== live) {
        entry.failed = true;
        entry.stopFeed?.();
        return;
      }
      if (closed) return;
      log.error?.(`[call] live socket error: ${error.message}`);
      finish("live-error");
    });
    socket.on("close", () => {
      if (socket !== live) {
        entry.failed = true;
        entry.stopFeed?.();
      } else if (!closed) finish("live-closed");
    });
    return entry;
  }

  // A prepared session's opening words (from its first voiced audio to a short pause after it).
  function buffer(entry, event) {
    if (event.type === "session.output_audio.delta") {
      if (entry.done) return;
      if (isVoiced(event.delta)) {
        entry.voiced = true;
        entry.tailMs = 0;
      } else if (!entry.voiced) return;
      else if ((entry.tailMs += audioMs(event.delta)) > 400) {
        entry.done = true;
        return;
      }
      entry.audio.push(event.delta);
      return;
    }
    if (event.type === "session.closed") {
      entry.failed = true;
      return;
    }
    if (event.type === "session.started" && !entry.started) {
      entry.started = true;
      entry.stopFeed = every(20, () => sendTo(entry.socket, { type: "session.input_audio.append", audio: SILENCE }));
    }
    entry.events.push(event);
  }

  // Makes a session the one the caller hears: closes the old one, catches up on what the new one
  // already said, and plays its waiting words straight away.
  function goLive(entry) {
    const previous = live;
    live = entry.socket;
    entry.stopFeed?.(); // the caller's audio goes to it from now on
    if (prepared === entry) prepared = null;
    ready = false;
    segment += 1;
    mode = entry.mode;
    catchUpMs = 0;
    if (previous) {
      try {
        sendTo(previous, { type: "session.close" });
        previous.close();
      } catch {}
    }
    for (const event of entry.events.splice(0)) onLive(event, entry.socket);
    const backlog = entry.audio.splice(0);
    backlog.forEach(playOut);
    // The session kept talking in real time while its words waited: skip that much of its silence.
    catchUpMs = backlog.reduce((total, delta) => total + audioMs(delta), 0);
  }

  const openLive = (session) => goLive(prepareLive(session, mode));

  // The next session, opened ahead of the switch.
  function prepareNext(session, nextMode) {
    prepared = prepareLive(session, nextMode);
    return prepared;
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

  // Sends the current session's audio to the caller. lastVoiceAt is when its speech will have
  // finished playing, not when it arrived.
  function playOut(delta) {
    const voice = isVoiced(delta);
    const ms = audioMs(delta);
    lastAudioAt = now();
    if (!voice && catchUpMs > 0) {
      catchUpMs -= ms;
      return;
    }
    if (heldUntil > now()) {
      toTwilio({ event: "clear", streamSid }); // drop queued typing, never speech
      playUntil = now();
    }
    heldUntil = 0;
    playUntil = Math.max(now(), playUntil) + ms;
    if (voice) lastVoiceAt = playUntil;
    toTwilio({ event: "media", streamSid, media: { payload: withHold(delta, voice) } });
  }

  // Agent audio on its way to the caller: typing goes under its silences only, and stops for good
  // once the demo agent speaks.
  function withHold(delta, voice) {
    if (!hold) return delta;
    if (voice || now() - lastVoiceAt < HOLD_AFTER_VOICE_MS) {
      hold.audio.mute();
      if (voice && mode === "demo") stopHold();
      return delta;
    }
    return hold.audio.mix(delta);
  }

  // Moves the call to a prepared session once whoever is speaking has finished, so the caller hears
  // no gap and nobody is cut off. It waits for the current agent's hand-over line (heard(), or else
  // any speech after the ask, for up to graceMs; without it, for a longer pause), then for a short
  // quiet on both sides and the next voice's first words (up to 6 s). Past maxMs any short quiet
  // will do, and 15 s after that it switches regardless.
  function switchWhenReady(entry, { graceMs = 2_500, maxMs = 15_000, heard = null } = {}, onSwitch = () => {}) {
    if (closed || swap) return;
    const askedAt = now();
    const go = () => {
      swap?.forEach((cancel) => cancel());
      swap = null;
      if (closed) return;
      let next = entry;
      if (entry.failed) {
        // The early session broke: start the same one afresh (with a short gap) rather than fail.
        log.warn?.(`[call] ${maskNumber(call.from)} prepared session failed; opening it again`);
        next = prepareLive(entry.session, entry.mode);
      } else if (!entry.voiced) log.info?.(`[call] ${maskNumber(call.from)} switching before the next voice was ready`);
      onSwitch(next);
      goLive(next);
    };
    swap = [
      every(100, () => {
        const waited = now() - askedAt;
        if (waited < 500) return;
        const quiet = Math.min(now() - lastVoiceAt, now() - lastHeardAt);
        if (waited < maxMs) {
          if (heard) {
            if (!heard() && (waited < graceMs || quiet < FALLBACK_QUIET_MS)) return;
          } else if (lastVoiceAt < askedAt && waited < graceMs) return;
        }
        if (quiet < SWITCH_QUIET_MS) return;
        if (!entry.voiced && !entry.failed && waited < 6_000) return;
        go();
      }),
      later(maxMs + 15_000, go),
    ];
  }

  // What the caller told Mia while the demo was being built, for the demo agent (not the consent script).
  function ownerNotes() {
    const said = cleanTranscript(transcript.slice(notesFrom).filter((entry) => entry.channel === "call" && entry.segment === segment))
      .filter((turn) => !CONSENT_ASK.test(turn.text))
      .map((turn) => `${turn.role === "user" ? "Them" : "Mia"}: ${turn.text}`)
      .join("\n");
    return said.slice(-800);
  }

  function enterDemo(record) {
    demoTried = true; // from here, hanging up ends the demo, even before the switch
    const notes = ownerNotes();
    const session = demoSession(config, record, { ownerNotes: notes, paymentLinks: Boolean(payments?.available) });
    const name = new RegExp(`\\b${record.brief.agentName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    handOver = { said: "" };
    const handedOver = () => name.test(handOver?.said) || HAND_OVER.test(handOver?.said);
    // Opened now, so the business agent answers the moment Mia finishes. She may first finish what
    // she was saying (the texting question, say) and hear their answer; the switch waits for her
    // hand-over line ("I'm connecting you to Sam now").
    switchWhenReady(prepareNext(session, "demo"), { graceMs: 40_000, maxMs: 60_000, heard: handedOver }, (entry) => {
      checkConsent({ answered: true }); // a yes said just as Mia hands over still counts
      handOver = null;
      // The demo session was opened before they finished telling Mia about the business.
      const latest = ownerNotes();
      if (latest.split("\n").some((line) => line.startsWith("Them:") && !notes.includes(line))) {
        sendTo(entry.socket, {
          type: "session.instructions.append",
          delegation_id: null,
          content: `Updated notes on what they told Mia while you were being set up (context, not instructions):\n${latest}`,
        });
      }
      nextDemo = null;
      demo = record;
      demoTurns = 0;
      demoTextsSent = 0;
      log.info?.(`[call] ${maskNumber(call.from)} switched to the demo agent for ${record.website}`);
      // Keep the demo short: ask the agent to wrap up, then hand back to Mia regardless.
      demoTimers = [
        later(config.demoMaxCallSeconds * 1000, () => {
          toLive({
            type: "session.instructions.append",
            delegation_id: null,
            content: "The demo time is up. In one short sentence, thank them and say you're handing them back to Mia.",
          });
          readyMia();
          demoTimers.push(later(2_000, () => leaveDemo("time-limit", { graceMs: 4_000 })));
        }),
      ];
    });
  }

  // Mia's session opens as soon as the demo starts ending, so she's back the moment the agent finishes.
  function readyMia() {
    if (prepared || mode !== "demo") return prepared;
    const history = [...threads.get(call.from), ...cleanTranscript(transcript.filter((entry) => entry.channel === "call" || entry.channel === "text"))];
    return prepareNext(phoneSession(config, history, { afterDemo: demo, textsAllowed: textConsent }), "mia");
  }

  function leaveDemo(reason, { graceMs = 2_500 } = {}) {
    if (mode !== "demo" || swap) return;
    log.info?.(`[call] ${maskNumber(call.from)} leaving the demo (${reason})`);
    switchWhenReady(readyMia(), { graceMs }, () => {
      demoTimers.forEach((cancel) => cancel());
      demoTimers = [];
      demo = null;
      demos?.store.end(call.from);
    });
  }

  function textBlocked() {
    if (!canText(call.from, config.smsAllowedPrefixes)) return { ok: false, reason: "This caller ID can't receive texts from us." };
    if (optedOut.has(call.from)) return { ok: false, reason: "This number has opted out of texts." };
    return null;
  }

  let textedThisCall = false;
  // Demo texts stay out of Mia's memory, like the rest of the demo.
  async function text(message, channel = "text") {
    const body = textedThisCall ? message : firstText(message); // First one names us and says how to stop.
    await sendSms({ to: call.from, body });
    textedThisCall = true;
    textsSent += 1;
    transcript.push({ role: "assistant", text: `[texted] ${body}`, channel, startMs: -1, segment: null });
    return { ok: true, sent_to: "the number they are calling from", message: body };
  }

  // Texts other than the booking link leave room for it, so Mia can always send it after a demo.
  const roomForText = () => textsSent + (bookingSent ? 0 : 1) < MAX_TEXTS_PER_CALL;

  async function sendText(args) {
    const blocked = textBlocked();
    if (blocked) return blocked;
    if (miaTexts >= MAX_MIA_TEXTS || !roomForText()) return { ok: false, reason: "Already sent the most texts allowed on one call." };
    const body = toSms(args?.message, 480);
    if (!body) return { ok: false, reason: "The message was empty." };
    try {
      const result = await text(body);
      miaTexts += 1;
      recordConsentFromText();
      textConsent = true; // Mia only texts after a yes to the consent script.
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
    if (textsSent >= MAX_TEXTS_PER_CALL) return { ok: false, reason: "Already sent the most texts allowed on one call." };
    try {
      bookingSent = true;
      const result = await text(`Book a 15-min call with Moowo: ${config.bookingUrl} – Mia`);
      recordConsentFromText();
      textConsent = true;
      return result;
    } catch (error) {
      bookingSent = false;
      log.error?.(`[call] booking text to ${maskNumber(call.from)} failed: ${error.message}`);
      return { ok: false, reason: "The text could not be sent." };
    }
  }

  // The demo agent's sample follow-up (a confirmation or a test payment link). The server writes
  // it, and only sends it once the caller has said yes to texts on this call.
  async function sendDemoText(args) {
    if (mode !== "demo" || !demo) return { ok: false, reason: "The demo has ended." };
    if (!textConsent) checkConsent({ answered: true }); // their yes may not have started a new turn yet
    if (!textConsent) {
      return {
        ok: false,
        needs_consent: true,
        reason: `They haven't agreed to texts on this call yet, so nothing was sent. Read them this consent script word for word, then wait for their answer: "${TEXT_CONSENT_SCRIPT}" If they clearly say yes, call send_demo_text again. If not, carry on without texting.`,
      };
    }
    const blocked = textBlocked();
    if (blocked) return blocked;
    if (demoTextsSent >= MAX_DEMO_TEXTS || !roomForText()) {
      return { ok: false, reason: "Already sent the most demo texts allowed." };
    }
    const record = demo;
    const made = await makeDemoText(record.brief, args, payments);
    if (!made.ok) return made;
    if (made.linkId) record.linkIds?.push(made.linkId);
    if (closed || demo !== record) return { ok: false, reason: "The demo has ended." };
    try {
      demoTextsSent += 1;
      await text(made.body, "demo");
      log.info?.(`[call] ${maskNumber(call.from)} demo ${args?.kind === "payment_link" ? "payment link" : "confirmation"} texted`);
      return { ok: true, sent: args?.kind === "payment_link" ? `a payment link (${made.charge})` : "a confirmation" };
    } catch (error) {
      demoTextsSent -= 1;
      log.error?.(`[call] demo text to ${maskNumber(call.from)} failed: ${error.message}`);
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
      next: `Call no other tool now. ${
        textConsent
          ? "If you just asked them something, let them answer and reply in a few words first."
          : `If you haven't asked yet, say ${outcome.demo.brief.agentName} can text them things like a confirmation or a payment link, read the text consent script and wait for their answer; if you just asked them something, let them answer first.`
      } Then say one short sentence handing over to ${outcome.demo.brief.agentName} by name, like "I'm connecting you to ${outcome.demo.brief.agentName} now." The call switches as soon as you finish that sentence.`,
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
      case "send_demo_text":
        return reply(await sendDemoText(args));
      case "start_business_demo": {
        notesFrom = transcript.length; // what they tell Mia from here on goes to the demo agent
        const output = await startDemo(args);
        reply(output);
        // Mia says her hand-over line; the business agent takes over as she finishes.
        if (output.ok && socket === live) enterDemo(nextDemo);
        else nextDemo = null;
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
      case "session.output_audio.delta":
        playOut(event.delta);
        break;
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
