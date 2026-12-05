import twilio from "twilio";

const E164 = /^\+[1-9]\d{7,14}$/;

// Carriers expect the first text after someone opts in to name the sender and say how to stop.
export const OPT_OUT_FOOTER = "Msg & data rates may apply. Reply HELP for help, STOP to opt out.";
export const firstText = (body) => {
  const text = String(body).trim();
  return `Moowo Media: ${text}${/[.!?…]$/.test(text) ? "" : "."} ${OPT_OUT_FOOTER}`;
};

export const maskNumber = (number) =>
  E164.test(number ?? "") ? `${number.slice(0, 2)}•••${number.slice(-4)}` : "unknown";

// Only real, allowed-country numbers get texts; blocked or withheld caller IDs never do.
export const canText = (number, prefixes) =>
  E164.test(number ?? "") && prefixes.some((prefix) => number.startsWith(prefix));

// Rejects any webhook Twilio did not sign. The signed URL must be the public one Twilio called.
export function requireTwilioSignature(config, { validate = twilio.validateRequest } = {}) {
  return (req, res, next) => {
    if (!config.twilioAuthToken || !config.publicBaseUrl) {
      return res.status(503).type("text/plain").send("Twilio webhooks are not configured.");
    }
    const signature = req.get("X-Twilio-Signature") || "";
    const url = `${config.publicBaseUrl}${req.originalUrl}`;
    if (!validate(config.twilioAuthToken, signature, url, req.body ?? {})) {
      return res.status(403).type("text/plain").send("Invalid signature.");
    }
    next();
  };
}

export function createSmsSender(config, { client, log = console } = {}) {
  let rest = client;
  return async function sendSms({ to, body }) {
    if (!canText(to, config.smsAllowedPrefixes)) throw new Error("number_not_textable");
    if (config.smsDryRun) {
      log.info?.(`[sms dry-run] to ${maskNumber(to)} (${body.length} chars)`);
      return { sid: "dry-run" };
    }
    if (!config.twilioAccountSid || !config.twilioAuthToken) throw new Error("twilio_not_configured");
    rest ??= twilio(config.twilioAccountSid, config.twilioAuthToken);
    const sender = config.twilioMessagingServiceSid
      ? { messagingServiceSid: config.twilioMessagingServiceSid }
      : { from: config.agentNumber };
    const message = await rest.messages.create({ ...sender, to, body });
    return { sid: message.sid };
  };
}

export const emptyMessagingTwiml = () => new twilio.twiml.MessagingResponse().toString();

export function streamTwiml({ url, token }) {
  const response = new twilio.twiml.VoiceResponse();
  response.connect().stream({ url }).parameter({ name: "token", value: token });
  return response.toString();
}

// Withheld caller IDs arrive as a word ("anonymous") or as its keypad spelling: ANONYMOUS,
// RESTRICTED, BLOCKED, UNKNOWN, UNAVAILABLE. They aren't a person we can tell apart or text.
const HIDDEN_IDS = new Set(["266696687", "7378742833", "2562533", "8656696", "86282452253"]);
export const isHiddenCaller = (from) => {
  const number = String(from ?? "").trim();
  return !/^\+[1-9]\d{6,14}$/.test(number) || HIDDEN_IDS.has(number.slice(1));
};

// Played when one number has called too often.
export function limitedTwiml() {
  const response = new twilio.twiml.VoiceResponse();
  response.say(
    "Thanks for calling Moowo. Mia has already talked with this number a lot today, so please try again later, or email hello at moowo media dot com.",
  );
  response.hangup();
  return response.toString();
}

export function unavailableTwiml() {
  const response = new twilio.twiml.VoiceResponse();
  response.say(
    "Sorry, Mia can't take calls right now. Please email hello at moowo media dot com and the team will get back to you.",
  );
  response.hangup();
  return response.toString();
}
