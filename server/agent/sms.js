import { keywordRecord } from "./consent.js";
import { endDemoTool, hostOf, makeDemoText, MAX_DEMO_TEXTS, sendDemoTextTool, startDemoTool } from "./demos.js";
import { demoInstructions, instructionsFor } from "./prompt.js";
import { canText, firstText, maskNumber } from "./twilio.js";

// Twilio answers these keywords itself (and blocks texts after STOP), so Mia stays quiet.
const OPT_OUT = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"]);
const OPT_IN = new Set(["START", "UNSTOP"]);
const HELP = new Set(["HELP", "INFO"]);
// Ends a business demo by text. ("END" is a carrier opt-out word, so it can't be used.)
const DONE = /^\s*done\s*[.!]*\s*$/i;

const FALLBACK =
  "Sorry, I'm having trouble replying right now. You can reach the Moowo team at hello@moowomedia.com.";
const DEMO_FALLBACK = "Sorry, I'm having trouble replying right now. Text DONE to go back to Mia.";

// Texts are plain: drop markdown the model might add and keep to about two SMS segments.
export function toSms(text, max = 480) {
  let clean = String(text ?? "")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(#+|[-*•]|\d+\.)\s+/gm, "")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return clean;
  clean = clean.slice(0, max);
  const stop = Math.max(clean.lastIndexOf(". "), clean.lastIndexOf("? "), clean.lastIndexOf("! "));
  return stop > max / 2 ? clean.slice(0, stop + 1) : `${clean.slice(0, max - 1).trimEnd()}…`;
}

// Setup and hand-back texts are written by the server, so links and names are always exact.
export const demoTexts = {
  working: (host) =>
    host ? `Give me about 20 seconds while I look at ${host}…` : "Give me about 20 seconds while I set that up…",
  // The one place a text demo says it's a demo; the agent then acts like the real assistant.
  ready: (brief) =>
    `Your demo is ready: you're now texting ${brief.agentName}, ${brief.businessName}'s AI assistant. It's a demo, so nothing is really booked or charged. Text like a customer would, and text DONE when you're finished.`,
  over: (bookingUrl, brief) =>
    `It's Mia again. How did you like the demo? Moowo can build a real one for ${brief?.businessName ?? "your business"}. Book a 15-min call with the team: ${bookingUrl}`,
  failed(outcome, host, bookingUrl) {
    if (outcome.code === "capacity") {
      return `Our demo builder is fully booked right now. Book a 15-min call and the team can show you one: ${bookingUrl}`;
    }
    if (outcome.code === "limit") {
      return `You've tried a few demos today already. Book a 15-min call and the team can show you more: ${bookingUrl}`;
    }
    if (outcome.code === "missing") return "Sure! Tell me what you sell, where you are and your hours, and I'll build a demo from that.";
    if (outcome.thin) {
      return `I couldn't find much about ${host ?? "your business"} online. Text me what you sell, where you are and your hours, and I'll build the demo from that.`;
    }
    if (outcome.code === "invalid_url" || outcome.code === "blocked") {
      return `${outcome.reason} Could you send the website address, like joescoffee.com?`;
    }
    if (outcome.code === "declined") return "Sorry, I can't build a demo for that website. Happy to answer anything else about Moowo.";
    return `Sorry, something went wrong setting up the demo. Want to try again? Or book a 15-min call with the team: ${bookingUrl}`;
  },
};

const parseArgs = (text) => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return {};
  }
};

// One Responses API turn. Returns { text, calls: [{ name, args }] }.
export function createTextModel(config, { fetchImpl = fetch } = {}) {
  return async function reply({ instructions, turns, tools = [] }) {
    const input = turns.map((turn) => ({
      role: turn.role,
      content: turn.channel === "call" ? `(call) ${turn.text}` : turn.text,
    }));
    const response = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.textModel,
        instructions,
        input,
        ...(tools.length ? { tools, tool_choice: "auto", parallel_tool_calls: false } : {}),
        reasoning: { effort: "low" },
        max_output_tokens: 800,
        store: false,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`openai_${response.status}_${data?.error?.code ?? "error"}`);
    const output = data.output ?? [];
    return {
      text: output
        .filter((item) => item.type === "message")
        .flatMap((item) => item.content ?? [])
        .filter((part) => part.type === "output_text")
        .map((part) => part.text)
        .join("")
        .trim(),
      calls: output
        .filter((item) => item.type === "function_call")
        .map((item) => ({ name: item.name, args: parseArgs(item.arguments) })),
    };
  };
}

