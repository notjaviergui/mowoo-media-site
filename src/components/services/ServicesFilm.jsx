import React, { useEffect, useRef } from "react";

// Scroll-scrubbed film for the Services page. The film pushes in on a monitor showing
// this page's hero; on the last frame the live hero fades in at the same position,
// comes alive (flowing lines, a breathing wave, a sheen on "Growth"), and on further
// scroll the wave rises to carry the page into the next section.
// Frames live in public/services-film.
const FRAMES = 121;
const frameUrl = (i) => `${import.meta.env.BASE_URL}services-film/f${String(i).padStart(3, "0")}.jpg`;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (p, a, b) => clamp((p - a) / (b - a));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// Scroll plan, as fractions of the pinned scroll.
const FILM_END = 0.7; // last frame reached
const HANDOFF = [0.72, 0.8]; // live hero fades in over the last frame
const EXIT = [0.86, 1]; // wave rises into the next section
// Caption timing as [fade in from, fully in, start fading, gone].
const beats = [
  [0.06, 0.11, 0.22, 0.27],
  [0.28, 0.33, 0.42, 0.47],
  [0.48, 0.53, 0.6, 0.65],
];

// Hero artwork in the film's own 960 × 540 frame.
const WAVE_A = "M0 440.0 C16 434.3 64 414.5 96 405.7 C128 396.9 160 390.9 192 387.4 C224 383.9 256 383.8 288 384.5 C320 385.2 352 389.6 384 391.9 C416 394.2 448 396.8 480 398.5 C512 400.2 544 403.6 576 402.3 C608 401.0 640 396.0 672 390.8 C704 385.6 736 378.3 768 371.3 C800 364.3 832 356.3 864 348.9 C896 341.5 944 330.6 960 327.0 L960 1100 L0 1100Z";
const WAVE_B = "M0 444.0 C16 438.7 64 420.8 96 412.4 C128 404.1 160 397.9 192 393.8 C224 389.7 256 388.2 288 387.7 C320 387.1 352 389.5 384 390.4 C416 391.2 448 392.1 480 393.0 C512 393.8 544 396.5 576 395.3 C608 394.1 640 389.7 672 385.6 C704 381.4 736 375.7 768 370.2 C800 364.7 832 358.6 864 352.5 C896 346.4 944 336.7 960 333.6 L960 1100 L0 1100Z";
const LINES = [
  [791, 189, 69], [806, 207, 86], [821, 221, 109], [838, 230, 132], [856, 238, 152], [878, 244, 172],
].map(([sx, sy, ey], i) => `M${sx} ${sy} C${sx + 6} ${sy - 40} ${sx + 30} ${120 + i * 14} ${876 + i * 8} ${112 + i * 13} S${944} ${ey + 12} 964 ${ey}`);

