// Post-build audit: SEO limits, heading order, JSON-LD validity, image
// attributes, script deferral and the Payhip loading rule. Run: npm run check
import fs from "node:fs";
import path from "node:path";

const pages = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith(".html")) pages.push(p);
  }
})("_site");

// Which pages sell something, and which carry a video, come from the product
// data itself, so releasing a product (status "soon" -> "live") or adding a
// video needs no edit here. A product that is not live has no buy button and
// must not load payhip.js.
const products = JSON.parse(fs.readFileSync("src/_data/products.json", "utf8"));
const pageOf = (url) => (url.match(/^\/([^/]+)\/index\.html$/) || [])[1];
const liveSlugs = new Set(products.filter((p) => p.status === "live").map((p) => p.slug));
const videoSlugs = new Set(products.filter((p) => p.video).map((p) => p.slug));

let fail = 0;
const bad = (m) => {
  console.log("  x " + m);
  fail++;
};

// A check that iterates an empty collection reports nothing and looks clean.
// Every loop below is preceded by a floor on what it is iterating.
const expect = (count, min, label) => {
  if (count < min) {
    bad(`${label}: found ${count}, expected at least ${min} — the check scope is wrong, not clean`);
    return false;
  }
  return true;
};

// Proves to Google Search Console that this site is the owner's. Removing it
// loses their access, so its absence fails the build. It is not a page either.
{
  const name = "google0073b130de9f7cfb.html";
  const at = pages.indexOf(path.join("_site", name));
  if (at === -1) bad("Google Search Console verification file missing: " + name);
  else if (fs.readFileSync(pages.splice(at, 1)[0], "utf8").trim() !== "google-site-verification: " + name) bad("Google verification file has the wrong contents");
}

// Redirect stubs are not pages: they are checked here and dropped from the rest.
const redirects = JSON.parse(fs.readFileSync("src/_data/redirects.json", "utf8"));
for (const { from, to } of redirects) {
  const stub = path.join("_site", from, "index.html");
  const at = pages.indexOf(stub);
  if (at === -1) { bad("redirect not built: " + from); continue; }
  pages.splice(at, 1);
  const html = fs.readFileSync(stub, "utf8");
  if (!html.includes(`content="0; url=${to}"`) || !html.includes(`rel="canonical" href="https://viraltemplates.co${to}"`)) bad("redirect malformed: " + from);
  if (!fs.existsSync(path.join("_site", to, "index.html"))) bad(`redirect ${from} points at a page that does not exist: ${to}`);
}

expect(pages.length, 8, "built HTML pages");

// Every indexable page is in the sitemap, and nothing else is.
{
  const sitemap = fs.readFileSync("_site/sitemap.xml", "utf8");
  const listed = [...sitemap.matchAll(/<loc>https:\/\/viraltemplates\.co(\/[^<]*)<\/loc>/g)].map((m) => m[1]).sort();
  const built = pages.map((p) => "/" + path.relative("_site", p).split(path.sep).join("/").replace(/index\.html$/, "")).filter((u) => u !== "/404.html").sort();
  if (!sitemap.startsWith("<?xml")) bad("sitemap.xml does not start with its XML declaration");
  if (listed.join() !== built.join()) bad(`sitemap lists ${listed.join(" ")}, built pages are ${built.join(" ")}`);
}

const descriptions = new Map();
const titles = new Map();

