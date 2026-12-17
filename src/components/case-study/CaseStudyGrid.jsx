import React, { useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { caseStudies, projectFor } from "../../data/caseStudies.mjs";
import { RevealHeading, RevealText } from "../Reveal";
import CaseCard from "./CaseCard";

const curl = "M406 18 C308 16 136 88 182 137 C229 187 313 60 200 65 C104 69 64 139 38 185";

export default function CaseStudyGrid() {
  const head = useRef(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: head, offset: ["start 96%", "end 54%"] });
  const stroke = useTransform(scrollYProgress, [.24, .88], [0, 1]);
  const tip = useTransform(scrollYProgress, [.85, 1], [0, 1]);
  const [filter, setFilter] = useState("All work");
  const filters = ["All work", ...new Set(caseStudies.map(study => projectFor(study).category))];
  const shown = caseStudies.filter(study => filter === "All work" || projectFor(study).category === filter);

  return (
    <section id="case-studies" className="case-studies section-shell" aria-labelledby="case-studies-heading">
      <div ref={head} className="case-studies-head">
        <div>
          <RevealText className="eyebrow">Case studies</RevealText>
          <RevealHeading progress={scrollYProgress} range={[0, .55]} id="case-studies-heading" lines={["Selected work,", "*client by client.*"]} />
        </div>
        <svg aria-hidden="true" className="case-curl" viewBox="0 0 430 220">
          <path className="case-track" d={curl} />
          <motion.path d={curl} style={{ pathLength: reduced ? 1 : stroke }} />
          <motion.path d="M25 123 Q29 171 38 185 L99 165" style={{ pathLength: reduced ? 1 : tip }} />
        </svg>
      </div>
      <div className="filter-row case-studies-filters" role="group" aria-label="Filter case studies">
        {filters.map(label => <button key={label} type="button" aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}</button>)}
      </div>
      <div className="case-studies-grid">
        <AnimatePresence mode="popLayout">
          {shown.map((study, index) => <CaseCard key={study.slug} study={study} index={index} />)}
        </AnimatePresence>
      </div>
    </section>
  );
}
