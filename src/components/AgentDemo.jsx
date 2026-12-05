import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useInView, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { formatPhone, site } from "../config/site";
import { visibleText } from "../lib/miaLive.mjs";
import { RevealHeading, RevealText } from "./Reveal";
import { useMiaLive } from "./useMiaLive";

const ease = [.22, 1, .36, 1];
const cycle = 6500;

// Voice line: bars breathe while Mia talks. Live sessions drive it from her real audio.
function VoiceLine({ active, label }) {
  return (
    <div className={`mia-voice ${active ? "is-talking" : ""}`} aria-hidden="true">
      <span className="mia-voice-orb"><span>✳︎</span></span>
      <span className="mia-voice-bars">{Array.from({ length: 28 }, (_, index) => <span key={index} style={{ "--bar": index }} />)}</span>
      <span className="mia-voice-label">{label ?? (active ? "Mia is talking" : "Mia is listening")}</span>
    </div>
  );
}

const scenarios = [
  {
    label: "Answer a call",
    channel: "On a call",
    question: "What can Moowo help my business with?",
    answer:
      "We help with content creation, account management, and AI automation. What would you like to improve first?",
    action: "Understand the need → Guide the next step",
  },
  {
    label: "Reply to a text",
    channel: "By text",
    question: "I need help staying consistent on social.",
    answer: "We can plan and manage your content. Which channels are you on right now?",
    action: "Gather context → Prepare a useful handoff",
  },
  {
    label: "Demo your business",
    channel: "On a call",
    question: "Could this work for my bakery?",
    answer: "Let's find out. What's your website? I'll set up a quick test agent for you.",
    action: "Read the site → Become their agent → Book a call",
  },
];

const liveStatus = {
  connecting: "Connecting to Mia…",
  live: "Listening. Go ahead and talk.",
  ended: "Conversation ended.",
};

function intro({ web, voice, sms }) {
  if (web) {
    const others = [voice && "call", sms && "text"].filter(Boolean).join(" or ");
    return `Talk to Mia right here${others ? `, or ${others} her,` : ""} to see how an agent answers questions, qualifies leads, and follows up by text.`;
  }
  if (voice || sms) {
    return `${voice && sms ? "Call or text" : voice ? "Call" : "Text"} Mia to see how an agent answers questions, qualifies leads, and follows up by text.`;
  }
  return "See how an agent answers questions, qualifies leads, and follows up by text.";
}

