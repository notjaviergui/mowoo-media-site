# Verification

## Passed

- Installed dependencies with `npm ci` using the repository's unchanged npm lockfile. No production dependency additions or upgrades.
- `npm run build`: production bundle, `dist/404.html`, and `dist/CNAME` generated successfully.
- `node --test tests/*.test.mjs`: six passing tests for accepted form payloads, HTTP 400/429/500 failures, offline failures, and stalled-request cancellation. Provider responses are simulated; no agency submission was sent.
- `node --check server/index.js` and `git diff --check` passed.
- Local Express checks: both `/api/subscribe` and `/chat` return HTTP 503 with a clear configuration error when their provider keys are absent.
- Browser checks against the production preview: hero and portfolio images load, primary CTA reaches demo requests, mobile menu expands and closes with Escape, required fields block empty submission, portfolio filters return the expected two identity projects and restore all five projects, agent scenario buttons update their labeled example, service and newsletter disclosures expand.
- Browser route checks: home, services, work, approach, newsletter, careers, client support, legacy paid-media URL, `/WorkUs`, `/contact`, `/about`, and unknown-route fallback render correctly.
- Desktop and narrow mobile compositions reviewed. Observed CSS viewports approximately 1309px and 354px (desktop app viewport scaling applied); narrow route checks showed no horizontal document overflow.
- Mobile home, booking, and every route in the smoke test have one main landmark and no horizontal overflow. Form controls have visible associated labels; focus outlines, a skip link, semantic buttons/disclosures, live status copy, and reduced-motion styles are included.

## Limits

This is a local review build, not a production deployment. Formspree ownership/inbox delivery, scheduling availability, SMS, public browser microphone conversations, and newsletter delivery remain unverified. Inbound telephone voice was confirmed by the user; the hosted ElevenLabs link and dedicated number are configured. The on-page conversation walkthrough remains a labeled scripted example. The existing Express backend needs its own deployment and provider validation. The supplied showreel was retained; a caption/transcript review should be completed if its audio is important to the portfolio presentation.

The locked dependency tree emits an outdated Browserslist-data notice. Build passes; dependency updates were kept outside this redesign's scope.

## Scroll-plan and agent follow-up

The services overview now uses a vertical printed-plan layout derived from the hero graphic. A passive scroll listener batches work through requestAnimationFrame, measures three steps, and fills a lime rail as each step brightens. ResizeObserver keeps alignment correct after layout changes. Keyboard focus reveals a step immediately, and reduced-motion preference displays all steps at full opacity. Browser scroll inspection verified changing rail progress and individual opacity values. Agent setup and remaining channel checks are recorded in INTEGRATIONS.md.

## Fullscreen reel and motion refinement

Restored the original fullscreen reel with a transparent header that darkens on scroll. Verified muted playback, matching viewport height, working pause/play controls, offscreen pausing, and no horizontal overflow in the preview. The plan now uses time-based easing in a finite animation-frame loop, with geometry measured only after scroll/resize changes. Shared hover transitions and restrained hero entrances use consistent easing; reduced-motion preferences disable entrances and autoplay. Browser inspection confirmed that rail progress and step opacity change with scrolling. Production build, six existing form tests, and diff whitespace checks pass.

## Refined cake presentation

The landing growth plan uses a generated photographic sponge-and-buttercream cutout reused across five layers. Scroll thresholds trigger a finite gravity, collision, bounce, and settling simulation. No animation dependency was added. The single PNG is approximately 2.1 MB; the generation prompt is in CAKE-ARTWORK.md. The dark presentation uses large type and a sticky graphic beside the sequence on desktop, then a compact sticky stage above the copy on mobile. Verified changing layer values, desktop and narrow viewport layouts without horizontal overflow, and successful production build. Reduced-motion preferences show the complete illustration and all bullets.

## Final interface review

Reviewed the landing page, services, portfolio, approach, demo request, newsletter, careers, and client support routes. Final refinements include eased mobile menu opening/closing, Escape focus return, outside-tap dismissal, closure on desktop resize, active navigation styling, instant route scroll reset, main-content focus after navigation, and clearer demo copy. The cake stage scales down on short screens.

Validation: production build; six form transport tests; whitespace checks; browser checks for mobile menu navigation and Escape, closed-menu visibility, route scroll reset, service disclosures, scenario selection, required form validation, portfolio filtering, and narrow-screen horizontal overflow. Real calls were previously confirmed by the user. Formspree inbox delivery, public browser microphone flow, SMS, newsletter delivery, and backend provider credentials are not newly verified by this review.

