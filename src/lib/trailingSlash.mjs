// GitHub Pages serves each route folder (e.g. /work/inopera/) by redirecting to its
// trailing-slash URL. Routes, page titles and the nav compare exact paths, so the app
// drops the slash before routing: /work/inopera/ → /work/inopera.
export function stripTrailingSlash(pathname) {
  if (pathname.length <= 1) return pathname;
  return pathname.replace(/\/+$/, "") || "/";
}
