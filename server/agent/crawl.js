import { lookup as dnsLookup } from "node:dns";
import { BlockList, isIP } from "node:net";
import * as cheerio from "cheerio";
import { Agent, fetch as undiciFetch } from "undici";

// Reads a few public pages of a visitor's website so Mia can demo an agent for that business.
// Visitors choose the URL, so every request is guarded against reaching private networks.

export const USER_AGENT = "MoowoDemoBot/1.0 (+https://moowomedia.com)";
const PAGE_MS = 8_000;
const PAGE_BYTES = 1_500_000;
const PAGE_CHARS = 12_000;
const MAX_REDIRECTS = 3;

export class CrawlError extends Error {
  constructor(code, message = code) {
    super(message);
    this.code = code;
  }
}

// --- Network guard ---------------------------------------------------------------------------

// Separate lists: Node's BlockList matches IPv4 addresses against IPv4-mapped IPv6 rules.
const blockedV4 = new BlockList();
const blockedV6 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blockedV4.addSubnet(address, prefix, "ipv4");
for (const [address, prefix] of [
  ["::", 128], ["::1", 128], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["100::", 64], ["2001::", 23],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
]) blockedV6.addSubnet(address, prefix, "ipv6");

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !blockedV4.check(address, "ipv4");
  if (family === 6) return !blockedV6.check(address, "ipv6");
  return false;
}

// DNS lookup used for every connection: refuses names that resolve to any non-public address.
// Checking at connect time (not before fetching) also defeats DNS-rebinding tricks.
export function guardedLookup(hostname, options, callback, resolve = dnsLookup) {
  const opts = typeof options === "object" && options ? options : { family: options };
  resolve(hostname, { ...opts, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses?.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
      return callback(Object.assign(new Error(`Blocked address for ${hostname}`), { code: "EBLOCKED" }));
    }
    if (opts.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

let sharedDispatcher;
export const safeDispatcher = () =>
  (sharedDispatcher ??= new Agent({
    connect: { lookup: guardedLookup, timeout: PAGE_MS },
    headersTimeout: PAGE_MS,
    bodyTimeout: PAGE_MS,
  }));

// --- URLs ------------------------------------------------------------------------------------

// Turns what someone typed or said ("Joes Coffee dot com") into a safe https URL.
export function normalizeWebsite(input) {
  let text = String(input ?? "").trim().replace(/\s+dot\s+/gi, ".").replace(/\s+/g, "");
  if (!text) throw new CrawlError("invalid_url", "No website given.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new CrawlError("invalid_url", "That doesn't look like a website address.");
  }
  checkUrl(url);
  url.hash = "";
  return url;
}

function checkUrl(url) {
  if (!["http:", "https:"].includes(url.protocol)) throw new CrawlError("invalid_url", "Only web addresses work.");
  if (url.username || url.password || url.port) throw new CrawlError("invalid_url", "Unsupported address.");
  const host = url.hostname.toLowerCase();
  if (isIP(host) || host.startsWith("[")) throw new CrawlError("blocked", "Please give a domain name.");
  if (
    !host.includes(".") ||
    /(^|\.)(localhost|local|internal|home|lan|intranet|corp)$/.test(host)
  ) {
    throw new CrawlError("blocked", "That address isn't a public website.");
  }
}

const siteKey = (host) => host.toLowerCase().replace(/^www\./, "");

// --- Fetching --------------------------------------------------------------------------------

async function readCapped(body, maxBytes) {
  if (!body) return "";
  const chunks = [];
  let size = 0;
  for await (const chunk of body) {
    chunks.push(chunk);
    size += chunk.byteLength;
    if (size >= maxBytes) break; // Keep what we have; a partial page is still useful.
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).subarray(0, maxBytes));
}

async function fetchCapped(startUrl, { fetchImpl, dispatcher, deadline, now, accept, maxBytes, types }) {
  let url = new URL(startUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    checkUrl(url);
    const remaining = deadline - now();
    if (remaining <= 0) throw new CrawlError("timeout", "The website took too long to respond.");
    let response;
    try {
      response = await fetchImpl(url, {
        dispatcher,
        redirect: "manual",
        headers: { "User-Agent": USER_AGENT, Accept: accept },
        signal: AbortSignal.timeout(Math.min(PAGE_MS, remaining)),
      });
    } catch (error) {
      const code = error?.cause?.code ?? error?.code;
      if (code === "EBLOCKED") throw new CrawlError("blocked", "That address isn't a public website.");
      if (error?.name === "TimeoutError") throw new CrawlError("timeout", "The website took too long to respond.");
      throw new CrawlError("unreachable", "I couldn't reach that website.");
    }
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel?.().catch?.(() => {});
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel?.().catch?.(() => {});
      throw new CrawlError(`http_${response.status}`, "That website returned an error.");
    }
    const type = response.headers.get("content-type") || "";
    if (types && !types.test(type)) {
      await response.body?.cancel?.().catch?.(() => {});
      throw new CrawlError("not_html", "That address isn't a web page.");
    }
    return { url, body: await readCapped(response.body, maxBytes) };
  }
  throw new CrawlError("too_many_redirects", "That website redirects too many times.");
}

// --- robots.txt ------------------------------------------------------------------------------

export function parseRobots(text, agent = "moowodemobot") {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const match = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!match) continue;
    const [, field, value] = match;
    const key = field.toLowerCase();
    if (key === "user-agent") {
      if (!lastWasAgent) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (current && (key === "allow" || key === "disallow") && value) current.rules.push({ allow: key === "allow", path: value });
    }
  }
  const mine = groups.filter((group) => group.agents.some((name) => name !== "*" && agent.includes(name)));
  const rules = (mine.length ? mine : groups.filter((group) => group.agents.includes("*"))).flatMap((group) => group.rules);
  const toRegex = (path) =>
    new RegExp(`^${path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")}`);
  const compiled = rules.map((rule) => ({ ...rule, regex: toRegex(rule.path), length: rule.path.length }));
  return {
    allows(path) {
      let best = null;
      for (const rule of compiled) {
        if (rule.regex.test(path) && (!best || rule.length > best.length || (rule.length === best.length && rule.allow))) best = rule;
      }
      return !best || best.allow;
    },
  };
}