export function createSmsAgent({
  config,
  threads,
  optedOut,
  limiter,
  budget = null, // site-wide cap on texts handled per day
  reply,
  sendSms,
  demos = null, // createDemoService(): business demos by text
  payments = null, // createPaymentLinks(): test-mode links the demo agent can text
  liveCalls = null, // Map of number → call in progress, so texts sent mid-call reach Mia there
  consentLog = null, // createConsentLog(): a record of each STOP or START
  log = console,
  workingAfterMs = 1200,
  timers = globalThis,
}) {
  const queues = new Map();
  const bookingUrl = config.bookingUrl;

  // Mia's own messages are remembered in the 24-hour thread; demo turns never are. The first text
  // in a conversation names Moowo Media and says how to stop.
  async function say(to, message) {
    const first = !threads.get(to).some((turn) => turn.role === "assistant" && turn.channel === "text");
    const body = first ? firstText(message) : message;
    await sendSms({ to, body });
    threads.add(to, "assistant", body, "text");
  }

  async function startDemo(from, args) {
    const host = args.website ? hostOf(args.website) : null;
    const pending = demos.start({ number: from, website: args.website, details: args.details, channel: "text" });
    // Only say "give me 20 seconds" when there is real work (a reused demo or a refusal is instant).
    let timer;
    const quick = await Promise.race([
      pending,
      new Promise((resolve) => {
        timer = timers.setTimeout(() => resolve(null), workingAfterMs);
      }),
    ]);
    timers.clearTimeout(timer);
    if (!quick) await say(from, demoTexts.working(host));
    const outcome = await pending;
    if (outcome.ok) {
      await say(from, demoTexts.ready(outcome.demo.brief));
      return "demo_started";
    }
    await say(from, demoTexts.failed(outcome, host, bookingUrl));
    return `demo_${outcome.code}`;
  }

  async function endDemo(from) {
    const demo = demos.store.end(from);
    await say(from, demoTexts.over(bookingUrl, demo?.brief));
    return "demo_ended";
  }

  // The demo agent's sample confirmation or test payment link, sent as its own text.
  async function demoText(from, demo, args) {
    if ((demo.texts ?? 0) >= MAX_DEMO_TEXTS) return;
    const made = await makeDemoText(demo.brief, args, payments);
    if (!made.ok) {
      log.info?.(`[sms] demo text for ${maskNumber(from)} not sent: ${made.reason}`);
      return;
    }
    if (made.linkId) demo.linkIds?.push(made.linkId);
    demo.texts = (demo.texts ?? 0) + 1;
    await sendSms({ to: from, body: made.body });
    demos.store.addTurn(from, "assistant", `[sent as a separate text] ${made.body}`);
  }

  async function demoTurn(from, body, demo) {
    if (DONE.test(body)) return endDemo(from);
    demos.store.addTurn(from, "user", body);
    let result;
    try {
      result = await reply({
        instructions: demoInstructions(demo, "sms", { paymentLinks: Boolean(payments?.available) }),
        turns: demo.turns,
        tools: [endDemoTool, sendDemoTextTool],
      });
    } catch (error) {
      log.error?.(`[sms] demo reply failed for ${maskNumber(from)}: ${error.message}`);
    }
    if (result?.calls?.some((call) => call.name === "end_demo")) return endDemo(from);
    const text = toSms(result?.text);
    const follow = result?.calls?.find((call) => call.name === "send_demo_text");
    if (text || !follow) await sendSms({ to: from, body: text || DEMO_FALLBACK });
    if (text) demos.store.addTurn(from, "assistant", text);
    if (follow) await demoText(from, demo, follow.args);
    // After DEMO_MAX_TURNS texts from them, Mia takes over again.
    if (demo.turns.filter((turn) => turn.role === "user").length >= config.demoMaxTurns) {
      await endDemo(from);
      return "demo_ended_at_limit";
    }
    return "demo_replied";
  }

  async function respond(from, body) {
    const demo = demos?.store.active(from);
    if (demo) return demoTurn(from, body, demo);

    threads.add(from, "user", body, "text");
    let result;
    try {
      result = await reply({
        instructions: instructionsFor("sms", [], { bookingUrl }),
        turns: threads.get(from),
        tools: demos ? [startDemoTool] : [],
      });
    } catch (error) {
      log.error?.(`[sms] reply failed for ${maskNumber(from)}: ${error.message}`);
    }
    const call = result?.calls?.find((item) => item.name === "start_business_demo");
    if (call && demos) return startDemo(from, call.args);
    const text = toSms(result?.text);
    if (text) await say(from, text);
    else await sendSms({ to: from, body: FALLBACK });
    return "replied";
  }

  return {
    // Returns what happened, for logs and tests. Never throws.
    async handleInbound({ from, to, body = "", numMedia = 0, messageSid }) {
      const words = body.trim();
      const keyword = words.toUpperCase();
      // Kept as proof alongside the consent records (in the background; never delays a reply).
      const note = (optedIn) => {
        try {
          consentLog?.record(keywordRecord({ from, to: to ?? config.agentNumber, keyword, messageSid, optedIn }));
        } catch (error) {
          log.error?.(`[sms] consent record failed: ${error.message}`);
        }
      };
      if (OPT_OUT.has(keyword)) {
        optedOut.add(from);
        threads.clear(from);
        demos?.store.delete(from);
        note(false);
        return "opted_out";
      }
      if (OPT_IN.has(keyword)) {
        optedOut.delete(from);
        note(true);
        return "opted_in";
      }
      if (HELP.has(keyword)) return "help";
      if (optedOut.has(from)) return "ignored_opted_out";
      if (!canText(from, config.smsAllowedPrefixes)) return "ignored_country";
      if (!limiter.take(from)) return "rate_limited";

      const content = words || (Number(numMedia) > 0 ? "(sent a photo or file with no text)" : "");
      if (!content) return "ignored_empty";

      // Texting the number while on a call with Mia (say, to spell out a website): pass it to the call.
      const onCall = liveCalls?.get(from);
      if (onCall) {
        onCall.deliverText(content.slice(0, 300));
        return "forwarded_to_call";
      }
      if (budget && !budget.take("all")) {
        log.warn?.(`[sms] daily reply limit reached; not answering ${maskNumber(from)}`);
        return "daily_limit";
      }

      // One reply at a time per number, so quick double-texts stay in order.
      const previous = queues.get(from) ?? Promise.resolve();
      const settled = previous
        .then(() => respond(from, content.slice(0, 1200)))
        .catch((error) => {
          log.error?.(`[sms] send failed to ${maskNumber(from)}: ${error.message}`);
          return "send_failed";
        });
      queues.set(from, settled);
      const result = await settled;
      if (queues.get(from) === settled) queues.delete(from);
      return result;
    },
  };
}
