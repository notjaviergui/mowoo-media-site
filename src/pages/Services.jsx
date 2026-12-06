import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { animate, motion, useInView, useReducedMotion, useScroll, useTransform } from "framer-motion";
import ServicesFilm from "../components/services/ServicesFilm";
import AgentDemo from "../components/AgentDemo";
import CTA from "../components/CTA";
import { RevealHeading, RevealText } from "../components/Reveal";
import "@fontsource/inter/latin-800.css";
import "../services.css";

const ease = [0.22, 1, 0.36, 1];
const film = (n) => `${import.meta.env.BASE_URL}services-film/f${String(n).padStart(3, "0")}.jpg`;
// Sample ad creatives (made with Higgsfield) for the ad fan, in fan order: left, front, right.
const sampleAds = [
  { image: "ad-01.jpg", label: "New arrivals", cta: "Shop now" },
  { image: "ad-02.jpg", label: "Book a stay", cta: "Book now" },
  { image: "ad-03.jpg", label: "Free quote", cta: "Contact us" },
];
const adImage = (name) => `${import.meta.env.BASE_URL}services-ads/${name}`;

const overview = [
  { href: "#content", title: "Video content", text: "Cinematic brand films, photography and scripted social videos.", price: "From $5,000 / month", lead: true },
  { href: "#automation", title: "Automations", text: "Lead capture, CRM records, replies and team alerts that run on their own.", price: "Price on request" },
  { href: "#ads", title: "Ad management", text: "Campaign setup, creative adaptation, tracking and optimization.", price: "Price on request" },
];

const packages = [
  {
    name: "Brand Studio",
    price: "$5,000 / month",
    lead: true,
    fit: "For products, spaces and experiences that need cinematic video and photography.",
    items: [
      ["6 cinematic videos", "15 to 30 seconds each"],
      ["25 edited photographs", "retouched and ready to use"],
      ["1 local filming session", "up to 6 hours, including setup"],
      ["Creative direction and shot list", "one review and one revision round per batch"],
    ],
  },
  {
    name: "Content Engine",
    price: "Price on request",
    fit: "For businesses that want scripted social videos every month and post them themselves.",
    items: [
      ["20 scripted videos", "20 to 60 seconds each"],
      ["2 local filming sessions", "up to 3 hours each"],
      ["Scripts and finished edits", "hooks, captions, sound and standard graphics"],
      ["Content calendar", "plus a monthly creative report"],
    ],
  },
  {
    name: "Growth Partnership",
    price: "Price on request",
    fit: "Production plus Instagram and Facebook publishing and a lead workflow.",
    items: [
      ["Everything in Content Engine", "20 videos and 6 hours of filming"],
      ["Instagram and Facebook publishing", "20 posts adapted for both channels"],
      ["One lead follow-up workflow", "with a weekly check-in"],
      ["Community triage", "up to 5 hours a month"],
    ],
  },
];

const included = [
  ["Planning", "We agree the creative direction and approve concepts before production."],
  ["Production", "One operator with camera, lenses, lighting and audio."],
  ["Finished assets", "Editing and one consolidated revision round per batch."],
  ["Your part", "One decision-maker, timely approvals, location access and agreed talent."],
];

const steps = [
  ["Capture", "One website form for one offer."],
  ["Record", "Create or update the contact in your CRM."],
  ["Respond", "Send an approved confirmation email."],
  ["Notify", "Alert your team to follow up."],
];

const adWork = [
  ["Campaign setup", "Audiences, budgets and structure built around one business goal."],
  ["Creative adaptation", "Your videos and photos cut and sized for each placement."],
  ["Tracking and optimization", "Conversion tracking set up, then regular reviews to shift spend to what works."],
];

const addOns = [
  ["Creator partnerships", "Creators with 50K to 500K followers, selected, briefed and coordinated.", "By creator, content and usage rights"],
  ["Extra production", "Additional shoot days, specialist crew or talent, studios and locations.", "By crew, shoot time and travel"],
  ["More channels", "Social channels beyond Instagram and Facebook, landing pages, email and SMS.", "By setup and ongoing support"],
];

const months = [
  ["Month 01", ["Agree the audience and creative direction.", "Approve concepts and schedule filming.", "Create and deliver the first batch."]],
  ["Month 02", ["Review feedback and early results.", "Adjust the next content plan.", "Film and deliver the next batch."]],
];

