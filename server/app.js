import express from "express";
import cors from "cors";
import { createBriefMaker } from "./agent/brief.js";
import { createConsentLog } from "./agent/consent.js";
import { mediaStreamUrl, originAllowed, r2Ready, twilioReady } from "./agent/config.js";
import { createDemoService, createDemoStore } from "./agent/demos.js";
import { createRateLimiter, createSlots, takeAll } from "./agent/limits.js";
import { createThreadStore } from "./agent/memory.js";
import { bridgeCall, createCallRegistry } from "./agent/phone.js";
import { createSmsAgent, createTextModel } from "./agent/sms.js";
import { createPaymentLinks } from "./agent/stripe.js";
import {
  createSmsSender,
  emptyMessagingTwiml,
  isHiddenCaller,
  limitedTwiml,
  maskNumber,
  requireTwilioSignature,
  streamTwiml,
  unavailableTwiml,
} from "./agent/twilio.js";
import { createWebCallHandler } from "./agent/web.js";
import { createConnectRouter } from "./connect/index.js";
import { createLinkStore } from "./connect/store.js";
import { createReviewRouter } from "./review/index.js";
import { createR2 } from "./review/r2.js";
import { createReviewStore } from "./review/store.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// Builds the HTTP app plus the Twilio media-stream handler. Collaborators can be swapped in tests.
export function createApp(config, overrides = {}) {
  const log = overrides.log ?? console;
  const threads = overrides.threads ?? createThreadStore();
  const optedOut = overrides.optedOut ?? new Set();
  // Proof of each yes or no to the text consent script on calls, and of STOP/START by text.
  const consentLog = overrides.consentLog ?? createConsentLog({ log });
  const registry = overrides.registry ?? createCallRegistry();
  const phoneSlots = overrides.phoneSlots ?? createSlots(config.maxConcurrentCalls);
  const sendSms = overrides.sendSms ?? createSmsSender(config, { log });
  const liveCalls = overrides.liveCalls ?? new Map(); // number → call in progress
  const callLimits = overrides.callLimits ?? {
    perHour: createRateLimiter({ limit: config.callsPerNumberPerHour, windowMs: HOUR }),
    perDay: createRateLimiter({ limit: config.callsPerNumberPerDay, windowMs: DAY }),
    total: createRateLimiter({ limit: config.callsPerDay, windowMs: DAY }),
  };

  // Test-mode Stripe links that demo agents can text. Off without a test key.
  const payments = overrides.payments ?? createPaymentLinks(config, { log });

  // "Try an agent for your business": in memory only, deleted after DEMO_TTL_MINUTES (30).
  const demoStore =
    overrides.demoStore ??
    createDemoStore({
      ttlMs: config.demoTtlMinutes * 60_000,
      onExpire(number, demo) {
        if (demo.active && number.startsWith("+")) {
          threads.add(number, "assistant", "[The 30-minute business demo ended and its details were deleted.]", "text");
        }
      },
      // A deleted demo's payment links stop working too.
      onRemove(demo) {
        for (const id of demo.linkIds ?? []) {
          payments.deactivate(id).catch((error) => log.warn?.(`[stripe] couldn't deactivate a demo link: ${error.message}`));
        }
      },
    });
  const demos =
    overrides.demos ??
    createDemoService({
      config,
      store: demoStore,
      makeBrief: overrides.makeBrief ?? createBriefMaker(config, { log }),
      crawl: overrides.crawl,
      log,
    });

  const sms =
    overrides.sms ??
    createSmsAgent({
      config,
      threads,
      optedOut,
      limiter: createRateLimiter({ limit: config.smsPerNumberPerHour, windowMs: HOUR }),
      budget: createRateLimiter({ limit: config.smsRepliesPerDay, windowMs: DAY }),
      reply: overrides.reply ?? createTextModel(config),
      sendSms,
      demos,
      payments,
      liveCalls,
      consentLog,
      log,
    });

  // Client connect links: links and not-yet-collected tokens, kept in a JSON file.
  const connectStore =
    overrides.connectStore ??
    createLinkStore({ path: config.connectStorePath, ttlMs: config.connectLinkDays * DAY, log });

  // Client review links: videos, links and the client's notes, all in a private R2 bucket.
  const reviewStore =
    overrides.reviewStore ??
    (r2Ready(config)
      ? createReviewStore({ storage: createR2(config, { fetch: overrides.fetch }), ttlMs: config.reviewLinkDays * DAY, log })
      : null);

  const siteCors = (options) => cors({ origin: (origin, done) => done(null, originAllowed(config, origin)), ...options });

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);

  app.get("/healthz", (req, res) => {
    res.json({
      ok: true,
      voiceModel: config.voiceModel,
      openai: Boolean(config.openaiKey),
      twilio: twilioReady(config),
      publicBaseUrl: Boolean(config.publicBaseUrl),
      paymentLinks: payments.available,
      connect: Boolean(config.studioConnectKey && config.publicBaseUrl),
      review: Boolean(config.studioConnectKey && reviewStore),
    });
  });

  app.use(
    "/connect",
    createConnectRouter({
      config,
      store: connectStore,
      platforms: overrides.connectPlatforms,
      fetch: overrides.fetch,
      log,
      cors: siteCors(),
    }),
  );

  app.use(
    "/review",
    createReviewRouter({ config, store: reviewStore, log, cors: siteCors({ methods: ["GET", "PUT", "DELETE"], maxAge: 3600 }) }),
  );

  app.use(
    "/api",
    siteCors({ exposedHeaders: ["X-Mia-Max-Seconds"] }),
  );

  app.post("/api/subscribe", express.json({ limit: "4kb" }), async (req, res) => {
    if (!process.env.BEEHIIV_API_KEY) return res.status(503).json({ error: "Subscriptions are not configured." });
    const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
    if (!email) return res.status(400).json({ error: "Email is required." });
    try {
      const response = await fetch("https://api.beehiiv.com/v1/subscribers", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.BEEHIIV_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          publication_id: "a0080e05-7f0d-452d-a9b0-98f3d5b8adc3",
          reactivate_existing: true,
          send_welcome_email: true,
          utm_source: "moowo_site",
        }),
      });
      const body = await response.text();
      let json;
      try {
        json = JSON.parse(body);
      } catch {}
      if (!response.ok) return res.status(response.status).json({ error: json || body });
      res.status(200).json({ message: "Successfully subscribed!" });
    } catch (error) {
      log.error?.("Subscribe error:", error.message);
      res.status(500).json({ error: "Internal Server Error" });
    }
  });

  app.post(
    "/api/agent/call",
    express.text({ type: "application/sdp", limit: "32kb" }),
    overrides.startWebCall ??
      createWebCallHandler({
        config,
        limiter: createRateLimiter({ limit: config.webSessionsPerIpPerHour, windowMs: HOUR }),
        budget: createRateLimiter({ limit: config.webSessionsPerHour, windowMs: HOUR }),
        daily: createRateLimiter({ limit: config.webSessionsPerDay, windowMs: DAY }),
        log,
      }),
  );

  const twilioForm = express.urlencoded({ extended: false, limit: "16kb" });
  const signed = requireTwilioSignature(config, overrides.twilioValidation);

  // Incoming call: hand Twilio a stream URL plus a one-time token for this call.
  app.post("/twilio/voice", twilioForm, signed, (req, res) => {
    res.type("text/xml");
    if (!config.openaiKey || phoneSlots.used >= config.maxConcurrentCalls) {
      return res.send(unavailableTwiml());
    }
    // Per-number limits (all hidden caller IDs count as one number), then the daily total.
    const caller = isHiddenCaller(req.body.From) ? "hidden" : req.body.From;
    if (!callLimits.total.has("all")) {
      log.warn?.(`[call] daily call limit reached; turned away ${maskNumber(req.body.From)}`);
      return res.send(unavailableTwiml());
    }
    if (!takeAll([[callLimits.perHour, caller], [callLimits.perDay, caller]])) {
      log.warn?.(`[call] ${maskNumber(req.body.From)} is over the per-number call limit`);
      return res.send(limitedTwiml());
    }
    callLimits.total.take("all");
    const token = registry.register({ from: req.body.From, to: req.body.To, callSid: req.body.CallSid });
    log.info?.(`[call] incoming from ${maskNumber(req.body.From)}`);
    res.send(streamTwiml({ url: mediaStreamUrl(config), token }));
  });

  // Incoming text: acknowledge Twilio at once, then reply through the REST API.
  app.post("/twilio/sms", twilioForm, signed, (req, res) => {
    res.type("text/xml").send(emptyMessagingTwiml());
    const { From: from, To: to, Body: body, NumMedia: numMedia, MessageSid: messageSid } = req.body;
    sms
      .handleInbound({ from, to, body, numMedia, messageSid })
      .then((result) => log.info?.(`[sms] ${maskNumber(from)}: ${result}`))
      .catch((error) => log.error?.(`[sms] ${error.message}`));
  });

  const handleMediaStream = (socket) =>
    bridgeCall({
      twilio: socket,
      config,
      registry,
      slots: phoneSlots,
      threads,
      optedOut,
      sendSms,
      demos,
      payments,
      liveCalls,
      consentLog,
      connect: overrides.connectRealtime,
      log,
    });

  return { app, handleMediaStream, threads, optedOut, registry, demos, liveCalls, connectStore };
}
