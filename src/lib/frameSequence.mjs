// Helpers for scroll-scrubbed JPG frame sequences drawn to a canvas.

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
// 0..1 progress of p between a and b.
export const seg = (p, a, b) => clamp((p - a) / (b - a));
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// Load every frame of one sequence: the first and last frames, then coarse passes across the
// whole film, then the gaps, so scrubbing works early and sharpens as more frames arrive.
export function loadSequence(count, urlFor, { onFrame, batch = 8 } = {}) {
  const images = new Array(count);
  let cancelled = false;
  let loaded = 0;
  const loadFrame = (i) =>
    new Promise((resolve) => {
      if (images[i]) return resolve();
      const image = new Image();
      image.decoding = "async";
      image.onload = () => {
        if (!cancelled) {
          images[i] = image;
          loaded += 1;
          onFrame?.(loaded / count);
        }
        resolve();
      };
      image.onerror = resolve;
      image.src = urlFor(i);
    });
  (async () => {
    const order = [0, count - 1];
    const seen = new Set(order);
    for (const step of [16, 8, 4, 2, 1])
      for (let i = 0; i < count; i += step) if (!seen.has(i)) {
        seen.add(i);
        order.push(i);
      }
    for (let k = 0; k < order.length && !cancelled; k += batch) await Promise.all(order.slice(k, k + batch).map(loadFrame));
  })();
  return { images, cancel: () => { cancelled = true; } };
}

// The loaded frame closest to i.
export function nearest(images, i) {
  for (let d = 0; d < images.length; d += 1) {
    if (images[i - d]) return images[i - d];
    if (images[i + d]) return images[i + d];
  }
  return null;
}

// Draw an image to fill the canvas, cropping the overflow like object-fit: cover.
export function cover(ctx, canvas, image) {
  const s = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
  const w = image.naturalWidth * s;
  const h = image.naturalHeight * s;
  ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
}

// Match the canvas backing store to its CSS size (capped at 2x). Returns true when it changed.
export function fitCanvas(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(width * dpr);
  const h = Math.round(height * dpr);
  if (canvas.width === w && canvas.height === h) return false;
  canvas.width = w;
  canvas.height = h;
  return true;
}
