import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { caseStudies, findCaseStudy, projectFor } from "../src/data/caseStudies.mjs";
import { projects } from "../src/data/projects.mjs";
import { average, chartChange, formatChange, formatValue, percentChange, splitAt } from "../src/lib/caseStudyMath.mjs";
import { pageTransition } from "../src/lib/pageTransition.mjs";

test("case study math", () => {
  assert.equal(average([15, 16, 15, 14, 16, 14]), 15);
  assert.equal(average([]), 0);
  assert.equal(percentChange(15, 18), 20);
  assert.equal(percentChange(0, 10), 0);
  assert.equal(formatChange(26.03), "+26%");
  assert.equal(formatChange(-12.4), "−12%");
  assert.equal(formatChange(.3), "0%");
  assert.deepEqual(splitAt([1, 2, 3, 4], 1), { before: [1], after: [2, 3, 4] });
  assert.equal(formatValue(5970), "5,970");
  assert.equal(formatValue(1.4, { decimals: 2, suffix: "%" }), "1.40%");
  assert.equal(formatValue(152.5), "153");
});

test("every client card has a case study, and every case study a client", () => {
  assert.deepEqual(caseStudies.map(study => study.client), projects.map(project => project.title));
  for (const study of caseStudies) assert.ok(projectFor(study), study.client);
});

test("case studies are complete", () => {
  assert.equal(new Set(caseStudies.map(study => study.slug)).size, caseStudies.length);
  for (const study of caseStudies) {
    assert.match(study.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, study.slug);
    assert.equal(findCaseStudy(study.slug), study);
    if (study.slug === "herly") {
      assert.equal(study.card.fit, "screen");
      assert.equal(study.charts, undefined);
      assert.equal(study.placeholder, false);
      for (const field of ["summary", "challenge", "approach", "results"]) assert.ok(study[field]);
      assert.ok(study.whatWeDid.length && study.deliverables.length);
      for (const image of [study.mobileImage, projectFor(study).image]) {
        assert.ok(readFileSync(new URL("../public" + image, import.meta.url)).length);
      }
      continue;
    }
    assert.equal(study.highlights.length, 2, study.client);
    assert.deepEqual(study.highlights.map(highlight => highlight.tone), ["light", "accent"], study.client);
    assert.equal(study.charts.length, 2, study.client);
    assert.ok(study.whatWeDid.length >= 1 && study.stats.length === 2 && study.deliverables.length, study.client);
    assert.ok(["cover", "top", "logo"].includes(study.card.fit), study.client);
    assert.equal(typeof study.placeholder, "boolean", study.client);
    for (const field of ["summary", "challenge", "approach", "results", "period"]) assert.ok(study[field], `${study.client} ${field}`);
  }
});

test("each chart backs its highlight tile, so the numbers can't drift apart", () => {
  for (const study of caseStudies) {
    study.charts?.forEach((chart, index) => {
      assert.ok(["line", "columns"].includes(chart.kind), chart.title);
      assert.ok(chart.startIndex > 0 && chart.startIndex < chart.points.length, chart.title);
      assert.equal(formatChange(chartChange(chart)), study.highlights[index].value, `${study.client}: ${chart.title}`);
      const first = chart.points[chart.startIndex].full;
      const last = chart.points.at(-1).full;
      assert.equal(study.period, `${first.split(" ")[0]} – ${last}`, `${study.client} period`);
    });
  }
});

test("Blue North Medical Group shows its real results", () => {
  const study = findCaseStudy("blue-north-medical-group");
  assert.equal(study.placeholder, false);
  assert.deepEqual(study.highlights.map(highlight => highlight.value), ["+20%", "+26%"]);
});

test("case study pages are built, listed in the sitemap and use the Our Work transition", () => {
  const sitemap = readFileSync(new URL("../public/sitemap.xml", import.meta.url), "utf8");
  for (const study of caseStudies) {
    assert.ok(sitemap.includes(`https://moowomedia.com/work/${study.slug}</loc>`), study.slug);
    assert.equal(pageTransition(`/work/${study.slug}`), pageTransition("/pages/clients"));
  }
  assert.match(readFileSync(new URL("../package.json", import.meta.url), "utf8"), /node scripts\/spa-routes\.mjs/);
});