export default function AgentDemo() {
  const [active, setActive] = useState(0);
  const [typing, setTyping] = useState(false);
  const [userPicked, setUserPicked] = useState(false);
  const section = useRef(null);
  const panel = useRef(null);
  const thread = useRef(null);
  const reduced = useReducedMotion();
  const inView = useInView(panel, { amount: .5 });
  const mia = useMiaLive(site.agentWebEnabled ? site.apiBase : null);
  const live = mia.status !== "idle";
  const scenario = scenarios[active];

  const { scrollYProgress } = useScroll({ target: section, offset: ["start end", "end start"] });
  const drift = useSpring(scrollYProgress, { stiffness: 80, damping: 24, mass: .4 });
  const panelY = useTransform(drift, [0, 1], [90, -70]);
  const panelRotate = useTransform(drift, [0, .5, 1], [4, 0, -2]);
  const orbY = useTransform(drift, [0, 1], [140, -140]);
  const orbScale = useTransform(drift, [0, .5, 1], [.7, 1.1, .85]);

  // Each example "types" for a beat before Mia answers.
  useEffect(() => {
    if (reduced || live) return undefined;
    setTyping(true);
    const timer = setTimeout(() => setTyping(false), 1100);
    return () => clearTimeout(timer);
  }, [active, reduced, live]);

  // Examples play on their own while visible, until someone picks one or starts a live chat.
  useEffect(() => {
    if (reduced || userPicked || !inView || live) return undefined;
    const timer = setTimeout(() => setActive(index => (index + 1) % scenarios.length), cycle);
    return () => clearTimeout(timer);
  }, [active, inView, reduced, userPicked, live]);

  // Keep the newest words of a live conversation in view.
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [mia.turns]);

  const webLive = site.agentWebEnabled;
  const voiceLive = site.agentPhone && site.voiceVerified;
  const smsLive = site.agentPhone && site.smsVerified;
  const phone = formatPhone(site.agentPhone);
  const talking = live ? mia.status === "live" && mia.speaking : !typing && inView && !reduced;
  const voiceLabel = live
    ? { connecting: "Connecting…", live: mia.speaking ? "Mia is talking" : "Mia is listening", ended: "Conversation ended", error: "Not connected" }[mia.status]
    : undefined;
  const turns = mia.turns.map(turn => ({ ...turn, text: visibleText(turn.text) })).filter(turn => turn.text);

  return (
    <section ref={section} className="agent-section section-shell" id="agent-demo">
      <motion.div className="mia-orb" aria-hidden="true" style={reduced ? undefined : { y: orbY, scale: orbScale }} />
      <div className="agent-copy">
        <RevealText className="eyebrow">Try it yourself</RevealText>
        <RevealHeading lines={["Meet *Mia,*", "your AI sales", "assistant."]} />
        <RevealText delay={.2}>{intro({ web: webLive, voice: voiceLive, sms: smsLive })}</RevealText>
        <VoiceLine active={talking} label={voiceLabel} />
        {webLive ? (
          mia.status === "connecting" || mia.status === "live" ? (
            <button type="button" className="button button-lime" onClick={mia.stop}>
              End conversation <span aria-hidden="true">■</span>
            </button>
          ) : (
            <button type="button" className="button button-lime" onClick={mia.start}>
              {mia.status === "ended" ? "Talk to Mia again" : "Talk to Mia now"} <span aria-hidden="true">↗︎</span>
            </button>
          )
        ) : voiceLive ? (
          <a href={`tel:${site.agentPhone}`} className="button button-lime">
            Call Mia, our AI assistant <span aria-hidden="true">↗︎</span>
          </a>
        ) : smsLive ? (
          <a href={`sms:${site.agentPhone}`} className="button button-lime">
            Text Mia, our AI assistant <span aria-hidden="true">↗︎</span>
          </a>
        ) : (
          <Link to="/book-demo" className="button button-lime">
            Explore an agent demo <span aria-hidden="true">↗︎</span>
          </Link>
        )}
        {(voiceLive || smsLive) && (
          <div className="agent-channels">
            {voiceLive && (webLive || smsLive) && (
              <a className="text-link" href={`tel:${site.agentPhone}`}>Call Mia <span aria-hidden="true">↗︎</span></a>
            )}
            {smsLive && (webLive || voiceLive) && (
              <a className="text-link" href={`sms:${site.agentPhone}`}>Text Mia <span aria-hidden="true">↗︎</span></a>
            )}
            <span className="agent-number">{phone}</span>
          </div>
        )}
        {webLive && (
          <p className="agent-demo-note">The browser demo uses your microphone and is powered by OpenAI.</p>
        )}
        <p className="agent-availability">
          {webLive || voiceLive || smsLive
            ? "Please use sample details in the demo."
            : "Request a demo to explore an agent for your business."}
        </p>
      </div>
      <motion.div ref={panel} className="conversation-panel" style={reduced ? undefined : { y: panelY, rotate: panelRotate }}>
        {live ? (
          <>
            <div className="conversation-heading">
              <span className={`status-dot ${mia.status === "live" ? "is-live" : ""}`} />
              <strong>Live with Mia</strong>
              <span className="sample-badge">{{ live: "Live", connecting: "Connecting", ended: "Ended" }[mia.status] ?? "Not connected"}</span>
            </div>
            <div className="conversation live-conversation" ref={thread} aria-live="polite">
              {turns.length === 0 && mia.status !== "error" && (
                <p className="live-hint">
                  {mia.status === "connecting" ? "Allow microphone access if your browser asks." : "Say hi. Mia will answer out loud."}
                </p>
              )}
              {turns.map(turn => (
                <motion.div
                  key={turn.id}
                  className={`chat-bubble ${turn.role === "mia" ? "agent" : "visitor"}`}
                  initial={reduced ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: .35, ease }}
                >
                  <span>{turn.role === "mia" ? <><span aria-hidden="true" className="agent-spark">✳︎ </span>Mia</> : "You"}</span>
                  <p>{turn.text}</p>
                </motion.div>
              ))}
              {mia.error && <p className="live-error" role="alert">{mia.error}</p>}
            </div>
            <div className="live-footer">
              <p className="preview-caption" role="status">{mia.error ? `You can also ${site.smsVerified ? "call or text" : "call"} Mia.` : liveStatus[mia.status]}</p>
              {(mia.status === "ended" || mia.status === "error") && (
                <button type="button" className="text-link" onClick={mia.reset}>Back to examples</button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="conversation-heading">
              <span className="status-dot" />
              <strong>See an example</strong>
              <span className="sample-badge">Scripted preview</span>
            </div>
            <div
              className="scenario-buttons"
              aria-label="Choose a conversation example"
            >
              {scenarios.map((item, index) => (
                <button
                  key={item.label}
                  aria-pressed={active === index}
                  onClick={() => { setUserPicked(true); setActive(index); }}
                >
                  {item.label}
                  {active === index && !userPicked && !reduced && inView && <motion.span key={active} className="scenario-timer" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: cycle / 1000, ease: "linear" }} />}
                </button>
              ))}
            </div>
            <div className="conversation" aria-live="polite">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={active} className="conversation-thread" exit={reduced ? undefined : { opacity: 0, y: -14, transition: { duration: .25 } }}>
                  <motion.div className="chat-bubble visitor" initial={reduced ? false : { opacity: 0, x: 40, scale: .92 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ duration: .55, ease }}>
                    <span>Visitor · {scenario.channel.toLowerCase()}</span>
                    <p>{scenario.question}</p>
                  </motion.div>
                  <AnimatePresence mode="wait" initial={false}>
                    {typing ? (
                      <motion.div key="typing" className="chat-bubble agent chat-typing" initial={{ opacity: 0, y: 12, scale: .9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: .9, transition: { duration: .15 } }} transition={{ duration: .35, ease }} aria-label="Mia is typing">
                        <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
                      </motion.div>
                    ) : (
                      <motion.div key="answer" className="chat-bubble agent" initial={reduced ? false : { opacity: 0, y: 18, scale: .94, rotate: -1.5 }} animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }} transition={{ duration: .6, ease }}>
                        <span>
                          <span aria-hidden="true" className="agent-spark">✳︎ </span>Moowo agent · example
                        </span>
                        <p>{scenario.answer}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <motion.p className="conversation-action" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: typing ? .35 : 1 }} transition={{ duration: .4, delay: typing ? 0 : .25 }}>{scenario.action}</motion.p>
                </motion.div>
              </AnimatePresence>
            </div>
            <p className="preview-caption">
              {webLive
                ? "Scripted example. Press “Talk to Mia now” for a live conversation."
                : voiceLive || smsLive
                  ? `Scripted example. ${voiceLive && smsLive ? "Call or text" : voiceLive ? "Call" : "Text"} Mia for the real thing.`
                  : "Scripted example of an agent conversation."}
            </p>
          </>
        )}
      </motion.div>
    </section>
  );
}