export default function ServicesFilm() {
  const section = useRef(null);
  const stage = useRef(null);
  const canvas = useRef(null);
  const hero = useRef(null);
  const box = useRef(null);
  const wave = useRef(null);
  const waveMorph = useRef(null);
  const lines = useRef(null);
  const title = useRef(null);
  const down = useRef(null);
  const shade = useRef(null);
  const hint = useRef(null);
  const load = useRef(null);
  const captions = useRef([]);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv.getContext("2d");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const images = new Array(FRAMES);
    let loaded = 0;
    let cancelled = false;
    let dirty = true;
    let current = 0;
    let lastDrawn = -1;
    let live = false;
    let raf = 0;

    const loadFrame = (i) =>
      new Promise((resolve) => {
        const image = new Image();
        image.decoding = "async";
        image.onload = () => {
          if (cancelled) return resolve();
          images[i] = image;
          loaded += 1;
          load.current?.style.setProperty("--p", loaded / FRAMES);
          if (loaded === FRAMES) load.current?.classList.add("is-done");
          dirty = true;
          resolve();
        };
        image.onerror = resolve;
        image.src = frameUrl(i);
      });

    // First frame, then a coarse pass across the film, then the gaps.
    (async () => {
      await loadFrame(0);
      const order = [];
      for (const step of [8, 4, 2, 1])
        for (let i = 0; i < FRAMES; i += step) if (!order.includes(i)) order.push(i);
      if (!order.includes(FRAMES - 1)) order.push(FRAMES - 1);
      for (let k = 0; k < order.length && !cancelled; k += 6)
        await Promise.all(order.slice(k, k + 6).filter((i) => !images[i]).map(loadFrame));
    })();

    const nearest = (i) => {
      for (let d = 0; d < FRAMES; d += 1) {
        if (images[i - d]) return images[i - d];
        if (images[i + d]) return images[i + d];
      }
      return null;
    };

    const size = () => {
      const { width, height } = stage.current.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(width * dpr);
      cv.height = Math.round(height * dpr);
      // The live hero is laid out in the film's 16:9 frame so it lands where the screen was.
      let w = width;
      let h = (w * 9) / 16;
      if (h > height) {
        h = height;
        w = (h * 16) / 9;
      }
      const portrait = width / height < 1.2;
      if (portrait) {
        w = width;
        h = height;
      }
      Object.assign(box.current.style, { width: `${w}px`, height: `${h}px`, left: `${(width - w) / 2}px`, top: `${(height - h) / 2}px` });
      box.current.style.setProperty("--bw", `${w}px`);
      hero.current.classList.toggle("is-portrait", portrait);
      dirty = true;
    };
    const observer = new ResizeObserver(size);
    observer.observe(stage.current);
    size();

    const draw = (f) => {
      const k = Math.round(f);
      if (k === lastDrawn && !dirty) return;
      const image = nearest(k);
      if (!image) return;
      lastDrawn = k;
      dirty = false;
      const s = Math.max(cv.width / image.naturalWidth, cv.height / image.naturalHeight);
      const w = image.naturalWidth * s;
      const h = image.naturalHeight * s;
      ctx.drawImage(image, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
    };

    const frame = () => {
      const rect = section.current.getBoundingClientRect();
      const total = section.current.offsetHeight - stage.current.offsetHeight;
      const top = parseFloat(getComputedStyle(stage.current).top) || 0;
      const p = clamp((top - rect.top) / total);

      const target = seg(p, 0, FILM_END) * (FRAMES - 1);
      current += (target - current) * (reduced ? 1 : 0.22);
      if (Math.abs(target - current) < 0.01) current = target;
      const onScreen = rect.bottom > 0 && rect.top < window.innerHeight;
      if (onScreen) draw(current);

      const handoff = ease(seg(p, HANDOFF[0], HANDOFF[1]));
      hero.current.style.opacity = handoff;
      hero.current.inert = handoff < 0.9;
      cv.style.opacity = 1 - seg(p, HANDOFF[1] - 0.01, HANDOFF[1] + 0.02);
      shade.current.style.opacity = 1 - seg(p, FILM_END - 0.08, FILM_END);
      hint.current.style.opacity = 1 - seg(p, 0, 0.04);

      // Once the hero has fully landed, its idle motion starts from the exact frame.
      const shouldLive = handoff > 0.98 && onScreen;
      if (shouldLive !== live) {
        live = shouldLive;
        hero.current.classList.toggle("is-live", live && !reduced);
        if (live && !reduced) waveMorph.current?.beginElement?.();
        else waveMorph.current?.endElement?.();
      }

      // Exit: the wave rises and the headline lifts away.
      const e = reduced ? seg(p, EXIT[0], EXIT[1]) : ease(seg(p, EXIT[0], EXIT[1]));
      wave.current.setAttribute("transform", `translate(0 ${-420 * e})`);
      lines.current.style.opacity = 1 - seg(e, 0, 0.45);
      lines.current.setAttribute("transform", `translate(${e * 30} ${-e * 36})`);
      title.current.style.opacity = 1 - seg(e, 0.82, 1);
      title.current.style.transform = `translate3d(0, ${-e * 22}%, 0)`;
      // Each line turns cream as the rising wave passes behind it (frame units).
      if (e > 0) {
        const frameBox = box.current.getBoundingClientRect();
        const waveTop = frameBox.top + ((392 - 420 * e) / 540) * frameBox.height;
        for (const line of title.current.children) {
          const r = line.getBoundingClientRect();
          line.classList.toggle("is-over-wave", waveTop < (r.top + r.bottom) / 2);
        }
      } else for (const line of title.current.children) line.classList.remove("is-over-wave");
      down.current.style.opacity = 1 - seg(e, 0, 0.2);
      // Letterbox bands above and below the 16:9 frame follow the wave.
      const split = 50 - e * 50;
      hero.current.style.background = `linear-gradient(var(--paper) ${split}%, var(--forest) ${split}%)`;

      captions.current.forEach((el, i) => {
        const [a, b, c, d] = beats[i];
        const rising = p < b;
        const opacity = rising ? seg(p, a, b) : 1 - seg(p, c, d);
        const y = rising ? (1 - seg(p, a, b)) * 40 : -seg(p, c, d) * 40;
        el.style.opacity = opacity;
        el.style.visibility = opacity < 0.01 ? "hidden" : "visible";
        el.style.transform = `translate3d(0,${y}px,0)`;
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  const cap = (i) => (el) => {
    captions.current[i] = el;
  };

  return (
    <section ref={section} className="svc-film" aria-label="Services introduction">
      <div ref={stage} className="svc-stage">
        <canvas ref={canvas} aria-hidden="true" />
        <div ref={shade} className="svc-shade" aria-hidden="true" />

        <div ref={cap(0)} className="svc-cap">
          <p className="svc-cap-title">Video content.</p>
          <p>Planned, filmed and edited every month. <b>From $5,000.</b></p>
        </div>
        <div ref={cap(1)} className="svc-cap">
          <p className="svc-cap-title">Automations.</p>
          <p>Every new inquiry captured, answered and handed to your team.</p>
        </div>
        <div ref={cap(2)} className="svc-cap">
          <p className="svc-cap-title">Ad management.</p>
          <p>Campaigns built from the content we make for you.</p>
        </div>

        <div ref={hint} className="svc-hint" aria-hidden="true">Scroll<i /></div>
        <div ref={load} className="svc-load" aria-hidden="true">Loading film <span /></div>

        <div ref={hero} className="svc-hero">
          <div ref={box} className="svc-hero-box">
            <svg viewBox="0 0 960 540" preserveAspectRatio="none" aria-hidden="true">
              <g ref={lines}>
                <g className="svc-lines">
                  {LINES.map((d) => <path key={d} d={d} className="svc-line" />)}
                  {LINES.map((d, i) => <path key={`f${d}`} d={d} pathLength="100" className="svc-line-flow" style={{ "--i": i }} />)}
                </g>
              </g>
              <g ref={wave}>
                <path d={WAVE_A} fill="#1e291d">
                  <animate ref={waveMorph} attributeName="d" dur="9s" begin="indefinite" repeatCount="indefinite" values={`${WAVE_A};${WAVE_B};${WAVE_A}`} keyTimes="0;.5;1" calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1" />
                </path>
              </g>
            </svg>
            <h1 ref={title}>
              <span>Content is the start.</span>{" "}
              <span><mark>Growth</mark> is the direction.</span>
            </h1>
            <a ref={down} className="svc-down" href="#svc-overview">
              <span>Scroll down</span>
              <i className="svc-down-stem" aria-hidden="true" />
              <b aria-hidden="true"><span>↓</span></b>
              <i className="svc-down-tail" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
