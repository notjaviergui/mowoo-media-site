import React, { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { projectFor } from "../../data/caseStudies.mjs";
import MetricTile from "./MetricTile";
import useCanHover from "./useCanHover";

// The front of a case study card: the client image, name and two result tiles.
// Also used, without the name, as the framed image on the case study page.
// `turning` settles the tiles' count-up so the numbers hold still while the card turns.
export function CaseCardFront({ study, headingId, showTitle = true, eager = false, turning = false }) {
  const project = projectFor(study);
  const { fit, position, background } = study.card;
  return (
    <div className={`case-face case-face-front case-fit-${fit}`} style={background ? { "--case-bg": background } : undefined}>
      <div className="case-face-media">
        <img src={project.image} alt={project.alt} loading={eager ? "eager" : "lazy"} style={position ? { objectPosition: position } : undefined} />
      </div>
      <div className="case-face-shade" aria-hidden="true" />
      {showTitle && (
        <div className="case-face-top">
          <h3 id={headingId}>{study.client}</h3>
          <span>{project.category}</span>
        </div>
      )}
      {showTitle && (
        <svg className="case-face-turn" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
          <polyline points="19.5 3.5 19.5 8 15 8" />
        </svg>
      )}
      <div className="case-face-metrics">
        {study.highlights.map(highlight => <MetricTile key={highlight.label} {...highlight} settle={turning} />)}
      </div>
    </div>
  );
}

// How the card turns: an ease-in-out curve (slow start, slow landing), dipping slightly
// mid-turn like a card lifted off a table.
const ease = [.22, 1, .36, 1];
const easeInOut = [.65, 0, .35, 1];
const turnTransition = {
  rotateY: { duration: .85, ease: easeInOut },
  scale: { duration: .85, times: [0, .5, 1], ease: easeInOut },
};
const turn = {
  front: { rotateY: 0, scale: [null, .94, 1], transition: turnTransition },
  back: { rotateY: 180, scale: [null, .94, 1], transition: turnTransition },
  still: { rotateY: 0, scale: 1 },
};

// A 9:16 card that turns over to show what we did. With a mouse it turns on hover
// (and when keyboard focus reaches its link); on touch it turns once the card's own
// middle scrolls past the middle of the screen, so on a phone the whole front, results
// included, is on screen while it turns. A tap turns it by hand.
const CaseCard = React.forwardRef(function CaseCard({ study, index }, forwardedRef) {
  const ref = useRef(null);
  const middle = useRef(null);
  const setRefs = node => {
    ref.current = node;
    if (typeof forwardedRef === "function") forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  };
  const headingId = useId();
  const reduced = useReducedMotion();
  const canHover = useCanHover();
  // "In view" here means anywhere from one screen above the top down to the middle line.
  const passedMiddle = useInView(middle, { margin: "100% 0px -50% 0px" });
  const [manual, setManual] = useState(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => setManual(null), [passedMiddle]);
  const flipped = canHover ? hovered || focused : manual ?? passedMiddle;
  const project = projectFor(study);

  return (
    <motion.article
      ref={setRefs}
      layout={!reduced}
      className={`case-card ${flipped ? "is-flipped" : ""}`}
      aria-labelledby={headingId}
      initial={reduced ? false : { opacity: 0, y: 32 }}
      whileInView={{ opacity: 1, y: 0, transition: { duration: .65, delay: (index % 4) * .08, ease } }}
      viewport={{ once: true, amount: .15 }}
      whileHover={canHover && !reduced ? { y: -8 } : undefined}
      exit={reduced ? undefined : { opacity: 0, scale: .94, transition: { duration: .25, ease } }}
      transition={{ duration: .45, ease, layout: { type: "spring", stiffness: 260, damping: 32 } }}
      onPointerEnter={canHover ? () => setHovered(true) : undefined}
      onPointerLeave={canHover ? () => setHovered(false) : undefined}
      onFocus={() => setFocused(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
      onClick={canHover ? undefined : () => setManual(!flipped)}
    >
      <span ref={middle} className="case-card-middle" aria-hidden="true" />
      <motion.div className="case-card-inner" variants={turn} initial={false} animate={reduced ? "still" : flipped ? "back" : "front"}>
        <CaseCardFront study={study} headingId={headingId} turning={flipped} />
        <div className="case-face case-face-back">
          <p className="case-back-meta"><span>{project.category}</span><span>{study.period}</span></p>
          <p className="case-back-title" aria-hidden="true">{study.client}</p>
          <p className="case-back-summary">{study.summary}</p>
          <p className="case-back-label">What we did</p>
          <ul className="case-back-list">
            {study.whatWeDid.map(item => <li key={item}>{item}</li>)}
          </ul>
          <Link className="case-back-link" to={`/work/${study.slug}`} onClick={event => event.stopPropagation()}>
            <span>Read the case study<span className="sr-only"> for {study.client}</span></span>
            <span className="case-back-arrow" aria-hidden="true">↗︎</span>
          </Link>
        </div>
      </motion.div>
    </motion.article>
  );
});

export default CaseCard;