function Rise({ as = "div", delay = 0, className, children, ...rest }) {
  const reduced = useReducedMotion();
  const Tag = motion[as];
  if (reduced) return <Tag className={className} {...rest}>{children}</Tag>;
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y: 48, filter: "blur(8px)" }}
      whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 1.1, delay, ease }}
      {...rest}
    >
      {children}
    </Tag>
  );
}

function CountUp({ to }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduced = useReducedMotion();
  const [value, setValue] = useState(to);
  useEffect(() => {
    if (!inView || reduced) return undefined;
    const controls = animate(0, to, { duration: 1.6, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => setValue(Math.round(v)) });
    return () => controls.stop();
  }, [inView, reduced, to]);
  return <span ref={ref}>{value.toLocaleString("en-US")}</span>;
}

function Overview() {
  return (
    <section className="svc-overview" id="svc-overview">
      <div className="section-shell">
        <RevealHeading lines={["Three services.", "One *direction.*"]} />
        <RevealText className="svc-lede">
          We plan, film and edit your content, build the systems that answer new leads, and run the ads that put it in front of buyers.
        </RevealText>
        <div className="svc-rows">
          {overview.map((row, i) => (
            <Rise as="a" key={row.title} href={row.href} className="svc-row" delay={i * 0.08}>
              <h3>{row.title}</h3>
              <p>{row.text}</p>
              <span className={`svc-tag ${row.lead ? "is-lime" : ""}`}>{row.price}</span>
            </Rise>
          ))}
        </div>
      </div>
    </section>
  );
}

function FilmStrip() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const x = useTransform(scrollYProgress, [0, 1], ["6vw", "-26vw"]);
  return (
    <div ref={ref} className="svc-strip-wrap" aria-hidden="true">
      <motion.div className="svc-strip" style={{ x }}>
        {[10, 40, 70, 95, 115, 25].map((n) => (
          <figure key={n}><img src={film(n)} alt="" loading="lazy" /></figure>
        ))}
      </motion.div>
    </div>
  );
}

function VideoContent() {
  return (
    <section className="svc-video" id="content">
      <div className="section-shell svc-video-grid">
        <div className="svc-pin">
          <p className="eyebrow">Video content</p>
          <RevealHeading lines={["Content that looks", "like your brand.", "Every month."]} />
          <p className="svc-price" aria-label="5,000 dollars"><small>$</small><CountUp to={5000} /></p>
          <p className="svc-per">per month, starting price</p>
          <RevealText className="svc-fine">
            Brand Studio starts at $5,000 a month. Larger packages are scoped on a call. All packages start with a two-month minimum, billed monthly in advance in USD.
          </RevealText>
          <Link className="button button-dark" to="/book-demo">Book a call <span aria-hidden="true">↗︎</span></Link>
        </div>
        <div className="svc-packages">
          {packages.map((pkg) => (
            <Rise as="article" key={pkg.name} className={`svc-package ${pkg.lead ? "is-lead" : ""}`}>
              <header>
                <h3>{pkg.name}</h3>
                <span className={`svc-tag ${pkg.lead ? "is-lime" : ""}`}>{pkg.price}</span>
              </header>
              <p className="svc-fit">{pkg.fit}</p>
              <ul>
                {pkg.items.map(([title, detail]) => (
                  <li key={title}><b>{title}</b> <span>{detail}</span></li>
                ))}
              </ul>
            </Rise>
          ))}
        </div>
      </div>
      <FilmStrip />
      <div className="section-shell svc-included">
        {included.map(([title, text], i) => (
          <Rise key={title} delay={i * 0.08}>
            <h3>{title}</h3>
            <p>{text}</p>
          </Rise>
        ))}
      </div>
    </section>
  );
}