async function loadRobots(origin, deps) {
  try {
    const { body } = await fetchCapped(new URL("/robots.txt", origin), {
      ...deps,
      accept: "text/plain",
      maxBytes: 200_000,
      types: /text\/plain/,
    });
    return parseRobots(body);
  } catch {
    return parseRobots("");
  }
}

// --- Extraction ------------------------------------------------------------------------------

const FIELDS = [
  "name", "alternateName", "description", "slogan", "telephone", "email", "priceRange", "servesCuisine",
  "openingHours", "areaServed", "paymentAccepted", "currenciesAccepted", "url",
];

function summarizeJsonLd(node, out) {
  if (!node || typeof node !== "object" || out.length >= 6) return;
  if (Array.isArray(node)) return node.forEach((item) => summarizeJsonLd(item, out));
  if (node["@graph"]) summarizeJsonLd(node["@graph"], out);
  const type = [].concat(node["@type"] ?? []).join(", ");
  if (!type || /^(WebSite|WebPage|BreadcrumbList|ImageObject|SearchAction|ListItem|SiteNavigationElement|ReadAction)$/i.test(type)) return;
  const entry = { type };
  for (const field of FIELDS) {
    const value = node[field];
    if (value != null && value !== "") entry[field] = typeof value === "object" ? JSON.stringify(value).slice(0, 300) : String(value).slice(0, 300);
  }
  const address = node.address;
  if (address) {
    entry.address = typeof address === "string"
      ? address
      : [address.streetAddress, address.addressLocality, address.addressRegion, address.postalCode, address.addressCountry]
          .flat()
          .filter((part) => typeof part === "string")
          .join(", ");
  }
  const hours = [].concat(node.openingHoursSpecification ?? []);
  if (hours.length) {
    entry.hours = hours
      .map((spec) => `${[].concat(spec.dayOfWeek ?? []).map((day) => String(day).split("/").pop()).join(" ")} ${spec.opens ?? ""}-${spec.closes ?? ""}`.trim())
      .join("; ")
      .slice(0, 400);
  }
  if (Object.keys(entry).length > 1) out.push(entry);
}

// Whole words only ("store" shouldn't match "storefront-t-shirt").
const LINK_WORDS = [
  [/\b(about|about-us|our-story|story|who-we-are|team)\b/, 5],
  [/\b(services?|what-we-do|solutions|treatments|classes|programs?)\b/, 6],
  [/\b(menus?|products|shop|store|collections|catalog)\b/, 6],
  [/\b(pric(e|es|ing)|rates|packages|plans)\b/, 6],
  [/\b(faqs?|questions|help)\b/, 5],
  [/\b(contact|contact-us|locations?|hours|visit|find-us|directions)\b/, 5],
  [/\b(book|booking|reserv(e|ations?)|appointments?|schedule|order|catering)\b/, 4],
];
const SKIP_LINK = /\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mp3|docx?|xlsx?)$|\/(cart|checkout|login|signin|sign-in|account|wp-admin|wp-login|privacy|terms|legal|cookie)/i;

export function rankLinks(links, host, limit = 5) {
  const seen = new Set();
  return links
    .map((link) => {
      const url = new URL(link.url);
      // Judge a page by its own name and link text, not its folder: "/collections/storefront-t-shirt"
      // is a product, while "/pages/about-us" is still an about page.
      const name = url.pathname.split("/").filter(Boolean).pop() ?? "";
      const haystack = `${name} ${link.text}`.toLowerCase();
      const score = LINK_WORDS.reduce((total, [pattern, weight]) => total + (pattern.test(haystack) ? weight : 0), 0);
      return { url: url.href, path: url.pathname.replace(/\/$/, "") || "/", score, depth: url.pathname.split("/").filter(Boolean).length };
    })
    .filter((link) => link.score > 0 && link.path !== "/" && !SKIP_LINK.test(link.path))
    .filter((link) => siteKey(new URL(link.url).hostname) === siteKey(host))
    .sort((a, b) => b.score - a.score || a.depth - b.depth)
    .filter((link) => (seen.has(link.path) ? false : seen.add(link.path)))
    .slice(0, limit)
    .map((link) => link.url);
}

