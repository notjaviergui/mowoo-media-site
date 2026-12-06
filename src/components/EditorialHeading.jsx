import React, { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";

// Page hero in the site's display type: the first lines large and uppercase, the last one on the
// tilted lime chip with a spark. The lines rise in, then drift apart as the page scrolls on, while
// a dark band grows up from the hero's bottom edge so the cut to the manifesto below is a fade.
export default function EditorialHeading({ eyebrow, lines, children }) {
  const reduced = useReducedMotion();
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["end end", "end start"] });
  const drift = useTransform(scrollYProgress, [0, 1], ["0vw", "-9vw"]);
  const counter = useTransform(scrollYProgress, [0, 1], ["0vw", "7vw"]);
  const tilt = useTransform(scrollYProgress, [0, 1], [0, -3]);
  const dusk = useTransform(scrollYProgress, [0, 1], [0, 1]);
  const big = lines.slice(0, -1);
  const chip = lines[lines.length - 1];
  return (
    <section ref={ref} className="page-intro section-shell editorial-page-heading">
      <p className="eyebrow">{eyebrow}</p>
      <h1>
        {big.map((line) => (
          <motion.span className="editorial-heading-big" key={line} style={reduced ? undefined : { x: drift }}>
            <span className="editorial-heading-mask"><span className="editorial-heading-rise">{line}</span></span>
          </motion.span>
        ))}{" "}
        <motion.span className="editorial-heading-chip" style={reduced ? undefined : { x: counter, rotate: tilt }}>
          <span className="editorial-heading-chip-word">{chip}</span>
          <i className="editorial-heading-spark" aria-hidden="true">✳︎</i>
        </motion.span>
      </h1>
      <div className="editorial-heading-bottom">
        <p>{children}</p>
        <span aria-hidden="true">↙︎</span>
      </div>
      {!reduced && <motion.div className="editorial-heading-dusk" style={{ "--v": dusk }} aria-hidden="true" />}
    </section>
  );
}
