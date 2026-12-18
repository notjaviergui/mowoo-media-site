import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyRoutes, routes } from "../scripts/spa-routes.mjs";
import { caseStudies } from "../src/data/caseStudies.mjs";
import { stripTrailingSlash } from "../src/lib/trailingSlash.mjs";

test("every route in main.jsx gets its own index.html, so direct links return 200", () => {
  const source = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  const paths = new Set([...source.matchAll(/"\/([^"]*)"/g)].map(match => match[1]).filter(path => path && !path.includes(":")));
  for (const study of caseStudies) paths.add(`work/${study.slug}`);
  assert.deepEqual([...paths].sort(), [...routes].sort());
});

test("the route copy writes index.html into each route folder", () => {
  const dist = mkdtempSync(join(tmpdir(), "spa-routes-"));
  try {
    writeFileSync(join(dist, "index.html"), "<!doctype html>");
    assert.equal(copyRoutes(dist), routes.length);
    for (const route of ["pages/clients", "work/blue-north-medical-group", "privacy", "terms", "terms-of-service"]) assert.ok(existsSync(join(dist, route, "index.html")), route);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("trailing slashes from GitHub Pages folder redirects are dropped before routing", () => {
  assert.equal(stripTrailingSlash("/work/inopera/"), "/work/inopera");
  assert.equal(stripTrailingSlash("/pages/clients//"), "/pages/clients");
  assert.equal(stripTrailingSlash("/pages/clients"), "/pages/clients");
  assert.equal(stripTrailingSlash("/"), "/");
});
