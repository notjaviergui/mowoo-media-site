import React, { useEffect, useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";

// Apple-style scroll reveals for the four approach steps. Each step has a short render made
// with Higgsfield: a start frame and an end frame from GPT Image, and Seedance 2.5 for the
// motion between them, exported as a JPG sequence in public/approach-reveal/<clip>/fNNN.jpg.
// On wide screens one sticky stage plays the clip of the step you are scrolling through;
// on narrow screens each step plays its own clip inline as it scrolls into view.
const FRAMES = 48;
const CLIPS = ["s1", "s2", "s3", "s4"];
const WIDE = "(min-width: 901px)";
const frameUrl = (clip, i) => `${import.meta.env.BASE_URL}approach-reveal/${clip}/f${String(i).padStart(3, "0")}.jpg`;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// Scroll plan on wide screens, as fractions of the viewport and of the active step's height.
const SWITCH_AT = 0.5; // a step takes the stage when its top crosses the middle of the viewport
const PLAY_SPAN = 0.6; // its clip finishes after 60% of the step has scrolled past that line
const BLEND = 0.16; // over the start of the next clip, the previous render fades out, then the new one fades in

function useFrameLoader(section) {
  const images = useRef(CLIPS.map(() => new Array(FRAMES)));
  const version = useRef(0);
  useEffect(() => {
    let cancelled = false;
    let started = false;
    const loadFrame = (c, i) =>
      new Promise((resolve) => {
        if (images.current[c][i]) return resolve();
        const image = new Image();
        image.decoding = "async";
        image.onload = () => {
          if (!cancelled) {
            images.current[c][i] = image;
            version.current += 1;
          }
          resolve();
        };
        image.onerror = resolve;
        image.src = frameUrl(CLIPS[c], i);
      });
    // Start and end states first, then coarse passes through every clip, then the gaps.
    const start = async () => {
      if (started) return;
      started = true;
      const order = [];
      CLIPS.forEach((_, c) => order.push([c, 0], [c, FRAMES - 1]));
      for (const step of [8, 4, 2, 1])
        CLIPS.forEach((_, c) => {
          for (let i = 0; i < FRAMES; i += step) if (!order.some(([a, b]) => a === c && b === i)) order.push([c, i]);
        });
      for (let k = 0; k < order.length && !cancelled; k += 8) await Promise.all(order.slice(k, k + 8).map(([c, i]) => loadFrame(c, i)));
    };
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        start();
      }
    }, { rootMargin: "150% 0px" });
    observer.observe(section.current);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [section]);
  return { images, version };
}

const nearest = (list, i) => {
  for (let d = 0; d < FRAMES; d += 1) {
    if (list[i - d]) return list[i - d];
    if (list[i + d]) return list[i + d];
  }
  return null;
};

const cover = (ctx, canvas, image) => {
  const s = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
  const w = image.naturalWidth * s;
  const h = image.naturalHeight * s;
  ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
};

const fitCanvas = (canvas) => {
  const { width, height } = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(width * dpr);
  const h = Math.round(height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    return true;
  }
  return false;
};

function ApproachStep({ step, index, mediaRef }) {
  const [title, number, icon, lead, copy, output] = step;
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 90%", "start 30%"] });
  const y = useTransform(scrollYProgress, [0, 1], [32, 0]);
  const rotate = useTransform(scrollYProgress, [0, 1], [-30, 8]);
  return (
    <li className="approach-step" ref={ref} data-step={index}>
      <div className="approach-step-media" aria-hidden="true"><canvas ref={mediaRef} /></div>
      <div className="approach-step-number"><span>{number}</span><motion.span className="approach-step-icon" aria-hidden="true" style={{ rotate: reduced ? 0 : rotate }}>{icon}</motion.span></div>
      <motion.div className="approach-step-copy" style={{ y: reduced ? 0 : y }}><h3>{title}</h3><p className="approach-lead">{lead}</p><p>{copy}</p><span className="approach-output">{output}</span></motion.div>
    </li>
  );
}

