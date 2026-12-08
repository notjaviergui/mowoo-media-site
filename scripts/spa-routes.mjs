// Copies the built index.html into a folder for each client-side route, so GitHub Pages
// serves those links with a 200 instead of falling back to 404.html.
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { caseStudies } from "../src/data/caseStudies.mjs";

const dist = new URL("../dist/", import.meta.url).pathname;
const routes = ["privacy", "terms", "sms-consent", ...caseStudies.map(study => `work/${study.slug}`)];

for (const route of routes) {
  mkdirSync(join(dist, route), { recursive: true });
  copyFileSync(join(dist, "index.html"), join(dist, route, "index.html"));
}
console.log(`Copied index.html to ${routes.length} routes.`);