export function extractPage(html, pageUrl) {
  const $ = cheerio.load(html);
  const structured = [];
  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      summarizeJsonLd(JSON.parse($(element).text()), structured);
    } catch {}
  });
  const meta = (selector) => ($(selector).attr("content") || "").trim();
  const title = $("title").first().text().replace(/\s+/g, " ").trim();
  const description = meta('meta[name="description"]') || meta('meta[property="og:description"]');
  const siteName = meta('meta[property="og:site_name"]') || meta('meta[name="application-name"]');

  const links = [];
  const phones = new Set();
  const emails = new Set();
  $("a[href]").each((_, element) => {
    const href = ($(element).attr("href") || "").trim();
    if (href.startsWith("tel:")) return void phones.add(decodeURIComponent(href.slice(4)).trim());
    if (href.startsWith("mailto:")) return void emails.add(decodeURIComponent(href.slice(7).split("?")[0]).trim());
    try {
      const url = new URL(href, pageUrl);
      if (!["http:", "https:"].includes(url.protocol)) return;
      url.hash = "";
      links.push({ url: url.href, text: $(element).text().replace(/\s+/g, " ").trim().slice(0, 80) });
    } catch {}
  });

  $("script, style, noscript, svg, iframe, template, canvas, form select").remove();
  const headings = $("h1, h2, h3")
    .map((_, element) => $(element).text().replace(/\s+/g, " ").trim())
    .get()
    .filter(Boolean)
    .slice(0, 30);
  $("br").replaceWith("\n");
  $("p, div, li, h1, h2, h3, h4, h5, h6, tr, td, th, dd, dt, section, article, header, footer, address, blockquote, figcaption").append("\n");
  const seen = new Set();
  const text = $("body")
    .text()
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 1 && (seen.has(line) ? false : seen.add(line)))
    .join("\n")
    .slice(0, PAGE_CHARS);

  return {
    url: pageUrl.toString(),
    title,
    description,
    siteName,
    headings,
    text,
    structured,
    phones: [...phones].slice(0, 5),
    emails: [...emails].slice(0, 5),
    links,
  };
}

// --- Crawl -----------------------------------------------------------------------------------

export async function crawlSite(input, {
  fetchImpl = undiciFetch,
  dispatcher = fetchImpl === undiciFetch ? safeDispatcher() : undefined,
  now = Date.now,
  maxPages = 6,
  totalMs = 25_000,
} = {}) {
  const start = normalizeWebsite(input);
  const deps = { fetchImpl, dispatcher, now, deadline: now() + totalMs };
  const pageOptions = { ...deps, accept: "text/html,application/xhtml+xml", maxBytes: PAGE_BYTES, types: /text\/html|application\/xhtml\+xml/i };

  let robots = await loadRobots(start.origin, deps);
  if (!robots.allows(start.pathname)) throw new CrawlError("robots", "That website asks automated tools not to read it.");
  const home = await fetchCapped(start, pageOptions);
  if (home.url.origin !== start.origin) robots = await loadRobots(home.url.origin, deps);
  const host = home.url.hostname;
  const first = extractPage(home.body, home.url);
  const pages = [first];

  const queue = rankLinks(first.links, host, maxPages - 1).filter((url) => robots.allows(new URL(url).pathname));
  const worker = async () => {
    while (queue.length && now() < deps.deadline - 1_000) {
      const next = queue.shift();
      try {
        const page = await fetchCapped(next, pageOptions);
        if (siteKey(page.url.hostname) === siteKey(host)) pages.push(extractPage(page.body, page.url));
      } catch {}
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  // Navigation and footers repeat on every page: keep each line once.
  const seen = new Set();
  const trimmed = pages.map((page) => ({
    url: page.url,
    title: page.title,
    text: page.text
      .split("\n")
      .filter((line) => (seen.has(line) ? false : seen.add(line)))
      .join("\n"),
  }));
  return {
    finalUrl: home.url.href,
    host: siteKey(host),
    siteName: first.siteName,
    description: first.description,
    headings: first.headings,
    structured: pages.flatMap((page) => page.structured).slice(0, 6),
    phones: [...new Set(pages.flatMap((page) => page.phones))].slice(0, 5),
    emails: [...new Set(pages.flatMap((page) => page.emails))].slice(0, 5),
    pages: trimmed,
    chars: trimmed.reduce((total, page) => total + page.text.length, 0),
  };
}
