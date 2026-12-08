# Mia: voice and SMS agent (GPT-Live)

Mia, Moowo's demo sales agent, runs on the Express server in `server/` on OpenAI's **GPT-Live** (`gpt-live-1.1`). This replaces the earlier ElevenLabs agent. One Twilio number, **+1 (786) 463-0490**, handles both calls and texts. The same server also powers the "Talk to Mia now" browser demo. `server/agents/README.md` covers channels, models and limits.

## How it works

- **Calls:** Twilio posts to `/twilio/voice`. After signature verification, the reply is TwiML that streams the call audio over WebSocket to `/twilio/media`. Each stream carries a one-time token issued by that verified webhook. The server relays Twilio's 8 kHz μ-law audio, unchanged, to a GPT-Live session (`audio/pcmu`). GPT-Live is full-duplex, so callers can interrupt naturally. When Mia needs to act, she delegates to a backend model (`gpt-6-luna`) that calls tools on this server: `send_text` (texts the caller's own number), `send_booking_link`, `start_business_demo` and `end_call`.
- **Texts:** Twilio posts inbound messages to `/twilio/sms`. After signature verification, the server acknowledges right away and replies through the Twilio REST API using `gpt-6.2-sol`.
- **One conversation across channels:** calls and texts from the same number share a 24-hour in-memory history. Mia can text a caller the team email mid-call, and when they text back she knows what was said on the call.
- **Business demo:** after explaining Moowo, Mia offers to show how an agent would work for the caller's own business. She reads their public website (Cheerio + `undici` fetch behind a network guard), builds a short factual brief, and hands them to a test agent that answers as that business: in a second voice on calls, or by text. Afterwards she sends the booking link, https://cal.com/moowomedia/15min. The brief and demo conversation stay in server memory only and are deleted after 30 minutes. Details, limits and the crawler's identity are in `server/agents/README.md`.
- **Browser demo:** the site posts its WebRTC offer to `/api/agent/call`. The server creates the GPT-Live session with its own key and prompt and returns the answer. Audio flows directly between the browser and OpenAI, so no key or prompt ships in the site bundle.

## What was verified (December 2026)

- The OpenAI key is stored only in `server/.env` (Git-ignored, mode 600) and works. The account has `gpt-live-1.1`.
- A simulated Twilio call, run against the real server code and GPT-Live, passed with spoken (synthesized) caller audio:
  - Mia greeted with the scripted line and answered in about 1–2 s.
  - She called `send_text` when asked for the team email and confirmed it only after success. Texting was stubbed, so no real SMS was sent.
  - She hung up on her own after a mutual goodbye.
  - A text sent after the call continued the conversation.
- The browser demo was checked in the local preview against the real API. The session was brokered in about 0.5 s, connected over WebRTC, and showed Mia's greeting live. The "talking" indicator followed her real audio. A blocked microphone shows a clear message.
- Unsigned or tampered Twilio webhooks are rejected (403), and so are browser-demo requests from other origins.
- **Business demo, live against the real API (texting stubbed):**
  - **Call:** Mia offered after learning the business. The caller spelled katzsdelicatessen.com, and the demo was ready in about 7 s while Mia kept talking. The call switched to the `cedar` voice ("Thanks for calling Katz's Delicatessen, this is Sam…"). Sam correctly said Saturday is open 24 hours and that they ship nationwide, without promising a real order. "End demo" brought Mia back to ask what they thought, and she texted the exact cal.com link once.
  - **Text:** joespizzanyc.com gave a demo in about 5 s with the right Carmine St address. A site with almost no text (example.com) led Mia to ask for details, and the demo was built from the owner's description. DONE returned the booking link.
  - **Network guard:** `localtest.me` and `169.254.169.254.nip.io`, which resolve to private addresses, and the metadata URL were refused.
- `npm test` in `server/` runs 111 tests and the site's `npm test` runs 18. They cover Twilio signature checks, the call bridge, tools, hang-up, memory, SMS opt-out, rate limits, the crawler's network guard and extraction, demo expiry and limits, the call's voice switch, the SMS demo flow, demo texts and test payment links, per-number and daily limits, hidden caller IDs, and the browser controller.