## Mia on GPT-Live: calls, texts and the browser demo

Mia moved from ElevenLabs to OpenAI GPT-Live (`gpt-live-1.1`) on the agent server, which now handles calls and texts on the demo number and the in-browser voice demo. Checks:

- Server: 33 tests (`cd server && npm test`). They cover the Twilio signature checks, the one-time media-stream token, μ-law audio relay, the `send_text` and `end_call` tools (caller-only, two per call, honest failure), hang-up after a mutual goodbye, silence and length limits, cross-channel memory, SMS opt-out keywords, the country allowlist, rate limits and in-order replies.
- Site: 18 tests, including the new browser voice controller. Production build passes.
- Live API, simulated phone call: Mia greeted, answered in about 1–2 s, texted the email on request (SMS stubbed), and hung up after goodbye. A text sent afterwards continued the conversation.
- Live API, browser: WebRTC session brokered in about 0.5 s and connected, with the greeting shown live and the talking indicator following Mia's audio. End and restart work. A blocked microphone shows guidance. No console errors, and no horizontal overflow at 375 px.

Not verified: real Twilio calls and texts. They need the deployment, A2P registration and webhook cut-over listed in INTEGRATIONS.md.

## Business demo for callers and texters

Mia can now offer, on calls and by text, to show how an agent would work for the person's own business. She reads their website, becomes a test agent for it, and then sends the cal.com booking link. Checks:

- Server: 71 tests (`cd server && npm test`), 38 of them new:
  - **Crawler:** URL normalization, private/metadata addresses refused (including via DNS answers and redirects), robots.txt, page ranking, extraction, and size and type limits.
  - **Demo store and service:** 30-minute deletion, limits, reuse, the thin-site and unreadable-site fallback, and declined or failed briefs.
  - **Texts:** the working/ready/DONE flow, demo turns kept out of Mia's memory, and texts sent during a call passed to the call.
  - **Calls:** the voice switch into and out of the demo, "end demo" said in fragments, the agent's own hand-back, the 4-minute cap, the booking link texted once, demo turns never saved, and the demo ended when the caller hangs up.
- Live API, simulated call to Katz's Delicatessen (texting stubbed):
  - Offer, demo built in about 7 s, and the switch to the second voice.
  - Answers grounded in the site, and "end demo" back to Mia.
  - One booking text with the exact link.
  - A probe confirmed Mia speaks first when she returns.
- Live API, SMS: a pizza-shop demo from joespizzanyc.com; the example.com thin-site fallback to the owner's own description; and DONE with the booking link. Real DNS names resolving to private addresses were refused.
- Site: the third scripted scenario is now "Demo your business"; checked in the browser. 18 site tests and the production build pass.

Not verified: the same flows over real Twilio calls and texts. They wait on the deployment and the cut-over in INTEGRATIONS.md.

## Abuse and spend limits

Added:
- **Calls:** per-number call limits (4 per hour, 10 per day), and a daily total of 100.
- **Daily caps:** 300 text replies, 60 business demos and 150 browser sessions.
- **Hidden caller IDs:** they share one limit, and get no demos and no memory. Previously every withheld caller shared one memory slot, so one anonymous caller's conversation could have been shown to Mia on the next anonymous call.

Site-wide caps are checked before personal ones, so they never use up someone's own allowance. 77 server tests pass, 6 of them new (limits, hidden callers, daily caps for calls, texts, demos and the browser). The limits are in memory; the OpenAI project budget and Twilio usage triggers are the account-level backstop (INTEGRATIONS.md, cut-over step 8).

## Live deployment

On 5 December 2026 the server went live on Render's free plan at https://moowo-mia.onrender.com, and the number's Voice webhook was moved there from ElevenLabs.

- **Real calls work through Twilio and GPT-Live.** The first calls hung up after 1–2 seconds because the key on Render was wrong. GPT-Live refused it (401) and the bridge closed the call. With the right key, calls connect.
- **Business demo on a real call:** hims.com sits behind a Cloudflare challenge, so the crawler couldn't read it. Demos for sites like that now use a web search limited to the business's own domain (PR #13).
- **Texts:** carriers blocked Mia's replies until the A2P 10DLC campaign was approved on 6 December 2026. Real texts still need the Render settings and the messaging webhook (INTEGRATIONS.md, cut-over steps 2 and 3), then the outside-phone test in step 4.
