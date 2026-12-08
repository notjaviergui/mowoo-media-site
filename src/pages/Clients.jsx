import React from "react";
import WorkHero from "../components/WorkHero";
import CTA from "../components/CTA";
import ContentSea from "../components/ContentSea";
import ReelFullBleed from "../components/ReelFullBleed";
import CaseStudyGrid from "../components/case-study/CaseStudyGrid";

export default function Clients() {
  return <>
    <WorkHero />
    <ContentSea variant="full" />
    <ReelFullBleed />
    <CaseStudyGrid />
    <CTA />
  </>;
}
