import test from "node:test";
import assert from "node:assert/strict";
import {
  CrawlError,
  USER_AGENT,
  crawlSite,
  extractPage,
  guardedLookup,
  isPublicAddress,
  normalizeWebsite,
  parseRobots,
  rankLinks,
} from "../agent/crawl.js";

const html = (body, head = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

const HOME = html(
  `<header><nav><a href="/menu">Menu</a> <a href="/about-us">About us</a> <a href="/collections/storefront-t-shirt">Merch</a>
   <a href="/cart">Cart</a> <a href="https://other.com/menu">Partner menu</a> <a href="tel:+13055550100">Call</a>
   <a href="mailto:hi@joescoffee.com?subject=Hi">Email</a></nav></header>
   <h1>Joe's Coffee</h1><p>Espresso, pour-overs and fresh pastries in Miami.</p>
   <script>window.secret = "ignore me"</script><style>.x{}</style>`,
  `<title>Joe's Coffee | Miami</title><meta name="description" content="Neighborhood coffee in Miami">
   <meta property="og:site_name" content="Joe's Coffee">
   <script type="application/ld+json">{"@context":"https://schema.org","@type":"CafeOrCoffeeShop","name":"Joe's Coffee",
   "telephone":"+1 305 555 0100","priceRange":"$","address":{"streetAddress":"123 Main St","addressLocality":"Miami"},
   "openingHoursSpecification":[{"dayOfWeek":["Monday","Tuesday"],"opens":"07:00","closes":"15:00"}]}</script>`,
);

test("website input is normalized from what people type or say", () => {
  assert.equal(normalizeWebsite("JoesCoffee dot com").href, "https://joescoffee.com/");
  assert.equal(normalizeWebsite(" www.joescoffee.com/menu#top ").href, "https://www.joescoffee.com/menu");
  assert.equal(normalizeWebsite("http://joescoffee.com").protocol, "http:");
});

test("unsafe or non-website addresses are refused", () => {
  for (const input of [
    "", "http://169.254.169.254/latest/meta-data", "127.0.0.1", "[::1]", "localhost", "printer.local",
    "ftp://joescoffee.com", "https://user:pw@joescoffee.com", "joescoffee.com:8080", "intranet",
  ]) {
    assert.throws(() => normalizeWebsite(input), CrawlError, input);
  }
});

test("only public IP addresses pass the network guard", () => {
  for (const address of ["8.8.8.8", "104.18.32.7", "2606:4700::1111"]) assert.equal(isPublicAddress(address), true, address);
  for (const address of [
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "::1", "::ffff:127.0.0.1", "fe80::1", "fd00::1", "not-an-ip",
  ]) {
    assert.equal(isPublicAddress(address), false, address);
  }
});

test("DNS answers that point at private addresses are blocked at connect time", async () => {
  const lookup = (addresses) =>
    new Promise((resolve) =>
      guardedLookup("joescoffee.com", {}, (error, address) => resolve({ error, address }), (_host, _opts, done) =>
        done(null, addresses),
      ),
    );
  assert.equal((await lookup([{ address: "93.184.216.34", family: 4 }])).address, "93.184.216.34");
  const rebind = await lookup([{ address: "93.184.216.34", family: 4 }, { address: "169.254.169.254", family: 4 }]);
  assert.equal(rebind.error.code, "EBLOCKED");
});

test("pages are reduced to text, headings, contacts, structured data and links", () => {
  const page = extractPage(HOME, new URL("https://joescoffee.com/"));
  assert.equal(page.title, "Joe's Coffee | Miami");
  assert.equal(page.description, "Neighborhood coffee in Miami");
  assert.equal(page.siteName, "Joe's Coffee");
  assert.deepEqual(page.headings, ["Joe's Coffee"]);
  assert.match(page.text, /Espresso, pour-overs and fresh pastries in Miami\./);
  assert.doesNotMatch(page.text, /ignore me/);
  assert.deepEqual(page.phones, ["+13055550100"]);
  assert.deepEqual(page.emails, ["hi@joescoffee.com"]);
  assert.equal(page.structured[0].type, "CafeOrCoffeeShop");
  assert.equal(page.structured[0].address, "123 Main St, Miami");
  assert.equal(page.structured[0].hours, "Monday Tuesday 07:00-15:00");
});

test("useful same-site pages are crawled first; carts, merch and other sites are skipped", () => {
  const page = extractPage(HOME, new URL("https://joescoffee.com/"));
  assert.deepEqual(rankLinks(page.links, "joescoffee.com"), [
    "https://joescoffee.com/menu",
    "https://joescoffee.com/about-us",
  ]);
});

test("robots.txt rules for everyone and for our crawler are honored", () => {
  const robots = parseRobots("User-agent: *\nDisallow: /private\nAllow: /private/menu\n\nUser-agent: Googlebot\nDisallow: /");
  assert.equal(robots.allows("/"), true);
  assert.equal(robots.allows("/private/x"), false);
  assert.equal(robots.allows("/private/menu"), true);
  assert.equal(parseRobots("User-agent: MoowoDemoBot\nDisallow: /").allows("/"), false);
});

// A fake web: path → Response factory.
function site(routes) {
  const requested = [];
  const fetchImpl = async (url, options) => {
    const href = String(url);
    requested.push({ href, agent: options.headers["User-Agent"], redirect: options.redirect });
    const route = routes[href];
    if (!route) return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    return route();
  };
  return { fetchImpl, requested };
}
const page = (body) => () => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });

