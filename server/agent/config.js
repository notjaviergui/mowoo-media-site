// Reads server settings once at startup. Every provider credential stays server-side.
import { fileURLToPath } from "node:url";

export const DEFAULT_BOOKING_URL = "https://cal.com/moowomedia/15min";
const DEFAULT_CONNECT_STORE = fileURLToPath(new URL("../data/connect-links.json", import.meta.url));

const list = (value, fallback) =>
  (value ?? fallback)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const positiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export function loadConfig(env = process.env) {
  const publicBaseUrl = (env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
  return {
    port: positiveInt(env.PORT, 3001),
    trustProxy: positiveInt(env.TRUST_PROXY_HOPS, 1),
    publicBaseUrl,
    allowedOrigins: list(
      env.ALLOWED_ORIGINS,
      "https://moowomedia.com,https://www.moowomedia.com,http://localhost:*",
    ),

    openaiKey: env.OPENAI_API_KEY || "",
    voiceModel: env.OPENAI_VOICE_MODEL || "gpt-live-1.1",
    voice: env.OPENAI_VOICE || "marin",
    // GPT-Live hands tool calls (texting, hanging up) to this backend model.
    delegateModel: env.OPENAI_DELEGATE_MODEL || "gpt-6-luna",
    textModel: env.OPENAI_TEXT_MODEL || "gpt-6.2-sol",
    // Model that turns a crawled website into a demo brief (speed matters: a caller is waiting).
    briefModel: env.OPENAI_BRIEF_MODEL || "gpt-6-luna",

    twilioAccountSid: env.TWILIO_ACCOUNT_SID || "",
    twilioAuthToken: env.TWILIO_AUTH_TOKEN || "",
    twilioMessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID || "",
    agentNumber: env.AGENT_PHONE_NUMBER || "+17864630490",
    // Texts only go to these country codes (US/Canada by default) to bound cost and abuse.
    smsAllowedPrefixes: list(env.SMS_ALLOWED_PREFIXES, "+1"),
    smsDryRun: env.SMS_DRY_RUN === "true",
    smsPerNumberPerHour: positiveInt(env.SMS_PER_NUMBER_PER_HOUR, 20),

    // "Try an agent for your business" demos.
    bookingUrl: env.BOOKING_URL || DEFAULT_BOOKING_URL,
    demoVoice: env.OPENAI_DEMO_VOICE || "cedar",
    // Look the business up with web search (its own domain only) when its site can't be read.
    demoWebSearch: env.DEMO_WEB_SEARCH !== "false",
    // Soft typing on the call while a demo is being built.
    demoHoldSound: env.DEMO_HOLD_SOUND !== "false",
    demoTtlMinutes: positiveInt(env.DEMO_TTL_MINUTES, 30),
    demoMaxCallSeconds: positiveInt(env.DEMO_MAX_CALL_SECONDS, 240),
    // A demo hands back to Mia after this many turns from the person (spoken or texted).
    demoMaxTurns: positiveInt(env.DEMO_MAX_TURNS, 6),
    // Stripe test-mode key for demo payment links (sk_test_… or rk_test_…). Live keys are refused.
    stripeKey: env.STRIPE_SECRET_KEY || "",
    demosPerNumberPerDay: positiveInt(env.DEMOS_PER_NUMBER_PER_DAY, 3),
    demosPerHour: positiveInt(env.DEMOS_PER_HOUR, 30),

    // Abuse and spend limits. Hidden caller IDs share one per-number bucket.
    callsPerNumberPerHour: positiveInt(env.CALLS_PER_NUMBER_PER_HOUR, 4),
    callsPerNumberPerDay: positiveInt(env.CALLS_PER_NUMBER_PER_DAY, 10),
    callsPerDay: positiveInt(env.CALLS_PER_DAY, 100),
    smsRepliesPerDay: positiveInt(env.SMS_REPLIES_PER_DAY, 300),
    demosPerDay: positiveInt(env.DEMOS_PER_DAY, 60),
    webSessionsPerDay: positiveInt(env.WEB_SESSIONS_PER_DAY, 150),

    maxCallSeconds: positiveInt(env.MAX_CALL_SECONDS, 600),
    maxWebSeconds: positiveInt(env.MAX_WEB_SECONDS, 300),
    maxConcurrentCalls: positiveInt(env.MAX_CONCURRENT_CALLS, 5),
    webSessionsPerIpPerHour: positiveInt(env.WEB_SESSIONS_PER_IP_PER_HOUR, 6),
    webSessionsPerHour: positiveInt(env.WEB_SESSIONS_PER_HOUR, 60),

    // Client connect links (see docs/CLIENT-CONNECT.md). The key is shared with MOOWO Studio.
    studioConnectKey: env.STUDIO_CONNECT_KEY || "",
    // JSON file holding links and not-yet-collected tokens. Put it on a persistent disk.
    connectStorePath: env.CONNECT_STORE_PATH || DEFAULT_CONNECT_STORE,
    connectPageUrl: env.CONNECT_PAGE_URL || "https://moowomedia.com/connect",
    connectLinkDays: positiveInt(env.CONNECT_LINK_DAYS, 14),
    metaAppId: env.META_APP_ID || "",
    metaAppSecret: env.META_APP_SECRET || "",
    metaLoginConfigId: env.META_LOGIN_CONFIG_ID || "",
    tiktokClientKey: env.TIKTOK_CLIENT_KEY || "",
    tiktokClientSecret: env.TIKTOK_CLIENT_SECRET || "",
    googleClientId: env.GOOGLE_CLIENT_ID || "",
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || "",
    xClientId: env.X_CLIENT_ID || "",
    xClientSecret: env.X_CLIENT_SECRET || "",

    // Client review links (see docs/CLIENT-REVIEW.md). Videos, links and notes live in a private R2 bucket.
    r2AccountId: (env.R2_ACCOUNT_ID || "").trim(),
    r2Bucket: (env.R2_BUCKET || "").trim(),
    r2AccessKeyId: (env.R2_ACCESS_KEY_ID || "").trim(),
    r2SecretAccessKey: (env.R2_SECRET_ACCESS_KEY || "").trim(),
    // Only for a bucket with a jurisdiction (https://<account>.eu.r2.cloudflarestorage.com) or for tests.
    r2Endpoint: (env.R2_ENDPOINT || "").trim().replace(/\/$/, ""),
    reviewPageUrl: env.REVIEW_PAGE_URL || "https://moowomedia.com/review",
    reviewLinkDays: positiveInt(env.REVIEW_LINK_DAYS, 14),
  };
}

// Exact origins, or "scheme://host:*" for any port (used for local development).
export const originAllowed = (config, origin) =>
  Boolean(origin) &&
  config.allowedOrigins.some((allowed) =>
    allowed.endsWith(":*")
      ? origin.startsWith(allowed.slice(0, -1)) && /^\d+$/.test(origin.slice(allowed.length - 1))
      : origin === allowed,
  );

export const r2Ready = (config) =>
  Boolean((config.r2AccountId || config.r2Endpoint) && config.r2Bucket && config.r2AccessKeyId && config.r2SecretAccessKey);

export const twilioReady = (config) => Boolean(config.twilioAccountSid && config.twilioAuthToken);

export const mediaStreamUrl = (config) =>
  `${config.publicBaseUrl.replace(/^http/, "ws")}/twilio/media`;
