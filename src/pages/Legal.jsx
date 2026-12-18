import React from "react";
import { Link } from "react-router-dom";

const UPDATED = "December 18, 2026";
const PHONE = "(786) 463-0490";
const EMAIL = "hello@moowomedia.com";

// Must match TEXT_CONSENT_SCRIPT in server/agent/prompt.js, which Mia reads on calls.
const CONSENT_SCRIPT =
  "I can text that to the number you're calling from. That would be up to five texts from Moowo Media about your request, like sample texts from your business demo, our contact details or a link to book a call. Message and data rates may apply. Reply HELP for help, or STOP to opt out at any time. Our terms and privacy policy are at moowomedia.com/terms and moowomedia.com/privacy. Would you like me to text you, yes or no?";

function LegalPage({ eyebrow, title, intro, children }) {
  return (
    <>
      <section className="page-intro section-shell">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{intro}</p>
      </section>
      <article className="legal-doc section-shell">
        <p className="legal-updated">Last updated {UPDATED}</p>
        {children}
      </article>
    </>
  );
}

const Mail = () => <a href={`mailto:${EMAIL}`}>{EMAIL}</a>;

export function Privacy() {
  return (
    <LegalPage
      eyebrow="Privacy policy"
      title="Your information, plainly."
      intro="What Moowo Media collects through this website, our forms, our AI assistant Mia by phone and text, and our MOOWO Studio posting tool, and what we do with it."
    >
      <h2>Who we are</h2>
      <p>
        Moowo Media (“Moowo”, “we”) is a content, account-management and AI-automation agency. This policy covers
        moowomedia.com, our demo line, {PHONE}, where Mia, our AI assistant, answers calls and texts, and MOOWO Studio,
        the app our team uses to post clients’ videos to their social accounts. Questions: <Mail />.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Calls and texts with Mia:</strong> your phone number, what you say or text, and anything you share,
          such as your business and its website.
        </li>
        <li>
          <strong>Business demos:</strong> public information from the website you give us, and what you tell Mia about
          your business.
        </li>
        <li>
          <strong>Browser voice demo:</strong> your microphone audio while the demo is open. It streams directly to our
          AI provider to generate Mia’s replies; we don’t record it.
        </li>
        <li>
          <strong>Forms and email:</strong> the details you send us, such as your name, email address and what you need.
        </li>
        <li>
          <strong>Newsletter:</strong> your email address, if you subscribe.
        </li>
        <li>
          <strong>Social accounts:</strong> if you’re a client and connect an account so we can post for you, the
          details listed under MOOWO Studio below.
        </li>
      </ul>
      <p>This website does not use advertising or analytics cookies.</p>

      <h2>How we use it</h2>
      <p>
        To answer your questions, run the demos you ask for, send the texts you agree to, arrange calls you request,
        reply to your messages, and keep our services working and secure. We don’t sell your personal information.
      </p>

      <h2>Text messages (SMS)</h2>
      <p>
        We only text people who text us first or who say yes when Mia asks for consent on a call (see{" "}
        <Link to="/sms-consent">how Mia asks</Link>). Messages relate to your request. Message and data rates may apply.
        Reply HELP for help or STOP to opt out at any time. Full details are in our{" "}
        <Link to="/terms">SMS terms</Link>.
      </p>
      <p>
        <strong>
          No mobile information will be shared with third parties or affiliates for marketing or promotional purposes.
          Text messaging originator opt-in data and consent will not be shared with any third parties.
        </strong>{" "}
        We use service providers only to deliver messages and run the service, as listed below.
      </p>

      <h2>MOOWO Studio and social accounts</h2>
      <p>
        MOOWO Studio is a Mac app our team runs on its own computers. It isn’t offered to the public. We use it to post
        videos we make for our clients to those clients’ own TikTok, Instagram, Facebook and YouTube accounts, and only
        after the client has authorized us to.
      </p>
      <ul>
        <li>
          <strong>How a client connects:</strong> for TikTok and YouTube, the client signs in on TikTok’s or Google’s own
          page and approves the permissions we ask for. We never see or store their password. For Instagram and Facebook,
          we post through Meta’s business tools, using access to the client’s Page and linked Instagram account that the
          client has given us.
        </li>
        <li>
          <strong>TikTok permissions:</strong> we ask for three. <em>user.info.basic</em> shows which account is
          connected. <em>video.publish</em> lets us post a video the client approved to the account.{" "}
          <em>video.upload</em> lets us send a video to the account’s TikTok inbox, to be finished and posted in the
          TikTok app.
        </li>
        <li>
          <strong>What the app receives from TikTok:</strong> the account’s open ID, username, display name and profile
          picture, and the posting options TikTok offers that account, such as who can see a post, whether comments,
          duets and stitches are allowed, and the longest video it accepts. It also receives sign-in tokens (an access
          token and a refresh token) that let the app post for the account.
        </li>
        <li>
          <strong>What it receives from the other platforms:</strong> from YouTube, the channel’s name, handle and ID
          and the sign-in tokens; from Meta, the names and IDs of the client’s Page and linked Instagram account.
        </li>
        <li>
          <strong>Where it’s kept:</strong> the TikTok and YouTube sign-in tokens are stored in the macOS Keychain on
          the team’s Mac, not on a Moowo server. The app also keeps a posting log on that Mac: which video went to which
          account, the caption, whether it went out, and a link to the post.
        </li>
        <li>
          <strong>Videos:</strong> they’re uploaded directly from our Mac to the platform. They don’t pass through a
          Moowo server, and we use them only to publish what the client approved. Before each TikTok post, our team
          sets who can see it and whether comments, duets and stitches are on, as TikTok requires.
        </li>
        <li>
          <strong>What we don’t do:</strong> we don’t sell this information or use it for advertising.
        </li>
        <li>
          <strong>The platforms:</strong> TikTok, Meta and Google handle the accounts and posts under their own privacy
          policies. TikTok’s is at{" "}
          <a href="https://www.tiktok.com/legal/page/us/privacy-policy/en" target="_blank" rel="noreferrer">
            tiktok.com/legal/page/us/privacy-policy
          </a>
          .
        </li>
      </ul>
      <p>
        <strong>Revoking access and deleting data.</strong> A client can revoke our access at any time. On TikTok, go to
        Settings and privacy → Security → Manage app permissions and remove MOOWO Studio. You can also email <Mail />{" "}
        and we’ll remove the connection in the app, which deletes the saved sign-in from the Keychain. Revoking stops
        us from posting; posts already published stay on the platform until they’re deleted there. To have the other
        information we hold about your account deleted, such as the posting log, email <Mail />.
      </p>

      <h2>Service providers</h2>
      <ul>
        <li>Twilio carries our calls and text messages.</li>
        <li>
          OpenAI powers Mia’s voice and text replies and reads the websites you give us for demos. If a site can’t be
          read directly, OpenAI’s web search looks up that website’s public pages instead.
        </li>
        <li>Formspree delivers our website forms, and Beehiiv sends our newsletter.</li>
        <li>Cal.com handles bookings if you schedule a call.</li>
        <li>
          Stripe makes the test payment links a demo assistant can text you. They run in Stripe’s test mode, so no
          payment can be taken, and Stripe receives only the item name and amount.
        </li>
        <li>Render hosts the server that runs Mia, including its logs.</li>
        <li>GitHub hosts this website.</li>
      </ul>
      <p>Each processes information under its own terms and privacy policy.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li>
          Conversation history with Mia is kept in our server’s memory for up to 24 hours, so she can continue a
          conversation across calls and texts, then deleted. It isn’t written to disk. Callers with a hidden number get
          no history.
        </li>
        <li>Business demo information and the demo conversation are deleted 30 minutes after the demo is created.</li>
        <li>
          Consent records: when you answer Mia’s question about texting you on a call, we keep a record of your answer
          (the time, your number and ours, the call’s ID, the question as it was read and your reply). We also record
          when you text STOP or START. We keep these as proof of what you agreed to, which phone carriers and the law
          can ask us to show, for up to four years, then delete them. They aren’t used for anything else and aren’t
          part of Mia’s memory. We never record the audio of calls.
        </li>
        <li>
          Twilio keeps records of calls and messages, such as numbers, times and message content, under its own
          retention policies. Apart from consent records, our server logs show only partly hidden phone numbers.
        </li>
        <li>Form submissions and emails stay in our inbox for as long as we need them to work with you.</li>
        <li>
          MOOWO Studio: a client’s saved sign-in stays in the Keychain until we remove the connection in the app, which
          we do when the client revokes access or asks us to. TikTok’s tokens also expire on their own (access tokens
          after about a day, refresh tokens after about a year). The posting log stays on our Mac as a record of what
          we posted, until you ask us to delete it.
        </li>
      </ul>

      <h2>Your choices</h2>
      <p>
        Reply STOP to any text to stop receiving them, and START to resume. To ask what we hold about you, or to have it
        corrected or deleted, email <Mail />. We may keep consent records after a deletion request, since they show
        what you agreed to. To disconnect a social account from MOOWO Studio, see the steps above.
      </p>

      <h2>Children</h2>
      <p>Our services are for businesses and aren’t directed to children under 13.</p>

      <h2>Changes</h2>
      <p>If we change this policy, we’ll update this page and the date above.</p>
    </LegalPage>
  );
}

