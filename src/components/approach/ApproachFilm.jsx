import React, { useEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";
import { clamp, cover, ease, fitCanvas, loadSequence, nearest, seg } from "../../lib/frameSequence.mjs";

// Full-frame scroll film for the four approach steps: one continuous climb from a rock at the
// foot of a mountain to a Moowo Media flag on the summit. Made with Higgsfield: GPT Image for the
// first and last frames, Seedance 2.5 for the 10-second climb between them. Each film is a JPG
// sequence in public/approach-film/<wide|tall>/; tall frames are framed for portrait screens.
const FRAMES = 144;
const base = `${import.meta.env.BASE_URL}approach-film/`;
const TALL = "(max-aspect-ratio: 4/5)";
const frameUrl = (set) => (i) => `${base}${set}/f${String(i).padStart(3, "0")}.jpg`;

// Scroll plan, as fractions of the pinned scroll.
const FILM_END = 0.9; // the last frame is reached here
const SUMMIT = [0.86, 0.92]; // the sharp summit still fades in over the last frames
const INTRO = [0.035, 0.085]; // the section title lifts away as the climb starts
const HINT = [0, 0.03];
// Each chapter covers a quarter of the film. Card timing is [fade in from, fully in, start fading, gone].
const chapters = [0, 1, 2, 3].map((i) => [i * (FILM_END / 4), (i + 1) * (FILM_END / 4)]);
const beats = [
  [0.07, 0.11, 0.19, 0.22],
  [0.235, 0.275, 0.415, 0.445],
  [0.46, 0.5, 0.64, 0.67],
  [0.685, 0.725, 0.84, 0.87],
];

function Card({ step, index, cardRef }) {
  const [title, number, , lead, copy, output] = step;
  return (
    <li ref={cardRef} className="approach-film-card" style={{ "--i": index }}>
      <span className="approach-film-num">{number}</span>
      <h3>{title}</h3>
      <p className="approach-film-lead">{lead}</p>
      <p>{copy}</p>
      <span className="approach-film-output">{output}</span>
    </li>
  );
}

function Intro() {
  return (
    <div className="approach-film-intro-copy">
      <p className="eyebrow">How we get there</p>
      <h2 id="approach-process-title">A little structure.<br /><span>A lot of possibility.</span></h2>
      <p>Four steps. An ongoing conversation.</p>
    </div>
  );
}

function Summit({ className }) {
  return (
    <picture className={className}>
      <source media={TALL} srcSet={`${base}summit-tall.jpg`} />
      <img src={`${base}summit-wide.jpg`} alt="" loading="lazy" decoding="async" />
    </picture>
  );
}

// Reduced motion: no pinning or scrubbing, just the summit and the four steps.
function StillApproach({ steps }) {
  return (
    <section className="approach-film is-still" aria-labelledby="approach-process-title">
      <div className="approach-film-still">
        <Summit className="approach-film-summit" />
        <div className="approach-film-intro"><Intro /></div>
      </div>
      <ol className="approach-film-cards section-shell">{steps.map((step, i) => <Card key={step[1]} step={step} index={i} />)}</ol>
    </section>
  );
}

function FilmApproach({ steps }) {
  const section = useRef(null);
  const stage = useRef(null);
  const canvas = useRef(null);
  const summit = useRef(null);
  const intro = useRef(null);
  const hint = useRef(null);
  const load = useRef(null);
  const rail = useRef(null);
  const cards = useRef([]);
  const fills = useRef([]);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv.getContext("2d");
    const set = window.matchMedia(TALL).matches ? "tall" : "wide";
    let sequence = null;
    let version = 0;
    let drawnKey = "";
    let current = 0;
    let raf = 0;
    let running = false;

    // Start loading once the film is about a screen and a half away.
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      near.disconnect();
      sequence = loadSequence(FRAMES, frameUrl(set), {
        onFrame: (share) => {
          version += 1;
          load.current?.style.setProperty("--p", share);
          if (share >= 1) load.current?.classList.add("is-done");
        },
      });
    }, { rootMargin: "150% 0px" });
    near.observe(section.current);

    const frame = () => {
      const rect = section.current.getBoundingClientRect();
      const total = section.current.offsetHeight - stage.current.offsetHeight;
      const top = parseFloat(getComputedStyle(stage.current).top) || 0;
      const p = clamp((top - rect.top) / total);

      const target = seg(p, 0, FILM_END) * (FRAMES - 1);
      current += (target - current) * 0.2;
      if (Math.abs(target - current) < 0.01) current = target;
      const k = Math.round(current);
      const resized = fitCanvas(cv);
      const key = `${k}:${version}`;
      if (sequence && (key !== drawnKey || resized)) {
        const image = nearest(sequence.images, k);
        if (image) {
          cover(ctx, cv, image);
          drawnKey = key;
        }
      }

      const arrived = ease(seg(p, SUMMIT[0], SUMMIT[1]));
      summit.current.style.opacity = arrived;
      hint.current.style.opacity = 1 - seg(p, HINT[0], HINT[1]);
      const out = ease(seg(p, INTRO[0], INTRO[1]));
      intro.current.style.opacity = 1 - out;
      intro.current.style.transform = `translate3d(0, ${-out * 60}px, 0)`;
      // The rail shows during the climb and clears the view for the flag at the top.
      rail.current.style.setProperty("--shown", out * (1 - arrived));

      cards.current.forEach((el, i) => {
        const [a, b, c, d] = beats[i];
        const rising = p < b;
        const opacity = rising ? seg(p, a, b) : 1 - seg(p, c, d);
        const y = rising ? (1 - ease(seg(p, a, b))) * 70 : -ease(seg(p, c, d)) * 50;
        el.style.opacity = opacity;
        el.style.visibility = opacity < 0.01 ? "hidden" : "visible";
        el.style.transform = `translate3d(0, ${y}px, 0) rotate(${rising ? (1 - seg(p, a, b)) * -3 : 0}deg)`;
      });
      fills.current.forEach((el, i) => el?.style.setProperty("--p", seg(p, chapters[i][0], chapters[i][1])));

      raf = requestAnimationFrame(frame);
    };
    const setRunning = (on) => {
      if (on === running) return;
      running = on;
      if (on) raf = requestAnimationFrame(frame);
      else cancelAnimationFrame(raf);
    };
    const onScreen = new IntersectionObserver((entries) => setRunning(entries[0].isIntersecting));
    onScreen.observe(section.current);

    return () => {
      sequence?.cancel();
      near.disconnect();
      onScreen.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <section ref={section} className="approach-film" aria-labelledby="approach-process-title">
      <div ref={stage} className="approach-film-stage">
        <canvas ref={canvas} aria-hidden="true" />
        <div ref={summit} className="approach-film-summit-layer" aria-hidden="true"><Summit className="approach-film-summit" /></div>
        <div className="approach-film-shade" aria-hidden="true" />
        <div ref={intro} className="approach-film-intro"><Intro /></div>
        <ol className="approach-film-cards">
          {steps.map((step, i) => <Card key={step[1]} step={step} index={i} cardRef={(el) => { cards.current[i] = el; }} />)}
        </ol>
        <div ref={rail} className="approach-film-rail" aria-hidden="true">
          {steps.map((step, i) => (
            <div key={step[1]}>
              <span>{step[1]}</span>
              <i ref={(el) => { fills.current[i] = el; }} />
            </div>
          ))}
        </div>
        <div ref={hint} className="approach-film-hint" aria-hidden="true">Scroll to climb<i /></div>
        <div ref={load} className="approach-film-load" aria-hidden="true">Loading the climb <span /></div>
      </div>
    </section>
  );
}

export default function ApproachFilm({ steps }) {
  const reduced = useReducedMotion();
  return reduced ? <StillApproach steps={steps} /> : <FilmApproach steps={steps} />;
}
