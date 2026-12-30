// Copies the built index.html into a folder for every client-side route, so GitHub Pages
// serves those links with a 200 instead of falling back to 404.html.
// Keep this list in step with the routes in src/main.jsx (tests/spaRoutes.test.mjs checks it).
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { caseStudies } from "../src/data/caseStudies.mjs";

export const routes = [
  "services",
  "components/services/creativesection",
  "components/services/websitessection",
  "components/services/paidmediasection",
  "components/services/retentionsection",
  "book-demo",
  "WorkUs",
  "contact",
  "pages/clients",
  "pages/us",
  "about",
  "pages/newsletter",
  "pages/join-us",
  "pages/clients-portal",
  "privacy",
  "data-deletion",
  "studio",
  "terms",
  "sms-consent",
  "connect",
  "review",
  ...caseStudies.map(study => `work/${study.slug}`),
];

export function copyRoutes(dist) {
  for (const route of routes) {
    mkdirSync(join(dist, route), { recursive: true });
    copyFileSync(join(dist, "index.html"), join(dist, route, "index.html"));
  }
  return routes.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const count = copyRoutes(fileURLToPath(new URL("../dist/", import.meta.url)));
  console.log(`Copied index.html to ${count} routes.`);
}