export function TermsOfService() {
  return (
    <LegalPage
      eyebrow="Terms of service"
      title="How we work together."
      intro="The terms for using moowomedia.com and working with Moowo Media, including our MOOWO Studio posting tool."
    >
      <h2>Who we are</h2>
      <p>
        Moowo Media (“Moowo”, “we”) is a content, account-management and AI-automation agency. These terms cover this
        website, our services and MOOWO Studio, the app our team uses to post clients’ videos to their social accounts.
        By using the website or working with us, you agree to them. Questions: <Mail />.
      </p>

      <h2>Our services</h2>
      <p>
        We make video and other content, run and manage social accounts, build websites, run paid media and set up
        retention and AI automation for businesses. What we do for you, when, and for what fee is set out in the
        proposal or agreement we make with you. If it conflicts with these terms, the agreement comes first.
      </p>

      <h2>What we ask of clients</h2>
      <ul>
        <li>Give us accurate information, and the materials and approvals we need, in good time.</li>
        <li>
          Only give us content you own or have the right to use, and only authorize us to post to accounts you own or
          are allowed to manage.
        </li>
        <li>
          Follow the rules of each platform we work on, and tell us if a rule or an account’s status changes.
        </li>
      </ul>

      <h2>Your content and accounts</h2>
      <p>
        Your accounts, and the content you give us, stay yours. You let us use that content, and the access you give us,
        only to do the work you asked for. Who owns the content we create for you is set out in our agreement with you.
      </p>

      <h2>MOOWO Studio</h2>
      <p>
        MOOWO Studio is a Mac app that our team runs on its own computers. It isn’t offered to the public, and you don’t
        download or sign up for it. We use it to post your videos to your own TikTok, Instagram, Facebook and YouTube
        accounts.
      </p>
      <ul>
        <li>
          <strong>You authorize it first.</strong> For TikTok and YouTube, you sign in on the platform’s own page and
          approve the permissions we ask for. For Instagram and Facebook, you give us access to your Page and linked
          Instagram account in Meta’s business tools. We never see your password.
        </li>
        <li>
          <strong>We post only what you approved</strong>, only to the accounts you connected, and use what you
          authorize only for that. How we handle your information is in our <Link to="/privacy">privacy policy</Link>.
        </li>
        <li>
          <strong>Labels and settings.</strong> When a platform requires a setting or label, such as who can see a post
          or a disclosure for paid partnerships, promotional content or AI-generated content, we set it as it applies to
          the post.
        </li>
        <li>
          <strong>You can revoke access at any time.</strong> On TikTok, go to Settings and privacy → Security → Manage
          app permissions and remove MOOWO Studio. You can also email <Mail /> and we’ll disconnect the account. Posts
          already published stay on the platform until they’re deleted there.
        </li>
      </ul>

      <h2>Platforms</h2>
      <p>
        TikTok, Instagram, Facebook, YouTube and other platforms are run by other companies and have their own terms and
        policies, which apply to your accounts and posts. A platform decides whether to accept a post, who can see it
        and how many posts an account can make. We aren’t responsible for what a platform decides.
      </p>

      <h2>Our assistant, Mia</h2>
      <p>
        Mia is an AI assistant and can make mistakes. For anything important, confirm with our team. Texts from Mia
        follow our <Link to="/terms">SMS terms</Link>.
      </p>

      <h2>Using this website</h2>
      <p>
        Use the website and our demo line for genuine questions about our services. Don’t try to break, overload or get
        around them, and don’t use them to harass anyone or break the law. The website, MOOWO Studio and the Moowo name
        and logo belong to Moowo Media.
      </p>

      <h2>No guarantees</h2>
      <p>
        We work to get you good results, but we can’t promise outcomes such as views, followers, leads or sales. They
        depend on platforms and audiences we don’t control. The website and our services are provided as they are. To the
        extent the law allows, Moowo Media isn’t liable for indirect or consequential losses, such as lost profits or
        lost business, from using the website, our services or MOOWO Studio. Nothing here limits a liability that the law
        doesn’t allow us to limit.
      </p>

      <h2>Ending our work together</h2>
      <p>
        You or we can end the work as set out in our agreement. You can stop us posting to your accounts at any time by
        revoking access, as described above.
      </p>

      <h2>Changes</h2>
      <p>If we change these terms, we’ll update this page and the date above.</p>

      <h2>Contact</h2>
      <p>
        Moowo Media, <Mail />. See also our <Link to="/privacy">privacy policy</Link> and{" "}
        <Link to="/terms">SMS terms</Link>.
      </p>
    </LegalPage>
  );
}