function Automations() {
  const flow = useRef(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: flow, offset: ["start 85%", "end 45%"] });
  const fill = useTransform(scrollYProgress, (v) => (reduced ? 1 : v));
  const [lit, setLit] = useState(reduced ? steps.length : 0);
  useEffect(() => fill.on("change", (v) => setLit(Math.floor(v * 3.001) + (v > 0.02 ? 1 : 0))), [fill]);
  return (
    <section className="svc-auto" id="automation">
      <div className="section-shell">
        <p className="eyebrow">Automations</p>
        <RevealHeading lines={["No inquiry", "left *waiting.*"]} />
        <RevealText className="svc-lede">
          A simple path for every new lead. It is captured, logged and answered within minutes, and your team knows who to call.
        </RevealText>
        <div ref={flow} className="svc-flow">
          <motion.div className="svc-track" style={{ "--fill": fill }} aria-hidden="true"><i /><b /></motion.div>
          {steps.map(([title, text], i) => (
            <div key={title} className={`svc-step ${i < lit ? "is-lit" : ""}`}>
              <span className="svc-dot">{i + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
        <Rise className="svc-note">
          <p>Built on HubSpot and Zapier, with setup and monthly maintenance hours. Included in Growth Partnership or scoped on its own, along with email, SMS and landing pages. Software is billed separately.</p>
          <span className="svc-tag">Price on request</span>
        </Rise>
      </div>
    </section>
  );
}

function AdCard({ index, progress, image, cta, label }) {
  const d = index - 1;
  const x = useTransform(progress, (k) => `${d * k * 62}%`);
  const y = useTransform(progress, (k) => `${Math.abs(d) * k * 8}%`);
  const rotate = useTransform(progress, (k) => d * k * 9);
  const scale = useTransform(progress, (k) => (index === 1 ? 1 : 0.92 + (1 - k) * 0.04));
  return (
    <motion.div className="svc-ad" style={{ x, y, rotate, scale, zIndex: index === 1 ? 3 : 1 }}>
      <div className="svc-ad-head"><i>M</i><div>Your brand<small>Sponsored</small></div></div>
      <img src={adImage(image)} alt="" width="640" height="640" loading="lazy" decoding="async" />
      <div className="svc-ad-foot">{label}<span>{cta}</span></div>
    </motion.div>
  );
}

function Ads() {
  const fan = useRef(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: fan, offset: ["start 90%", "center 45%"] });
  const spread = useTransform(scrollYProgress, (v) => (reduced ? 1 : 1 - Math.pow(1 - v, 3)));
  return (
    <section className="svc-ads" id="ads">
      <div className="section-shell svc-ads-grid">
        <div>
          <p className="eyebrow">Ad management</p>
          <RevealHeading lines={["Ads that start", "with good *creative.*"]} />
          <RevealText className="svc-lede">We turn your monthly content into paid campaigns, then watch the numbers and adjust.</RevealText>
          <div className="svc-ad-list">
            {adWork.map(([title, text], i) => (
              <Rise key={title} delay={i * 0.08}><b>{title}</b><span>{text}</span></Rise>
            ))}
          </div>
          <RevealText className="svc-fine">Priced by campaign scope, on request. Ad spend is billed separately.</RevealText>
        </div>
        <div ref={fan} className="svc-fan" aria-hidden="true">
          {sampleAds.map((ad, i) => <AdCard key={ad.image} index={i} progress={spread} {...ad} />)}
        </div>
      </div>
    </section>
  );
}

function More() {
  return (
    <section className="svc-more">
      <div className="section-shell">
        <RevealHeading lines={["Need more?", "Add it on."]} />
        <RevealText className="svc-lede">Each add-on gets its own quote. You approve the scope and price before any work starts.</RevealText>
        <div className="svc-addons">
          {addOns.map(([title, text, basis], i) => (
            <Rise key={title} className="svc-addon" delay={i * 0.08}>
              <h3>{title}</h3>
              <p>{text}</p>
              <small>{basis}</small>
            </Rise>
          ))}
        </div>
        <div className="svc-months-head">
          <RevealHeading lines={["How the first", "two months go."]} />
        </div>
        <div className="svc-months">
          {months.map(([title, list], i) => (
            <Rise key={title} className="svc-month" delay={i * 0.08}>
              <h3>{title}</h3>
              <ul>{list.map((item) => <li key={item}>{item}</li>)}</ul>
            </Rise>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Services() {
  return (
    <div className="svc-page">
      <ServicesFilm />
      <Overview />
      <VideoContent />
      <Automations />
      <div className="svc-agent"><AgentDemo /></div>
      <Ads />
      <More />
      <CTA />
    </div>
  );
}
