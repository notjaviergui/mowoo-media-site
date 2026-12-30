import React from "react";
import { Link } from "react-router-dom";

const UPDATED = "December 6, 2026";
const PRIVACY_UPDATED = "December 30, 2026";
const PHONE = "(786) 463-0490";
const EMAIL = "hello@moowomedia.com";

// Must match TEXT_CONSENT_SCRIPT in server/agent/prompt.js, which Mia reads on calls.
const CONSENT_SCRIPT =
  "I can text that to the number you're calling from. That would be up to five texts from Moowo Media about your request, like sample texts from your business demo, our contact details or a link to book a call. Message and data rates may apply. Reply HELP for help, or STOP to opt out at any time. Our terms and privacy policy are at moowomedia.com/terms and moowomedia.com/privacy. Would you like me to text you, yes or no?";

function LegalPage({ eyebrow, title, intro, updated = UPDATED, children }) {
  return (
    <>
      <section className="page-intro section-shell">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{intro}</p>
      </section>
      <article className="legal-doc section-shell">
        <p className="legal-updated">Last updated {updated}</p>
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
      updated={PRIVACY_UPDATED}
      title="Your information, plainly."
      intro="What Moowo Media collects through this website, our forms, our AI assistant Mia by phone and text, and the social accounts you connect so we can post for you, and what we do with it."
    >
      <h2>Who we are</h2>
      <p>
        Moowo Media (“Moowo”, “we”) is a content, account-management and AI-automation agency. This policy covers
        moowomedia.com and our demo line, {PHONE}, where Mia, our AI assistant, answers calls and texts. Questions:{" "}
        <Mail />.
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
      </ul>
      <p>This website does not use advertising or analytics cookies.</p>

      <h2>How we use it</h2>
      <p>
        To answer your questions, run the demos you ask for, send the texts you agree to, arrange calls you request,
        reply to your messages, and keep our services working and secure. We don’t sell your personal information.
      </p>

      <h2>Connected social accounts</h2>
      <p>
        If you’re a client, we may send you a private link to connect your Instagram, TikTok, YouTube or X
        account to MOOWO Studio, our publishing app. You sign in on the platform’s own page, so we never see your password.
      </p>
      <ul>
        <li>
          <strong>What we receive:</strong> your account’s ID and username or name, the permissions you gave, and the
          access keys (tokens) that let us post. For Instagram you sign in with Facebook, and we look at the list of
          Pages you choose to find the Instagram account linked to them.
        </li>
        <li>
          <strong>What we do with it:</strong> publish the videos you’ve approved to your account and show which account
          is connected. We don’t sell this information, use it for advertising or share it with others.
        </li>
        <li>
          <strong>Where it’s kept:</strong> our server holds the tokens only until MOOWO Studio collects them, then
          deletes them. After that they’re kept in the secure keychain of our own computer. A connect link and the
          account names on it expire after 14 days. Our server logs note the platform and account name.
        </li>
        <li>
          <strong>Removing it:</strong> see <Link to="/data-deletion">how to delete your data</Link>.
        </li>
      </ul>
      <p>
        Posting to YouTube uses YouTube API Services, so the{" "}
        <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a> and the{" "}
        <a href="https://policies.google.com/privacy">Google Privacy Policy</a> also apply. Our use of information
        received from Google APIs follows the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">
          Google API Services User Data Policy
        </a>
        , including its Limited Use requirements.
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
        <li>Render hosts the server that runs Mia and our connect links, including its logs.</li>
        <li>Meta (Instagram and Facebook), TikTok, Google (YouTube) and X receive the videos we publish for you.</li>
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
      </ul>

      <h2>Your choices</h2>
      <p>
        Reply STOP to any text to stop receiving them, and START to resume. To ask what we hold about you, or to have it
        corrected or deleted, email <Mail />. We may keep consent records after a deletion request, since they show
        what you agreed to.
      </p>

      <h2>Children</h2>
      <p>Our services are for businesses and aren’t directed to children under 13.</p>

      <h2>Changes</h2>
      <p>If we change this policy, we’ll update this page and the date above.</p>
    </LegalPage>
  );
}

export function DataDeletion() {
  return (
    <LegalPage
      eyebrow="Data deletion"
      title="Delete your data."
      intro="How to disconnect your social accounts from MOOWO Studio and have what we hold about you deleted."
      updated={PRIVACY_UPDATED}
    >
      <h2>1. Remove our access</h2>
      <p>This stops MOOWO Studio from posting to your account straight away.</p>
      <ul>
        <li>
          <strong>Instagram and Facebook:</strong> in Facebook, open Settings, then Business integrations, and remove
          Moowo Studio.
        </li>
        <li>
          <strong>TikTok:</strong> in the app, open Settings and privacy, then Security and permissions, then Apps and
          services permissions, and remove Moowo Studio.
        </li>
        <li>
          <strong>YouTube:</strong> open your{" "}
          <a href="https://myaccount.google.com/connections">Google Account connections</a> and remove Moowo Studio.
        </li>
        <li>
          <strong>X:</strong> open Settings and privacy, then Security and account access, then Apps and sessions, then
          Connected apps, and remove Moowo Studio.
        </li>
      </ul>

      <h2>2. Ask us to delete it</h2>
      <p>
        Email <Mail /> with the subject “Delete my data” and the name of the account you connected. Within 30 days we’ll
        delete its tokens and account details from our systems, and reply to confirm. Videos already posted stay on your
        account until you delete them there.
      </p>
      <p>
        See our <Link to="/privacy">privacy policy</Link> for what we keep and why.
      </p>
    </LegalPage>
  );
}

// The app's public home page: Google's sign-in review needs one that says what the app does with account access.
export function Studio() {
  return (
    <LegalPage
      eyebrow="MOOWO Studio"
      updated="December 30, 2026"
      title="Approved videos, posted for you."
      intro="MOOWO Studio is the app Moowo Media uses to plan, review and publish our clients’ videos to their own social accounts."
    >
      <h2>What it does</h2>
      <p>
        Our team makes your videos, you approve them, and MOOWO Studio posts them to the Instagram, TikTok, YouTube and X
        accounts you connect, at the time we agreed.
      </p>

      <h2>Connecting your account</h2>
      <p>
        We send you a private link. You sign in on the platform’s own page, so we never see your password, and you choose
        whether to allow access.
      </p>

      <h2>What we do with YouTube access</h2>
      <ul>
        <li>
          <strong>See your YouTube account:</strong> we read your channel’s name and ID, to show which channel is
          connected and make sure videos go to the right one.
        </li>
        <li>
          <strong>Manage your YouTube videos:</strong> we use this only to upload the videos you’ve approved, with their
          titles, descriptions, visibility and publish time. We don’t edit or delete your existing videos.
        </li>
      </ul>

      <h2>Your information</h2>
      <p>
        Our <Link to="/privacy">privacy policy</Link> says what we keep and why. You can remove our access and{" "}
        <Link to="/data-deletion">delete your data</Link> at any time. Questions: <Mail />.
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
