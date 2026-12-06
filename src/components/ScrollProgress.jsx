import React, { useEffect, useRef } from "react";

// Bottom-right "back to top" button whose lime ring fills with how far down the page you are.
// It appears once you have scrolled 40% of the viewport and spins in.
const SHOW_AFTER = 0.4;

export default function ScrollProgress() {
  const button = useRef(null);
  const fill = useRef(null);

  useEffect(() => {
    let raf = 0;
    let shown = null;
    const update = () => {
      raf = 0;
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const y = window.scrollY;
      fill.current.style.strokeDashoffset = String(1 - Math.min(1, Math.max(0, y / max)));
      const show = y > window.innerHeight * SHOW_AFTER;
      if (show !== shown) {
        shown = show;
        button.current.classList.toggle("is-shown", show);
        button.current.inert = !show;
        button.current.tabIndex = show ? 0 : -1;
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Page height changes as content loads, so re-measure then too.
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
    };
  }, []);

  const toTop = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    document.getElementById("main-content")?.focus({ preventScroll: true });
  };

  return (
    <button ref={button} type="button" className="scroll-progress" aria-label="Back to top" tabIndex={-1} onClick={toTop}>
      <svg className="scroll-progress-ring" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="29" className="scroll-progress-track" />
        <circle ref={fill} cx="32" cy="32" r="29" pathLength="1" className="scroll-progress-fill" />
      </svg>
      <svg className="scroll-progress-arrow" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" />
      </svg>
    </button>
  );
}
