import React from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { caseStudies, findCaseStudy, projectFor } from "../data/caseStudies.mjs";
import { CaseCardFront } from "../components/case-study/CaseCard";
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

export default function CaseStudy() {
  const { slug } = useParams();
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
          <p className="cs-topline"><span>Case study / {project.category}</span><span>{study.period}</span></p>
          <motion.h1 id="cs-title" className="cs-title" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .9, ease }}>
            {study.client}
          </motion.h1>
          <RevealText className="cs-summary" delay={.25}>{study.summary}</RevealText>
        </div>
        <motion.div className="cs-hero-card" initial={{ opacity: 0, y: 40, rotate: 3 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ duration: 1, delay: .15, ease }}>
          <CaseCardFront study={study} showTitle={false} eager />
        </motion.div>
      </section>

      <section className="cs-kpis section-shell" aria-label="Results">
        {study.highlights.map((highlight, index) => (
          <Rise key={highlight.label} delay={index * .08}><MetricTile {...highlight} size="page" /></Rise>
        ))}
        {study.stats.map((stat, index) => (
          <Rise key={stat.label} className="cs-stat" delay={.16 + index * .08}>
            <p><span>{stat.label}</span><CountUp value={stat.value} /><small>{stat.note}</small></p>
          </Rise>
        ))}
      </section>

      <section className="cs-story section-shell" aria-label="The story">
        {story.map(([heading, body]) => (
          <Rise key={heading} className="cs-story-row">
            <h2>{heading}</h2>
            <div>{body}</div>
          </Rise>
        ))}
      </section>

      <section className="cs-charts section-shell" aria-labelledby="cs-charts-title">
        <h2 id="cs-charts-title" className="cs-section-title">The numbers, month by month</h2>
        <div className="cs-charts-grid">
          {study.charts.map(chart => <Rise key={chart.title}><CaseChart chart={chart} /></Rise>)}
        </div>
      </section>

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