export function SmsTerms() {
  return (
    <LegalPage
      eyebrow="SMS terms"
      title="Texting with Mia."
      intro={`The terms for text messages from Moowo Media’s demo line, ${PHONE}.`}
    >
      <h2>The program</h2>
      <p>
        Moowo Media texts are conversational messages from Mia, our AI assistant: answers to your questions about our
        services, information you ask for (such as our team’s email or a recap of your request), a business demo if you
        ask for one, and a link to book a call with our team. During a demo, the demo assistant can text you sample
        follow-ups, such as a booking confirmation or a test payment link. They’re marked as a Moowo demo: nothing is
        really booked, and test payment links can’t charge you. We don’t send marketing campaigns.
      </p>

      <h2>How you opt in</h2>
      <ul>
        <li>By texting {PHONE} first, or</li>
        <li>
          By saying yes on a call when Mia asks whether she can text you. She reads the{" "}
          <Link to="/sms-consent">consent script</Link> first and only texts the number you’re calling from.
        </li>
      </ul>
      <p>Consent to texts is not a condition of buying anything.</p>

      <h2>Message frequency</h2>
      <p>
        Message frequency varies. On a call, Moowo Media sends up to five texts related to your request, including up to
        two sample texts from a business demo. By text, Mia and the demo assistant reply to the messages you send.
      </p>

      <h2>Costs</h2>
      <p>Message and data rates may apply, depending on your mobile plan.</p>

      <h2>Help and opting out</h2>
      <ul>
        <li>Reply HELP for help, or contact us at <Mail /> or {PHONE}.</li>
        <li>Reply STOP to opt out. You’ll get one confirmation text and no further messages.</li>
        <li>Reply START to opt back in.</li>
      </ul>

      <h2>Coverage</h2>
      <p>
        We text US and Canadian mobile numbers. Carriers are not liable for delayed or undelivered messages.
      </p>

      <h2>About Mia</h2>
      <p>
        Mia is an AI assistant and can make mistakes. For anything important, confirm with our team. Mia doesn’t give
        medical, legal or financial advice.
      </p>

      <h2>Privacy</h2>
      <p>
        See our <Link to="/privacy">privacy policy</Link>. No mobile information will be shared with third parties or
        affiliates for marketing or promotional purposes.
      </p>
    </LegalPage>
  );
}

