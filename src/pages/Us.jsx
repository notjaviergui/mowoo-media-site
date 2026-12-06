import React from "react";
import EditorialHeading from "../components/EditorialHeading";
import CTA from "../components/CTA";
import ApproachFilm from "../components/approach/ApproachFilm";
import { RevealText } from "../components/Reveal";
const steps = [
  ["Listen first.", "01", "↗︎", "Your business sets the direction.", "We learn what you do, who you want to reach, and what you’re working toward. Your expertise and audience shape the brief.", "A shared brief. Clear priorities."],
  ["Make it matter.", "02", "✳︎", "Turn the plan into something people feel.", "We develop ideas, scripts, and visuals around your brand. From filming to editing, each piece has a purpose. You review the work before it goes live.", "Thoughtful creative. Your approval."],
  ["Learn. Refine.", "03", "↗︎", "The next round starts with what we learn.", "We look at the response, discuss what’s working, and refine the next set of ideas. Purposeful testing helps the work become more useful over time.", "Regular reviews. A stronger next round."],
  ["Keep moving.", "04", "↔︎", "Connect the parts that make work easier.", "We bring content and account management together, adding practical automation where it saves time and supports your team.", "A connected plan. Room to grow."],
];
export default function Us() {
  return <>
    <EditorialHeading eyebrow="The Moowo approach / Built together" lines={["Good chemistry.", "Clear direction."]}>We connect strategy, hands-on creation, and consistent management. A creative partner with a process you can follow.</EditorialHeading>
    <section className="approach-manifesto section-shell"><RevealText as="span" className="approach-manifesto-spark" delay={.15}><span aria-hidden="true">✳︎</span></RevealText><RevealText as="div"><p className="eyebrow">Before the camera. Before the content.</p><h2>Understand the business.<br /><span>Then make the move.</span></h2><p>Your audience, expertise, and goals come first. We set priorities together and build a plan around what your business needs.</p></RevealText></section>
    <ApproachFilm steps={steps} />
    <section className="approach-principles section-shell"><RevealText className="eyebrow">What you can expect</RevealText><RevealText as="div" delay={.1}><h2>On the same page.<br />At every step.</h2><ul><li><span>01</span> Clear priorities and an agreed scope.</li><li><span>02</span> Your review before publishing.</li><li><span>03</span> Honest updates and useful feedback.</li></ul></RevealText></section>
    <CTA />
  </>;
}
