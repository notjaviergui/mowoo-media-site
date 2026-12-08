import React from "react";
import { Link } from "react-router-dom";
import { projects } from "../data/projects.mjs";
export { projects };
export function ProjectCard({ project }) {
  return (
    <article className="project-card">
      <div className={`project-image ${project.className}`}>
        {project.image ? <img
          src={project.image}
          alt={project.alt}
          loading="lazy"
          width="700"
          height="700"
        /> : <div className="bluenorth-preview"><span>Concept preview</span><strong>Blue North<br />Medical<span aria-hidden="true">↗︎</span></strong><p>A clearer digital direction.</p></div>}
      </div>
      <div className="project-caption">
        <h3>{project.title}</h3>
        <span>{project.category}</span>
      </div>
    </article>
  );
}
export default function AdFeed() {
  return (
    <section className="work-section section-shell" id="work">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Selected work</p>
          <h2>A few recent projects.</h2>
        </div>
        <Link to="/pages/clients" className="text-link">
          View our work <span aria-hidden="true">↗︎</span>
        </Link>
      </div>
      <div className="project-grid">
        {projects.slice(0, 2).map((project) => (
          <ProjectCard key={project.title} project={project} />
        ))}
      </div>
    </section>
  );
}
