import React, { useRef } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { caseStudies, findCaseStudy, projectFor } from "../data/caseStudies.mjs";
import { CaseHeroImage } from "../components/case-study/CaseCard";
import MetricTile from "../components/case-study/MetricTile";
import CountUp from "../components/case-study/CountUp";
import CaseChart from "../components/case-study/CaseChart";
import { RevealText } from "../components/Reveal";
import CTA from "../components/CTA";

const ease = [.22, 1, .36, 1];

function Rise({ children, className, delay = 0, as = "div" }) {
  const reduced = useReducedMotion();
  const Tag = motion[as];
  return (
    <Tag className={className} initial={reduced ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .2 }} transition={{ duration: .7, delay, ease }}>
      {children}
    </Tag>
  );
}

// Each segment starts where the preceding one ends, even when copy wraps.
function StoryChapter({ heading, index, last, children }) {
  const row = useRef(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: row, offset: ["start 68%", "end 68%"] });
  const { scrollYProgress: arrival } = useScroll({ target: row, offset: ["start 95%", "start 54%"] });
  const direction = index % 2 ? 1 : -1;
  const rotate = useTransform(arrival, [0, .7, 1], [direction * 22, -direction * 7, direction * 4]);
  const scale = useTransform(arrival, [0, .72, 1], [.68, 1.08, 1]);
  const x = useTransform(arrival, [0, .85], [-16, 0]);
  const y = useTransform(arrival, [.1, 1], [24, 0]);
  // Clip a solid stroke so its width stays constant across different row heights.
  const clipPath = useTransform(scrollYProgress, [0, 1], ["inset(0 0 100% 0)", "inset(0 0 0% 0)"]);
  const curve = last ? "M50 0 V100" : "M50 0 C50 34 4 49 26 65 S50 85 50 100";

  return (
    <div ref={row} className="cs-story-row">
      <div className="cs-rail" aria-hidden="true">
        <div className="cs-wire" style={{ transform: `scaleX(${direction})` }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <path d={curve} className="case-track" />
          </svg>
          <motion.svg viewBox="0 0 100 100" preserveAspectRatio="none" style={reduced ? {} : { clipPath }}>
            <path d={curve} />
          </motion.svg>
        </div>
        <motion.span style={reduced ? {} : { rotate, scale }}>0{index + 1}</motion.span>
      </div>
      <motion.h2 style={reduced ? {} : { x }}>{heading}</motion.h2>
      <motion.div style={reduced ? {} : { y }}>{children}</motion.div>
    </div>
  );
}

export default function CaseStudy() {
  const { slug } = useParams();
  const reduced = useReducedMotion();
  const study = findCaseStudy(slug);
  if (!study) return <Navigate to="/pages/clients#case-studies" replace />;
  const project = projectFor(study);
  const next = caseStudies[(caseStudies.indexOf(study) + 1) % caseStudies.length];
  const story = [
    ["The challenge", <p>{study.challenge}</p>],
    ["What we did", <ol className="cs-steps">{study.whatWeDid.map(item => <li key={item}>{item}</li>)}</ol>],
    ["How we did it", <p>{study.approach}</p>],
    ["The results", <p>{study.results}</p>],
  ];

  return (
    <React.Fragment key={study.slug}>
      <section className="cs-hero section-shell" aria-labelledby="cs-title">
        <div className="cs-hero-copy">
          <Link className="cs-back" to="/pages/clients#case-studies"><span aria-hidden="true">←</span> All case studies</Link>
          <p className="cs-topline"><span>Case study / {project.category}</span>{study.period && <span>{study.period}</span>}</p>
          <motion.h1 id="cs-title" className="cs-title" initial={reduced ? false : { opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .9, ease }}>
            {study.client}
          </motion.h1>
          <RevealText className="cs-summary" delay={.25}>{study.summary}</RevealText>
        </div>
        <motion.div className={study.mobileImage ? "cs-hero-card cs-mobile" : "cs-hero-card"} initial={reduced ? false : { opacity: 0, y: 40, rotate: 3 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 1, delay: .15, ease }}>
          {study.mobileImage
            ? <img src={study.mobileImage} alt={`${study.client} mobile homepage`} />
            : <CaseHeroImage study={study} />}
        </motion.div>
      </section>

      {study.highlights && <section className="cs-kpis section-shell" aria-label="Results">
        {study.highlights.map((highlight, index) => (
          <Rise key={highlight.label} delay={index * .08}><MetricTile {...highlight} size="page" /></Rise>
        ))}
        {study.stats.map((stat, index) => (
          <Rise key={stat.label} className="cs-stat" delay={.16 + index * .08}>
            <p><span>{stat.label}</span><CountUp value={stat.value} /><small>{stat.note}</small></p>
          </Rise>
        ))}
      </section>}

      <section className="cs-story section-shell" aria-label="The story">
        {story.map(([heading, body], index) => (
          <StoryChapter key={heading} heading={heading} index={index} last={index === story.length - 1}>
            {body}
          </StoryChapter>
        ))}
      </section>

      {study.mobileImage && (
        <div className="cs-desktop section-shell">
          <Rise><img src={project.image} alt={project.alt} loading="lazy" width="1440" height="960" /></Rise>
        </div>
      )}

      {study.charts && <section className="cs-charts section-shell" aria-labelledby="cs-charts-title">
        <h2 id="cs-charts-title" className="cs-section-title">The numbers, month by month</h2>
        <div className="cs-charts-grid">
          {study.charts.map(chart => <Rise key={chart.title}><CaseChart chart={chart} /></Rise>)}
        </div>
      </section>}

      <section className="cs-deliverables section-shell" aria-labelledby="cs-deliverables-title">
        <h2 id="cs-deliverables-title" className="cs-section-title">What we delivered</h2>
        <ul className="cs-chips">{study.deliverables.map(item => <li key={item}>{item}</li>)}</ul>
        <div className="cs-links">
          {project.ongoing && <Link to="/pages/clients#content-sea">Watch the work <span aria-hidden="true">↗︎</span></Link>}
          {project.website && <a href={project.website} target="_blank" rel="noreferrer">Visit client website <span aria-hidden="true">↗︎</span></a>}
        </div>
      </section>

      <nav className="cs-next section-shell" aria-label="Next case study">
        <Link to={`/work/${next.slug}`}>
          <span>Next case study</span>
          <strong>{next.client} <span aria-hidden="true">↗︎</span></strong>
        </Link>
      </nav>
      <CTA />
    </React.Fragment>
  );
}