test("a crawl reads the home page plus its best pages, identifying itself", async () => {
  const { fetchImpl, requested } = site({
    "https://joescoffee.com/": page(HOME),
    "https://joescoffee.com/menu": page(html("<h2>Menu</h2><p>Latte $5</p><p>Espresso, pour-overs and fresh pastries in Miami.</p>")),
    "https://joescoffee.com/about-us": page(html("<p>Family owned since 2010.</p>")),
  });
  const result = await crawlSite("joescoffee.com", { fetchImpl });
  assert.equal(result.host, "joescoffee.com");
  assert.deepEqual(result.pages.map((entry) => entry.url).sort(), [
    "https://joescoffee.com/",
    "https://joescoffee.com/about-us",
    "https://joescoffee.com/menu",
  ]);
  const menu = result.pages.find((entry) => entry.url.endsWith("/menu"));
  assert.doesNotMatch(menu.text, /fresh pastries/, "lines repeated across pages are kept once");
  assert.ok(requested.every((request) => request.agent === USER_AGENT && request.redirect === "manual"));
  assert.ok(requested.some((request) => request.href === "https://joescoffee.com/robots.txt"));
});

test("a redirect to a private address is refused", async () => {
  const { fetchImpl } = site({
    "https://joescoffee.com/": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }),
  });
  await assert.rejects(crawlSite("joescoffee.com", { fetchImpl }), { code: "blocked" });
});

test("robots.txt can opt a site out entirely", async () => {
  const { fetchImpl, requested } = site({
    "https://joescoffee.com/robots.txt": () => new Response("User-agent: *\nDisallow: /", { headers: { "content-type": "text/plain" } }),
    "https://joescoffee.com/": page(HOME),
  });
  await assert.rejects(crawlSite("joescoffee.com", { fetchImpl }), { code: "robots" });
  assert.equal(requested.length, 1);
});

test("non-HTML, error pages and endless redirects fail cleanly", async () => {
  const pdf = site({ "https://joescoffee.com/": () => new Response("%PDF", { headers: { "content-type": "application/pdf" } }) });
  await assert.rejects(crawlSite("joescoffee.com", pdf), { code: "not_html" });
  const down = site({ "https://joescoffee.com/": () => new Response("no", { status: 503 }) });
  await assert.rejects(crawlSite("joescoffee.com", down), { code: "http_503" });
  const loop = site({ "https://joescoffee.com/": () => new Response(null, { status: 301, headers: { location: "/" } }) });
  await assert.rejects(crawlSite("joescoffee.com", loop), { code: "too_many_redirects" });
});

test("huge pages are cut off instead of read whole", async () => {
  const huge = html(`<p>${"x".repeat(3_000_000)}</p>`);
  const { fetchImpl } = site({ "https://joescoffee.com/": page(huge) });
  const result = await crawlSite("joescoffee.com", { fetchImpl });
  assert.ok(result.chars <= 12_000);
});
