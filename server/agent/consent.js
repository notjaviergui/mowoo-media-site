import { createHash } from "node:crypto";
import { TEXT_CONSENT_SCRIPT } from "./prompt.js";

// Proof of text consent given on calls, and of opt-outs seen by text, for carrier (A2P 10DLC)
// reviews and TCPA disputes. Keep records for about four years (the TCPA's limitation period),
// then delete them. They are never added to Mia's 24-hour memory.

// Ties each record to the exact wording read: the sha256 of TEXT_CONSENT_SCRIPT.
export const CONSENT_SCRIPT_VERSION = `sha256:${createHash("sha256").update(TEXT_CONSENT_SCRIPT).digest("hex")}`;
export const CONSENT_RETENTION_YEARS = 4;
export const CONSENT_LOG_TAG = "[consent]";

// The default store writes one JSON line per record to the server log, tagged "[consent]".
// Render keeps logs only for a short time, so copy them out (or add a durable store) to meet the
// retention above. A store is any object with an async save(record).
export const createLogConsentStore = (log = console) => ({
  async save(record) {
    log.info?.(`${CONSENT_LOG_TAG} ${JSON.stringify(record)}`);
  },
});

const clip = (value, max = 2000) => String(value ?? "").trim().slice(0, max);

// record() never throws and never makes the caller wait: a failed write is logged and dropped.
export function createConsentLog({ store, log = console, now = Date.now } = {}) {
  const target = store ?? createLogConsentStore(log);
  return {
    record(fields) {
      const record = { at: new Date(now()).toISOString(), ...fields };
      for (const key of ["askedText", "answerText"]) if (key in record) record[key] = clip(record[key]);
      let saving;
      try {
        saving = Promise.resolve(target.save(record));
      } catch (error) {
        saving = Promise.reject(error);
      }
      return saving.then(
        () => true,
        (error) => {
          log.error?.(`${CONSENT_LOG_TAG} could not store a ${record.type} record: ${error?.message ?? error}`);
          return false;
        },
      );
    },
  };
}

// A yes or no to the consent script on a call.
export const callConsentRecord = ({ call, decision, agent, askedText, answerText, source = "transcript" }) => ({
  type: "sms_consent",
  decision, // "yes" | "no"
  channel: "call",
  callerNumber: call.from,
  moowoNumber: call.to,
  callSid: call.callSid,
  agent, // "Mia", or "demo agent Sam (Joe's Coffee)"
  scriptVersion: CONSENT_SCRIPT_VERSION,
  askedText,
  answerText,
  source, // "transcript": heard in the caller's answer; "text_sent": a text went out without a yes the server heard
});

// STOP (and similar) or START by text. Twilio enforces these itself; this is the record.
export const keywordRecord = ({ from, to, keyword, messageSid, optedIn }) => ({
  type: optedIn ? "sms_opt_in" : "sms_opt_out",
  channel: "sms",
  callerNumber: from,
  moowoNumber: to,
  messageSid,
  keyword,
});