export default function ApproachJourney({ steps }) {
  const section = useRef(null);
  const list = useRef(null);
  const stage = useRef(null);
  const label = useRef(null);
  const ticks = useRef([]);
  const inline = useRef([]);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: list, offset: ["start 60%", "end 80%"] });
  const { images, version } = useFrameLoader(section);

  useEffect(() => {
    const wide = window.matchMedia(WIDE);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const items = [...list.current.querySelectorAll(".approach-step")];
    const background = getComputedStyle(section.current).getPropertyValue("--reveal-bg").trim() || "#f5f1e6";
    let raf = 0;
    let running = false;
    // Wide-screen stage state, and one smoothed playhead per inline clip.
    let active = -1;
    let current = 0;
    let lastKey = "";
    const playheads = CLIPS.map(() => 0);
    const drawn = CLIPS.map(() => "");

    const drawStage = () => {
      const vh = window.innerHeight;
      let a = 0;
      items.forEach((li, i) => {
        if (li.getBoundingClientRect().top <= vh * SWITCH_AT) a = i;
      });
      const rect = items[a].getBoundingClientRect();
      const p = still ? 1 : clamp((vh * SWITCH_AT - rect.top) / (rect.height * PLAY_SPAN));
      const target = p * (FRAMES - 1);
      if (a !== active) {
        active = a;
        current = target;
        label.current.textContent = `${steps[a][1]}  ${steps[a][0]}`;
      }
      current += (target - current) * (still ? 1 : 0.2);
      if (Math.abs(target - current) < 0.01) current = target;
      const blend = a > 0 && !still ? clamp(p / BLEND) : 1;
      ticks.current.forEach((tick, i) => tick?.style.setProperty("--p", i < a ? 1 : i === a ? p : 0));

      const canvas = stage.current;
      const frame = Math.round(current);
      const resized = fitCanvas(canvas);
      const key = `${a}:${frame}:${blend.toFixed(2)}:${version.current}`;
      if (key === lastKey && !resized) return;
      const image = nearest(images.current[a], frame);
      if (!image) return;
      lastKey = key;
      const ctx = canvas.getContext("2d");
      const previous = blend < 0.5 ? nearest(images.current[a - 1], FRAMES - 1) : null;
      if (blend >= 1) cover(ctx, canvas, image);
      else {
        // Dip through the shared cream so two objects never overlap.
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = previous ? 1 - blend * 2 : clamp(blend * 2 - 1);
        cover(ctx, canvas, previous || image);
        ctx.globalAlpha = 1;
      }
    };

    const drawInline = () => {
      const vh = window.innerHeight;
      inline.current.forEach((canvas, c) => {
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > vh) return;
        // Plays as the clip rises from the bottom of the screen until its top reaches 30%.
        const p = still ? 1 : clamp((vh - rect.top) / (vh * 0.7));
        const target = p * (FRAMES - 1);
        playheads[c] += (target - playheads[c]) * (still ? 1 : 0.2);
        if (Math.abs(target - playheads[c]) < 0.01) playheads[c] = target;
        const frame = Math.round(playheads[c]);
        const resized = fitCanvas(canvas);
        const key = `${frame}:${version.current}`;
        if (key === drawn[c] && !resized) return;
        const image = nearest(images.current[c], frame);
        if (!image) return;
        drawn[c] = key;
        cover(canvas.getContext("2d"), canvas, image);
      });
    };

    const tick = () => {
      if (wide.matches) drawStage();
      else drawInline();
      raf = requestAnimationFrame(tick);
    };
    const setRunning = (on) => {
      if (on === running) return;
      running = on;
      if (on) raf = requestAnimationFrame(tick);
      else cancelAnimationFrame(raf);
    };
    const observer = new IntersectionObserver((entries) => setRunning(entries[0].isIntersecting), { rootMargin: "20% 0px" });
    observer.observe(section.current);
    // A layout switch needs a fresh draw on the newly shown canvas.
    const onChange = () => {
      lastKey = "";
      drawn.fill("");
      active = -1;
    };
    wide.addEventListener("change", onChange);
    return () => {
      observer.disconnect();
      wide.removeEventListener("change", onChange);
      cancelAnimationFrame(raf);
    };
  }, [images, version, steps]);

  return (
    <section ref={section} className="approach-journey section-shell" aria-labelledby="approach-process-title">
      <div className="approach-journey-head">
        <p className="eyebrow">How we get there</p>
        <h2 id="approach-process-title">A little structure.<br /><span>A lot of possibility.</span></h2>
        <p>Four steps. An ongoing conversation.</p>
      </div>
      <div className="approach-journey-grid">
        <div className="approach-stage-col" aria-hidden="true">
          <div className="approach-stage">
            <div className="approach-stage-frame"><canvas ref={stage} /></div>
            <div className="approach-stage-meta">
              <span ref={label}>{`${steps[0][1]}  ${steps[0][0]}`}</span>
              <div className="approach-stage-ticks">{steps.map((s, i) => <i key={s[1]} ref={(el) => { ticks.current[i] = el; }} />)}</div>
            </div>
          </div>
        </div>
        <div className="approach-step-list" ref={list}>
          <div className="approach-rail" aria-hidden="true"><motion.div style={{ scaleY: reduced ? 1 : scrollYProgress }} /></div>
          <ol>{steps.map((step, i) => <ApproachStep key={step[1]} step={step} index={i} mediaRef={(el) => { inline.current[i] = el; }} />)}</ol>
        </div>
      </div>
    </section>
  );
}
