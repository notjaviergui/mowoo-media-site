import React, { useId, useImperativeHandle, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { projectFor } from "../../data/caseStudies.mjs";
import MetricTile from "./MetricTile";

export function CaseHeroImage({ study }) {
  const project = projectFor(study);
  const { fit, position, background } = study.card;
  return (
    <div className={`case-face case-fit-${fit}`} style={{ "--case-bg": background }}>
      <div className="case-face-media">
        <img src={project.image} alt={project.alt} style={{ objectPosition: position }} />
      </div>
      <div className="case-face-shade" aria-hidden="true" />
      <div className="case-face-metrics">
        {study.highlights.map(highlight => <MetricTile key={highlight.label} {...highlight} />)}
      </div>
    </div>
  );
}

const ease = [.22, 1, .36, 1];

const CaseCard = React.forwardRef(function CaseCard({ study, index }, ref) {
  const [open, setOpen] = useState(false);
  const toggle = useRef(null);
  const card = useRef(null);
  useImperativeHandle(ref, () => card.current, []);
  const { scrollYProgress } = useScroll({ target: card, offset: ["start end", "end start"] });
  const scale = useTransform(scrollYProgress, [0, .54, 1], [1.09, 1, 1.035]);
  const lift = useTransform(scrollYProgress, [0, .24, .38], [28, 8, 0]);
  const tilt = useTransform(scrollYProgress, [0, .38], [index % 2 ? 2 : -2, 0]);
  const id = useId();
  const reduced = useReducedMotion();
  const project = projectFor(study);
  const { fit, background, position } = study.card;

  return (
    <motion.article
      ref={card}
      layout={reduced ? false : "position"}
      className={`case-card case-art-${fit}`}
      style={{ "--art": background }}
      aria-labelledby={id}
      initial={reduced ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0, transition: { duration: .65, delay: (index % 2) * .07, ease } }}
      viewport={{ once: true, amount: .1 }}
      exit={reduced ? undefined : { opacity: 0, transition: { duration: .18 } }}
      transition={{ layout: { duration: .5, ease } }}
      onKeyDown={event => {
        if (open && event.key === "Escape") {
          setOpen(false);
          toggle.current.focus();
        }
      }}
    >
      <div className="case-art">
        <motion.img src={project.image} alt={project.alt} loading="lazy" style={{ scale: reduced ? 1 : scale, objectPosition: study.card.previewPosition || position }} />
      </div>
      <motion.div className="case-panel" style={reduced ? {} : { y: lift, rotate: tilt }}>
        <h3>
          <button ref={toggle} type="button" aria-expanded={open} aria-controls={id + "-details"} onClick={() => setOpen(!open)}>
            <span>
              <small>{project.category}</small>
              <span id={id}>{study.client}</span>
            </span>
            <span className="case-plus" aria-hidden="true" />
          </button>
        </h3>
        <div className="case-details" id={id + "-details"} aria-hidden={!open}>
          <div>
            <p>{study.summary}</p>
            <Link to={`/work/${study.slug}`} tabIndex={open ? 0 : -1}>
              View case study<span className="sr-only"> for {study.client}</span>
              <span aria-hidden="true">↗︎</span>
            </Link>
          </div>
        </div>
      </motion.div>
    </motion.article>
  );
});

export default CaseCard;