export function SmsConsent() {
  return (
    <LegalPage
      eyebrow="SMS consent on calls"
      title="How Mia asks before texting."
      intro={`When you call Moowo Media at ${PHONE}, Mia, our AI assistant, never texts you unless you say yes on the call. This is what she says, every time, before the first text.`}
    >
      <h2>What callers are told</h2>
      <ul>
        <li>Who is texting (Moowo Media) and what the texts are about (your request)</li>
        <li>How many texts to expect (up to five on that call)</li>
        <li>“Message and data rates may apply”</li>
        <li>Reply HELP for help, and STOP to opt out at any time</li>
        <li>
          Where to find our <Link to="/terms">terms</Link> and <Link to="/privacy">privacy policy</Link>
        </li>
        <li>A clear yes-or-no question, and a confirmation after a yes</li>
      </ul>

      <h2>Script</h2>
      <div className="consent-script">
        <blockquote>
          <cite>Mia</cite>“{CONSENT_SCRIPT}”
        </blockquote>
        <blockquote className="consent-caller">
          <cite>Caller</cite>“Yes.”
        </blockquote>
        <blockquote>
          <cite>Mia</cite>“Great, sending it now.”
        </blockquote>
        <blockquote className="consent-text">
          <cite>First text, from {PHONE}</cite>
          “Moowo Media: Here’s our team’s email, {EMAIL} – Mia, Moowo. Msg &amp; data rates may apply. Reply HELP for
          help, STOP to opt out.”
        </blockquote>
      </div>

      <h2>If the caller says no</h2>
      <p>
        If the caller says no, hesitates or doesn’t answer, Mia doesn’t text. She gives our email address out loud
        instead. Texts only go to the number the caller is calling from, and never to a hidden number.
      </p>

      <h2>Other ways to opt in</h2>
      <p>
        You can also start a conversation by texting {PHONE}. Either way, reply STOP at any time to stop all texts. See
        the full <Link to="/terms">SMS terms</Link>.
      </p>
    </LegalPage>
  );
}
