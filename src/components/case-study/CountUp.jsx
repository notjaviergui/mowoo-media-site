import React, { useEffect, useRef, useState } from "react";
import { animate, useInView, useReducedMotion } from "framer-motion";

// "+26%", "−32%", "$15.20", "1.2M", "120+": the number counts up once it is in view.
// Anything else (like "2:48") is shown as written. Screen readers always get the final value.
// `settle` jumps straight to the final value and stops any count, e.g. when a card starts
// turning, so its numbers never change mid-turn.
const pattern = /^([+−$-]*)(\d+(?:\.\d+)?)([%×KM+]*)$/;

export default function CountUp({ value, className, settle = false }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const inView = useInView(ref, { once: true, amount: .5 });
  const match = value.match(pattern);
  const decimals = match ? (match[2].split(".")[1] || "").length : 0;
  const text = number => `${match[1]}${number.toFixed(decimals)}${match[3]}`;
  const [shown, setShown] = useState(() => (match && !reduced ? text(0) : value));
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (settle) setDone(true);
  }, [settle]);

  useEffect(() => {
    if (!match || reduced || done) {
      setShown(value);
      return undefined;
    }
    if (!inView) return undefined;
    const controls = animate(0, Number(match[2]), { duration: 1.4, ease: [.22, 1, .36, 1], onUpdate: number => setShown(text(number)), onComplete: () => setDone(true) });
    return () => controls.stop();
  }, [inView, reduced, value, done]);

  return (
    <strong ref={ref} className={className}>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{value}</span>
    </strong>
  );
}
