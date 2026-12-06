import React from "react";
import EditorialHeading from "../components/EditorialHeading";
import CTA from "../components/CTA";
import ApproachFilm from "../components/approach/ApproachFilm";
import { RevealText } from "../components/Reveal";
const steps = [
  ["Create content.", "01", "✳︎", "Videos and photos that make people stop scrolling.", "We plan, film and edit videos and photos of your products, your team and your space, ready for social media, ads and your website. Nothing goes live until you say yes.", "Videos and photos, ready to post."],
  ["Find customers.", "02", "↗︎", "Ads that reach the people most likely to buy.", "We turn your videos and photos into ads and show them to the right people, by place, age and interests. Your budget goes to people who are likely to call, book or buy, not to everyone.", "Ads in front of the right people."],
  ["Improve results.", "03", "↗︎", "We see what works, then do more of it.", "We track which posts and ads bring in calls, bookings and sales. We put more behind what works, fix what doesn’t, and tell you what changed in plain words.", "Clear updates. No jargon."],
  ["Automate follow-ups.", "04", "↔︎", "Every new lead gets a reply, even when you’re busy.", "When someone fills in a form or sends a message, they get a quick reply, their details are saved, and your team gets a heads-up to follow up. Set it up once and it runs on its own.", "No lead left waiting."],
];
export default function Us() {
  return <>
    <EditorialHeading eyebrow="Our approach / How we work" lines={["All your", "marketing.", "One team."]}>We make your videos and photos, run your ads and automate your follow-ups, then keep improving what works.</EditorialHeading>
    <section className="approach-manifesto section-shell"><RevealText as="span" className="approach-manifesto-spark" delay={.15}><span aria-hidden="true">✳︎</span></RevealText><RevealText as="div"><p className="eyebrow">Where we start</p><h2>First, we learn<br /><span>your business.</span></h2><p>Who are your customers? What do you sell the most? What would a great month look like? We answer these with you first, then build the plan around them.</p></RevealText></section>
    <ApproachFilm steps={steps} />
    <section className="approach-principles section-shell"><RevealText className="eyebrow">What you can expect</RevealText><RevealText as="div" delay={.1}><h2>No surprises.<br />No jargon.</h2><ul><li><span>01</span> A clear plan and price before we start.</li><li><span>02</span> Nothing goes live without your OK.</li><li><span>03</span> Simple updates on what’s working.</li></ul></RevealText></section>
    <CTA />
  </>;
}
