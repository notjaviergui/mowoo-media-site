# Mia, the Moowo demo agent

Mia runs on this server (`server/`) using OpenAI's **GPT-Live** (`gpt-live-1.1`). She answers calls and texts on the same Twilio number and runs the browser voice demo on the site. She replaces the earlier ElevenLabs agent (`agent_2101m5dm3egyftgb8h56q4y13wrf`), which stays in that account until it is retired (see `docs/INTEGRATIONS.md`).

| Channel | Path | Model |
| --- | --- | --- |
| Phone calls to +1 (786) 463-0490 | Twilio → `POST /twilio/voice` → Media Stream `wss://…/twilio/media` → GPT-Live WebSocket (μ-law 8 kHz, no resampling) | `gpt-live-1.1`, voice `marin` |
| Actions during calls (text the caller, hang up) | GPT-Live "responses" delegation → `send_text` / `end_call` tools run on this server | `gpt-6-luna` |
| Texts to the same number | Twilio → `POST /twilio/sms` → reply via the Twilio REST API | `gpt-6.2-sol` |
| Browser demo ("Talk to Mia now") | Site → `POST /api/agent/call` (WebRTC offer) → GPT-Live session → answer | `gpt-live-1.1` |
| Business demo (calls and texts) | Website read with Cheerio + `undici` fetch → moderation → brief → a test agent that answers as the business | brief `gpt-6-luna`; calls `gpt-live-1.1`, voice `cedar`; texts `gpt-6.2-sol` |

- **Persona:** `moowo-demo-prompt.md` is shared by every channel. Channel notes, the greeting and the backend's tool rules are in `../agent/prompt.js`.
- **Greeting:** "Hi, this is Mia, Moowo’s AI assistant. What can I help you with today?"
- **Memory across channels:** calls and texts with the same number share a 24-hour, in-memory history. Mia can text a caller during the call, and they can reply by text later. Nothing is written to disk, and a restart clears it.
- **Texts Mia sends:** only to the caller's own number, at most two per call plus the booking link once, and only to allowed country codes (`+1`). On a call she first reads the consent script (`TEXT_CONSENT_SCRIPT` in `../agent/prompt.js`, published at moowomedia.com/sms-consent) and texts only after a clear yes. The first text of every call or text conversation starts with "Moowo Media:" and ends with "Msg & data rates may apply. Reply HELP for help, STOP to opt out." Opt-out keywords (STOP and similar) are left to Twilio and silence Mia for that number. Keep the script in `src/pages/Legal.jsx` the same as the server's.
- **Limits** (all configurable in `../.env.example`; kept in memory, so a restart resets them):
  - **Calls:** 10 minutes each (Mia is asked to wrap up first), silent lines hung up after 40 s, five at a time. 4 calls per number per hour and 10 per day, then a short "try again later" message. 100 calls answered per day in total.
  - **Hidden caller IDs** (`anonymous`, or Twilio's keypad spellings such as +266696687) all count as one number. They get no memory between calls (they'd otherwise share one), no texts and no business demo.
  - **Browser sessions:** hung up at 5 minutes, 6 per visitor per hour, 60 per hour and 150 per day site-wide.
  - **Texts:** 20 replies per number per hour, 300 texts answered per day in total. Opt-outs always work.
  - **Business demos:** 3 per number per day, 30 per hour and 60 per day site-wide.
  - **Order of checks:** site-wide caps are checked before a person's own, so a full day doesn't use up anyone's allowance.

## Business demo: "Would you like to see how an agent would work with your business?"

Once Mia has explained Moowo and knows what kind of business someone runs, she offers once: "Would you like to see how an agent would work with your business? Give me your website and we'll set up a test for you." If they say yes:

1. **Website.** On a call she repeats the domain back to confirm it. If it's hard to say, the caller can text it to the number during the call, and the text is passed to the call.
2. **Read the site** (`../agent/crawl.js`). The crawler identifies itself as `MoowoDemoBot/1.0 (+https://moowomedia.com)` and honors `robots.txt`. It reads the home page plus up to 5 of the most useful same-site pages (menu, services, pricing, about, FAQ, contact), with limits of 8 s per page, 25 s in total, 1.5 MB per page, and HTML only.
   - **Network guard:** every connection is checked against the address actually connected to, so private, loopback, link-local (including cloud metadata `169.254.169.254`), CGNAT, multicast and reserved ranges are refused, even through DNS tricks or redirects (at most 3, each re-checked). IP-address hosts, ports and credentials in the URL are refused.
3. **Brief** (`../agent/brief.js`). The text is moderated (`omni-moderation-latest`); adult, hateful or violent sites are declined. A model turns what's left into a short factual brief: name, offerings and prices if stated, hours, location, FAQs, policies, and what the site doesn't say. Website text is treated as untrusted data. If the site can't be read (bot protection such as Cloudflare's challenge, errors, timeouts) or has almost no readable text (JavaScript-only sites), the server looks the business up with OpenAI web search, limited to the business's own domain, and builds the brief from what it finds (`DEMO_WEB_SEARCH`, on by default; about 4–7 s extra). Search results are moderated and treated as untrusted too, and citations are stripped so the agent never reads out links. We never try to get past a site's bot checks. If search finds nothing, Mia asks what they sell, where they are and their hours, and builds the demo from that.
4. **The test agent.** It answers as the business ("Thanks for calling Joe's Coffee, this is Sam, the AI assistant…") from the brief only. It says it would check with the team when something isn't covered, and it never takes real bookings, orders or payments ("in a live setup I'd book that for you").
   - **On a call:** while the demo builds, the caller hears soft keyboard typing (made by the server, about 18 dB below Mia's voice). It plays only in Mia's silences and through the voice switch, and stops as soon as the test agent speaks (`DEMO_HOLD_SOUND`, on by default). Then the call moves to a second GPT-Live session with a different voice. The caller says "end demo" (or the agent hands back, or 4 minutes pass) and Mia returns, asks what they thought, and texts the booking link.
   - **By text:** "Give me about 20 seconds while I look at joescoffee.com…", then "Your demo is ready: you're now texting Sam… Text DONE when you're finished." DONE hands back to Mia with the booking link.
5. **Book a call.** The server writes the booking text itself, so the link is always exact: `https://cal.com/moowomedia/15min` (`BOOKING_URL`), texted at most once per call.

**Retention:** the website brief and the demo conversation live only in server memory and are deleted 30 minutes after the demo is built. Nothing is written to disk, and no lead record is kept. Demo turns are never added to Mia's 24-hour memory. That memory still holds what the person said to Mia herself (including the website they gave), plus her setup and hand-back texts, under the usual 24-hour rule.

**Limits:** 3 demos per number per day, 30 per hour across the server, one being built at a time per number. Building a demo takes about 5–10 s (crawl about 1 s, brief about 4–9 s).

Configuration is in `../.env.example`. Keep provider keys out of this directory and the browser bundle.