for (const file of pages.sort()) {
  const html = fs.readFileSync(file, "utf8");
  const url = "/" + path.relative("_site", file).split(path.sep).join("/");
  console.log("\n" + url);

  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
  console.log(`  title (${title.length}) ${title}`);
  if (!title) bad("no title");
  if (title.length > 60) bad("title over 60 chars");
  if (titles.has(title)) bad("duplicate title with " + titles.get(title));
  titles.set(title, url);

  const desc =
    (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
  console.log(`  desc  (${desc.length})`);
  if (!desc) bad("no meta description");
  if (!url.includes("404") && (desc.length < 140 || desc.length > 160)) {
    bad(`description ${desc.length} chars, want 140-160`);
  }
  if (descriptions.has(desc)) bad("duplicate description with " + descriptions.get(desc));
  descriptions.set(desc, url);

  const h1 = html.match(/<h1[^>]*>/g) || [];
  if (h1.length !== 1) bad(`${h1.length} <h1> elements`);

  const levels = [...html.matchAll(/<h([1-6])[^>]*>/g)].map((m) => Number(m[1]));
  for (let i = 1; i < levels.length; i++) {
    if (levels[i] > levels[i - 1] + 1) {
      bad(`heading level skip: h${levels[i - 1]} -> h${levels[i]}`);
    }
  }
  console.log("  headings " + levels.join(","));

  if (!html.includes('<link rel="canonical" href="https://viraltemplates.co')) {
    bad("no canonical");
  }
  // The logo card, unless the product names its own; the file must exist.
  const og = products.find((p) => p.slug === pageOf(url))?.ogImage?.src || "og-default";
  if (!html.includes(`og:image" content="https://viraltemplates.co/assets/img/${og}.jpg"`) ||
      !html.includes(`twitter:image" content="https://viraltemplates.co/assets/img/${og}.jpg"`) ||
      !fs.existsSync(`_site/assets/img/${og}.jpg`)) {
    bad("og:image or twitter:image wrong or missing, expected " + og);
  }
  if (html.includes('name="robots" content="noindex"') !== url.includes("404")) bad("noindex belongs on the 404 page and nowhere else");
  if (!html.includes('name="twitter:card" content="summary_large_image"')) {
    bad("twitter card missing");
  }

  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  const types = [];
  for (const [, body] of blocks) {
    try {
      types.push(JSON.parse(body)["@type"]);
    } catch (e) {
      bad("invalid JSON-LD: " + e.message);
    }
  }
  console.log("  json-ld " + types.join(", "));
  expect(blocks.length, 1, url + ": JSON-LD blocks");

  // One Product block per product page, holding both the offer and the rating.
  // Split across two blocks, neither is eligible for stars in search results.
  const productPage = products.find((p) => p.slug === pageOf(url));
  if (productPage) {
    const all = blocks.map(([, b]) => { try { return JSON.parse(b); } catch { return {}; } });
    const prod = all.filter((j) => j["@type"] === "Product");
    if (prod.length !== 1) bad(`${prod.length} Product JSON-LD blocks, expected 1`);
    if (prod[0]?.offers?.price !== productPage.priceNow) bad("Product JSON-LD price does not match products.json");
    if (Boolean(prod[0]?.aggregateRating) !== html.includes('class="rating buypanel__rating"')) bad("Product JSON-LD rating does not match the stars on the page");
    const visible = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    for (const r of prod[0]?.review || []) if (!visible.includes(r.author.name) || !visible.includes(r.reviewBody)) bad("review in JSON-LD but none on the page: " + r.author.name);
    if (all.some((j) => j["@type"] === "VideoObject" && j.uploadDate && j.duration) !== Boolean(productPage.video)) bad("VideoObject missing, incomplete or unexpected");
  }

  const isProduct = liveSlugs.has(pageOf(url));
  const hasPayhip = html.includes("payhip.com/payhip.js");
  if (hasPayhip !== isProduct) {
    bad(`payhip.js present=${hasPayhip}, product page=${isProduct}`);
  }

  // /custom/ sells nothing and never loads Payhip. The rule above already
  // covers it as a non-product page; this names the page so the failure reads
  // as the intent it breaks, and catches any other reference to the script.
  if (url === "/custom/index.html" && /payhip\.js/i.test(html)) {
    bad("payhip.js referenced on /custom/");
  }

  if (html.includes('href="#"')) bad('href="#" found');

  // Every Payhip buy button keeps its overlay wiring and links to
  // payhip.com/buy?link= with the same id it carries in data-product. Nothing
  // may point at payhip.com/b/ directly any more (a different URL shape).
  const buyButtons = [...html.matchAll(/<a[^>]*payhip-buy-button[^>]*>/g)].map((m) => m[0]);
  if (isProduct) expect(buyButtons.length, 1, url + ": payhip buy buttons");
  for (const tag of buyButtons) {
    const id = (tag.match(/data-product="([^"]*)"/) || [])[1];
    const href = (tag.match(/href="([^"]*)"/) || [])[1];
    if (!id) bad("buy button without data-product: " + tag.slice(0, 90));
    if (!/data-theme="none"/.test(tag)) bad("buy button without data-theme=none: " + tag.slice(0, 90));
    const want = "https://payhip.com/buy?link=" + id;
    if (href !== want) bad("buy button href is " + href + ", expected " + want);
  }
  if (html.includes("payhip.com/b/")) bad("direct payhip.com/b/ link still present");

  // The stylesheet must block first paint. Loading it any other way (preload +
  // onload, media swap, after the body) shows every page unstyled for a moment.
  const head = html.slice(0, html.indexOf("</head>"));
  const sheets = [...head.matchAll(/<link\b[^>]*main\.css[^>]*>/g)].map((m) => m[0]);
  if (sheets.length !== 1 || !/\srel="stylesheet"/.test(sheets[0]) || /\s(onload|media)=/.test(sheets[0])) {
    bad("main.css is not one plain blocking stylesheet in <head>: page will flash unstyled");
  }

  // No page ships an iframe: a product video is a poster that links to YouTube
  // and is swapped for a youtube-nocookie player on click.
  const iframes = [...html.matchAll(/<iframe\b[^>]*>/g)];
  if (iframes.length) bad(`${iframes.length} iframe(s) in the HTML, expected none until the visitor plays the video`);
  const owner = products.find((p) => p.slug === pageOf(url));
  const posters = [...html.matchAll(/<a\b[^>]*data-video-id="([^"]*)"[^>]*>/g)];
  if (posters.length !== (videoSlugs.has(pageOf(url)) ? 1 : 0)) {
    bad(`${posters.length} video poster(s), expected ${videoSlugs.has(pageOf(url)) ? 1 : 0}`);
  }
  for (const [tag, id] of posters) {
    if (id !== owner.video || !tag.includes(`href="https://www.youtube.com/watch?v=${owner.video}"`)) bad("video poster does not match products.json: " + tag.slice(0, 120));
    if (!/data-video-title="[^"]+"/.test(tag)) bad("video poster without a title");
  }

  // A product page opens on its cover image, never on the video, and every
  // slide has a thumbnail.
  if (owner) {
    const slideTags = [...html.matchAll(/<div class="ffcar__slide"[^>]*>/g)].map((m) => m[0]);
    if (!slideTags.length || /data-video/.test(slideTags[0]) || !/data-active="true"/.test(slideTags[0])) bad("gallery does not open on the cover image");
    const want = owner.images.length + (owner.video ? 1 : 0);
    const thumbCount = html.split("data-thumb ").length - 1;
    if (slideTags.length !== want || (want > 1 && thumbCount !== want)) bad(`gallery has ${slideTags.length} slides and ${thumbCount} thumbnails, expected ${want}`);
  }

  // A page with no images passes the attribute loop trivially, so the count is
  // asserted first. The 404 page legitimately has none.
  const imgTags = [...html.matchAll(/<img\b[^>]*>/g)];
  if (!url.includes("404")) expect(imgTags.length, 1, url + ": images");
  for (const [tag] of imgTags) {
    if (!/\swidth=/.test(tag) || !/\sheight=/.test(tag)) {
      bad("img without width/height: " + tag.slice(0, 80));
    }
    if (!/\salt=/.test(tag)) bad("img without alt: " + tag.slice(0, 80));
  }

  // Likewise: every page loads at least nav.js and reveal.js.
  const scriptTags = [...html.matchAll(/<script\b[^>]*\ssrc=[^>]*>/g)];
  expect(scriptTags.length, 1, url + ": external scripts");
  for (const [tag] of scriptTags) {
    if (!/\sdefer\b/.test(tag)) bad("script not deferred: " + tag);
  }

  // Backstop only — the authoritative check runs against main.css in
  // check-content.mjs. Word-bounded so "absorb" cannot trip "orb". Scoped to
  // what can draw an effect (<style> blocks, style and class attributes), so
  // product copy such as a "particle toggles" settings line is not a hit.
  const styleSurface = [...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>|\s(?:style|class)="[^"]*"/g)]
    .map((m) => m[0]).join("\n");
  for (const [label, re] of Object.entries({
    "inline glassmorphism": /backdrop-filter:\s*blur/i,
    "orb": /\borbs?\b/i,
    "particle": /\bparticles?\b/i,
    "spotlight": /\bspotlight\b/i,
    "noise grain": /\bnoise\b/i,
  })) {
    if (re.test(styleSurface)) bad("forbidden artefact referenced inline: " + label);
  }
}

console.log("\n" + (fail ? fail + " PROBLEM(S)" : "ALL CHECKS PASSED"));
process.exit(fail ? 1 : 0);
