import { originAllowed } from "./config.js";
import { greetingInput, instructionsFor } from "./prompt.js";

const SESSIONS = "https://api.openai.com/v1/live/sessions";

export function webSession(config) {
  return {
    model: config.voiceModel,
    instructions: instructionsFor("web", [], { bookingUrl: config.bookingUrl }),
    audio: { output: { voice: config.voice } }, // WebRTC negotiates the audio format itself.
    input: [greetingInput(false)],
  };
}

// Browser demo: the page posts its WebRTC offer here and the server opens the GPT-Live session
// with the server-held key and prompt, so no credential or prompt ships in the site bundle.
// Spend is bounded by per-visitor and site-wide hourly session caps plus a hang-up at the time
// limit. (GPT-Live has no session-status endpoint, so we don't track when visitors leave.)
export function createWebCallHandler({
  config,
  limiter,
  budget,
  daily = null,
  fetchImpl = fetch,
  log = console,
  timers = { setTimeout },
}) {
  const auth = { Authorization: `Bearer ${config.openaiKey}` };
  const hangup = (id) =>
    fetchImpl(`${SESSIONS}/${encodeURIComponent(id)}/hangup`, { method: "POST", headers: auth })
      .then((response) => log.info?.(`[web] session ${id} hung up at time limit (HTTP ${response.status})`))
      .catch(() => {});

  return async function startWebCall(req, res) {
    if (!config.openaiKey) return res.status(503).json({ error: "The voice demo is not configured." });
    const origin = req.get("Origin");
    if (!originAllowed(config, origin)) {
      return res.status(403).json({ error: "This site can't start the voice demo." });
    }
    const offer = typeof req.body === "string" ? req.body : "";
    if (!offer.startsWith("v=0")) return res.status(400).json({ error: "Expected a WebRTC offer." });
    // Site-wide hourly and daily caps first, so a full day doesn't use up a visitor's own quota.
    if (!budget.has("all") || (daily && !daily.has("all"))) {
      return res.status(503).json({ error: "Mia is busy with other visitors. Please try again later, or call or text her." });
    }
    if (!limiter.take(req.ip)) {
      return res.status(429).json({ error: "You've started a lot of demos. Please try again later." });
    }
    budget.take("all");
    daily?.take("all");

    try {
      const response = await fetchImpl(SESSIONS, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ session: webSession(config), transport: { type: "webrtc", sdp: offer } }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await response.json().catch(() => ({}));
      const id = data?.session?.id;
      const answer = data?.transport?.sdp;
      if (!response.ok || !id || !answer?.startsWith("v=0")) {
        log.error?.(`[web] session setup failed: HTTP ${response.status} ${data?.error?.code ?? ""}`);
        return res.status(502).json({ error: "Couldn't start the voice demo. Please try again." });
      }
      timers.setTimeout(() => hangup(id), config.maxWebSeconds * 1000)?.unref?.();
      log.info?.(`[web] session ${id} started`);
      res
        .status(201)
        .set("X-Mia-Max-Seconds", String(config.maxWebSeconds))
        .type("application/sdp")
        .send(answer);
    } catch (error) {
      log.error?.(`[web] session setup failed: ${error.message}`);
      res.status(502).json({ error: "Couldn't start the voice demo. Please try again." });
    }
  };
}