**Live status (6 December 2026):** the server runs on Render's free plan at https://moowo-mia.onrender.com, the number's Voice webhook points at it, and real calls through Twilio work. The A2P 10DLC campaign is approved. Real texts are the next check: they need the Render settings in step 2 and the messaging webhook in step 3.

## Cut-over checklist

1. **Deploy `server/`** to a Node 20+ host that supports WebSockets (for example Render, Railway or Fly.io; GitHub Pages can't run it). Start command: `npm start`. Set the variables from `server/.env.example` as host secrets: `OPENAI_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `PUBLIC_BASE_URL` set to the exact public HTTPS URL. For demo payment links, add `STRIPE_SECRET_KEY` with a Stripe **test-mode** key (`sk_test_…`, or a restricted `rk_test_…` key with Payment Links write access). Live keys are refused, so a demo can never charge anyone. Without it, demos text confirmations only. Check `GET /healthz` (`paymentLinks: true` once the key is accepted).
   On Render's free plan the server sleeps after 15 minutes without traffic and takes about a minute to wake, longer than Twilio's 15-second webhook timeout. Keep it awake with an outside ping of `GET https://<server>/healthz` every 10 minutes (cron-job.org works). Use that exact URL: a wrong path returns 404, and cron-job.org disables a job after repeated failures.
2. **SMS registration (US):** texts from a US 10DLC number to US phones need an approved A2P 10DLC brand and campaign in Twilio. Add the number to the campaign's Messaging Service and set `TWILIO_MESSAGING_SERVICE_SID`. Until then, inbound texts arrive but Mia's replies are blocked by carriers. Calls are unaffected. While waiting, `SMS_ALLOWED_PREFIXES=+0` stops Mia from trying to text. Once the campaign is approved, set it back to `+1` (or remove it).
   For the campaign form (the brand's name and details must match how the site describes Moowo Media):
   - **Use case:** customer care or low-volume mixed. Not marketing: verbal opt-in doesn't cover promotional texts.
   - **Message flow / opt-in description:** "People opt in by texting (786) 463-0490 first, or by calling it and saying yes when Mia, our AI assistant, asks. Before the first text on a call, Mia reads a consent script (who is texting, up to five texts about their request (including up to two sample texts from a business demo), message and data rates, HELP and STOP, links to our terms and privacy policy) and only texts after a clear yes. Script: https://moowomedia.com/sms-consent"
   - **Privacy policy:** https://moowomedia.com/privacy. **Terms:** https://moowomedia.com/terms.
   - **Sample messages** (the server adds the footer to the first text of every call or text conversation):
     - `Moowo Media: Here's our team's email, hello@moowomedia.com – Mia, Moowo. Msg & data rates may apply. Reply HELP for help, STOP to opt out.`
     - `Moowo Media: Book a 15-min call with Moowo: https://cal.com/moowomedia/15min – Mia. Msg & data rates may apply. Reply HELP for help, STOP to opt out.`
     - `Moowo demo · Joe's Coffee: table for 4, Saturday at 7pm, under Dan. Sample confirmation, nothing was really booked.`
     - `Moowo demo · Joe's Coffee: pay for 2 lattes ($9.00) here: https://buy.stripe.com/test_… Test checkout, no real charge.`
   - **After the demo-texts change (December 2026):** the campaign was approved with "up to three texts". The consent script now says up to five, and the demo can text sample confirmations and test payment links. Update the campaign's message flow and sample messages to the wording above. Twilio may re-review the campaign; if the console won't let you edit an approved campaign, ask Twilio support how to update it.
   - **Opt-out, opt-in and help keywords:** STOP (and Twilio's other opt-out words), START, HELP. Mia stays silent on these, so Twilio sends the replies: set them in the Messaging Service's opt-out management. Suggested HELP reply: `Moowo Media: Mia, our AI assistant, answers questions about our services. Help: hello@moowomedia.com or moowomedia.com/terms. Msg & data rates may apply. Reply STOP to opt out.` Suggested STOP reply: `Moowo Media: You're unsubscribed and won't get more texts. Reply START to resubscribe.`
   - **Consent log (proof of verbal opt-in):** every yes or no to the consent script on a call is recorded by `server/agent/consent.js`, plus every STOP or START texted to the number. A call record has: `at` (UTC), `callerNumber` (E.164), `moowoNumber`, `callSid`, `agent` (`Mia`, or `demo agent Sam (Joe's Coffee)` when a demo agent read it), `scriptVersion` (`sha256:` of `TEXT_CONSENT_SCRIPT`), `askedText` (the transcript of the turn that asked) and `answerText` (the caller's reply as transcribed), with `decision` (`yes` or `no`) and `source` (`transcript`, or `text_sent` when a text went out after a reply the server didn't read as a yes). Opt-outs are `sms_opt_out` / `sms_opt_in` with the keyword and `messageSid`; Twilio still enforces STOP itself. Hidden caller IDs aren't recorded (they can't be texted). Records are written in the background, never delay or break a call, and stay out of Mia's 24-hour memory. Calls are not recorded (Florida requires every party's consent).
     - **Where they are now:** one JSON line per record in the server log, starting `[consent]`. Render keeps logs only for a short time, so this is not yet durable: before a reviewer or a dispute needs them, add a Render log stream to a log service with long retention, or connect a durable store (`createConsentLog({ store })` takes any object with an async `save(record)`, for example Firestore through `firebase-admin`, which would need a service-account secret).
     - **Export a record:** Render → the server → Logs, search `[consent]` plus the number or `CA…` call SID, and copy the JSON line (or search the log service). For the full picture, add Twilio's call record for that `callSid` (Console → Monitor → Logs → Calls) and the message log for the number. To show which wording was read, hash the script at that time: `node -e 'import("./server/agent/consent.js").then(m => console.log(m.CONSENT_SCRIPT_VERSION))'` on the matching commit gives the same `scriptVersion`.
     - **Retention:** about four years (the TCPA's limitation period), then delete them. The privacy policy says so.
3. **Point the number at the server** (Twilio Console → Phone Numbers → +1 786 463 0490):
   - Voice: "A call comes in" → Webhook `https://<server>/twilio/voice`, HTTP POST.
   - Messaging: "A message comes in" → Webhook `https://<server>/twilio/sms`, HTTP POST. If the number belongs to a Messaging Service, set that service's incoming-message webhook to this URL instead.
4. **Test from an outside phone:** an inquiry, an interruption mid-sentence, asking for a text (it should arrive), saying goodbye (Mia hangs up), then texting the number (the reply should remember the call). Then STOP and START. Then try the business demo on a call (give a real small-business website, say yes to texts while it builds, book something and ask for a confirmation and a payment link, check both texts arrive, and after six questions the demo hands back to Mia, who texts the booking link) and by text (send a website, ask a question, text DONE).
5. **Turn on the site channels** (GitHub → Settings → Secrets and variables → Actions → Variables): `VITE_API_BASE_URL` = the server URL turns on "Talk to Mia now". `VITE_AGENT_SMS_VERIFIED=true` shows "Text Mia" once step 4's texts work. Re-run the Pages workflow.
6. **Retire ElevenLabs:** delete the imported phone number (`phnum_8101m5dqbg5ze6y8d0j077kjre89`) in ElevenLabs so its integration can't reclaim the Twilio webhook. Then archive the agent (`agent_2101m5dm3egyftgb8h56q4y13wrf`) and remove the Twilio credentials stored there.
7. **Rotate the OpenAI key** that was pasted into chat once the host has it. Then update `server/.env` and the host secret.
8. **Set account-level spend limits** as the backstop if the server's own limits are ever bypassed: a monthly budget on the OpenAI project (Settings → Limits) and usage triggers or alerts in Twilio (Console → Monitor → Usage triggers).

Rollback: set the number's Voice webhook back to ElevenLabs' URL (or re-import it there), and leave `VITE_API_BASE_URL` blank.

Costs: GPT-Live is billed per minute of session ($0.05 active, $0.02 standby, per OpenAI's model page), plus delegated-model and SMS-reply tokens, Twilio voice minutes and SMS segments. Each browser session bills about 15 s at setup. Each business demo adds one moderation call and one brief (at most about 6k input tokens; when a site blocks the crawler, a domain-limited web search instead, about 20k input tokens plus the search fee), and on calls a second GPT-Live session for up to 4 minutes.

# Integration setup and honest launch states

The default build shows the call link for the demo number. The browser voice demo appears once `VITE_API_BASE_URL` points at the deployed server, and the text link once `VITE_AGENT_SMS_VERIFIED=true`. Automated trend research, newsletter subscription, and client authentication are not presented as live integrations. `.env.example` lists public frontend settings only. `.env` and server credentials are ignored by Git. Vite settings are compiled at build time: changing them requires rebuilding the static site.

## Demo requests and scheduling

The new request page reuses the repository's Formspree endpoint. Confirm ownership of `https://formspree.io/f/xnnpllly`, accepted origins, spam filtering, and inbox delivery in the existing Formspree account. Submit a controlled test with the owner's authorization before launch. HTTP failures and timeouts show a retry/email alternative, and success copy explicitly says the time still needs confirmation.

For direct scheduling, set `VITE_BOOKING_URL` to your HTTPS booking page and rebuild. Without it, the site offers a request form, not fictitious calendar availability. Mia already sends https://cal.com/moowomedia/15min (`BOOKING_URL` on the server), so setting `VITE_BOOKING_URL` to the same link keeps the site and Mia consistent.

## Abuse and spend limits

The server caps use per caller and per day. The details are in `server/agents/README.md`, and every value is a setting in `server/.env.example`:
- **Calls:** 4 per number per hour, 10 per day, 100 answered per day in total, 5 at a time, 10 minutes each.
- **Browser sessions:** 150 per day.
- **Texts:** 300 answered per day.
- **Business demos:** 60 per day.

Hidden caller IDs share one per-number limit and get no memory, texts or demos. At the default caps, the most GPT-Live time in a day is roughly 1,000 call minutes plus 750 browser minutes, before token costs. The limits live in server memory, so a restart resets them and several server instances wouldn't share them. The OpenAI and Twilio account limits in step 8 of the cut-over are the real backstop.

## Twilio webhook security

Every Twilio route (`/twilio/voice`, `/twilio/sms`) is checked with the official Twilio SDK signature validator against `PUBLIC_BASE_URL`. Unsigned requests get 403. The media-stream WebSocket only accepts streams carrying a one-time, 30-second token issued by the signed voice webhook. Without that token nobody can open a stream, spend OpenAI minutes or choose who gets texted. `send_text` can only text the number that called.

## Apify and trend-informed content

No Apify SDK, actor, token, data store, or research integration exists in this repository. Keep research in the internal content workflow rather than trigger paid scraping from a public marketing page.

Needed: server-side `APIFY_TOKEN`, a selected actor ID with documented input schema, approved public sources, a run budget, and a place to retain source URLs/dates. These are not frontend environment variables. Select and validate an actor before writing its input payload; actor schemas differ.

A practical handoff: collect relevant public content → retain source URL, date, and engagement context → review relevance → produce tailored ideas/scripts → client approval → production/publishing → review performance. Schedule research in a protected internal workflow, not this static site. See [Apify API](https://docs.apify.com/api/v2).

For a hypothetical Fit for Life Clinical brief, research audience questions and relevant content formats around its approved services. Draft educational content ideas for clinical review. Treat the company as an example, not a portfolio client or evidence of results; do not publish treatment claims without its clinical approval.

## Existing Express server

The backend is still separate from GitHub Pages. It now also hosts Mia (above). The Beehiiv subscription route is unchanged, except that it no longer depends on `node-fetch`. Signup on the site now has its own flag, `VITE_NEWSLETTER_ENABLED`, so setting `VITE_API_BASE_URL` for the voice demo doesn't expose an unverified newsletter form. The old `/chat` route was removed. It forwarded any browser-supplied messages to OpenAI with no limits, so with a real key set it would have been an open relay. The unused `AIChatBox` component that targeted it is not mounted. CORS is limited to `ALLOWED_ORIGINS`.

The existing Beehiiv v1 route and publication ID still need account verification before newsletter signup is enabled.
