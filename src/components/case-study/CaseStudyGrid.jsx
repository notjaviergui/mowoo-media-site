import React, { useState } from "react";
import { AnimatePresence } from "framer-motion";
import { caseStudies, projectFor } from "../../data/caseStudies.mjs";
import { RevealHeading, RevealText } from "../Reveal";
import CaseCard from "./CaseCard";
import useCanHover from "./useCanHover";

// Our Work: one flip card per client, after the showreel.
export default function CaseStudyGrid() {
  const [filter, setFilter] = useState("All work");
  const canHover = useCanHover();
  const filters = ["All work", ...new Set(caseStudies.map(study => projectFor(study).category))];
  const shown = caseStudies.filter(study => filter === "All work" || projectFor(study).category === filter);

  return (
    <section id="case-studies" className="case-studies section-shell" aria-labelledby="case-studies-heading">
      <div className="case-studies-head">
        <div>
          <RevealText className="eyebrow">Case studies</RevealText>
          <RevealHeading id="case-studies-heading" lines={["Real results,", "*client by client.*"]} />
        </div>
        <RevealText className="case-studies-hint" delay={.2}>
          {canHover ? "Hover a card to see what we did, then open the full story." : "Keep scrolling and each card turns over to show what we did. Tap one to turn it yourself."}
        </RevealText>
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
