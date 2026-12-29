import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/assets/img");
  eleventyConfig.addPassthroughCopy("src/assets/fonts");
  eleventyConfig.addPassthroughCopy("src/assets/js");
  eleventyConfig.addPassthroughCopy("src/assets/css");
  eleventyConfig.addPassthroughCopy({ CNAME: "CNAME" });

  eleventyConfig.addWatchTarget("src/assets/");

  // Appends a short content hash to a CSS/JS URL, so a deploy that changes the
  // file also changes its URL. Without this, GitHub Pages' 10-minute asset
  // cache (and any browser heuristic) can serve a previous deploy's stylesheet
  // against the new HTML, which is how two buttons shipped as bare cyan text.
  eleventyConfig.addFilter("asset", (path) => {
    const hash = createHash("md5").update(readFileSync("src" + path)).digest("hex").slice(0, 8);
    return path + "?v=" + hash;
  });

  // Rebuilt on every push, so the footer year stays current.
  eleventyConfig.addGlobalData("buildYear", () => new Date().getFullYear());

  // 79.99 -> "79.99"; keeps trailing zeros so a price never renders as "$19.9".
  eleventyConfig.addFilter("money", (n) =>
    Number(n).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );

  eleventyConfig.addFilter("percentOff", (now, was) =>
    Math.round((1 - Number(now) / Number(was)) * 100)
  );

  // Product pages show ONLY reviews whose product field matches, tier 3 first,
  // capped at six. No fill from the general pool: a product with none renders
  // no reviews section at all.
  eleventyConfig.addFilter("reviewsFor", (reviews, slug, maximum = 6) =>
    reviews
      .filter((r) => r.product === slug)
      .sort((a, b) => b.tier - a.tier)
      .slice(0, maximum)
  );

  // The one Product block on a product page. Price and rating must sit in the
  // SAME object: as two blocks they read as two products, one with no price and
  // one with no offer, and Google shows stars for neither. Ratings and reviews
  // are this product's own, and only ones that are visible on the page.
  eleventyConfig.addFilter("productSchema", (product, site, rating, reviews, canonical) => {
    const img = (src) => `${site.url}/assets/img/${src}.jpg`;
    const schema = {
      "@context": "https://schema.org",
      "@type": "Product",
      "@id": canonical + "#product",
      name: product.name,
      description: product.tagline,
      category: product.kind,
      sku: product.payhipId || product.slug,
      brand: { "@type": "Brand", name: site.siteName },
      image: product.images.map((i) => img(i.src)),
      offers: {
        "@type": "Offer",
        url: canonical,
        price: product.priceNow,
        priceCurrency: "USD",
        itemCondition: "https://schema.org/NewCondition",
        availability: "https://schema.org/" + (product.status === "live" ? "InStock" : "PreOrder"),
        seller: { "@type": "Organization", "@id": site.url + "/#organization", name: site.siteName },
      },
    };
    if (rating) {
      schema.aggregateRating = {
        "@type": "AggregateRating",
        ratingValue: rating.averageOutOf5,
        bestRating: 5,
        worstRating: 1,
        ratingCount: rating.ratedCount,
        reviewCount: rating.reviewCount,
      };
      schema.review = reviews.filter((r) => typeof r.score === "number").map((r) => ({
        "@type": "Review",
        author: { "@type": "Person", name: r.name },
        reviewBody: r.text,
        reviewRating: { "@type": "Rating", ratingValue: r.score, bestRating: 10, worstRating: 1 },
      }));
    }
    return schema;
  });

  // Every product but the one on the page, for "More from the collection".
  eleventyConfig.addFilter("exceptSlug", (products, slug) => products.filter((p) => p.slug !== slug));

  // "Shop: game passes, ..." -> its label and the rest, so an includes list can
  // be scanned by label. An item with no label comes back whole.
  eleventyConfig.addFilter("labelled", (item) => {
    const at = item.indexOf(": ");
    return at > 0 && at < 40 ? { label: item.slice(0, at), text: item.slice(at) } : { text: item };
  });

  // Reviews of an earlier version, named in products.json previousReviews and
  // always rendered under that version's label. They never feed ratingFor, so
  // the newer product shows no stars and emits no AggregateRating from them.
  eleventyConfig.addFilter("previousReviewsFor", (reviews, previous) => {
    if (!previous) return [];
    return previous.names.map((name) => {
      const found = reviews.find((r) => r.product === previous.slug && r.name === name);
      if (!found) throw new Error(`previousReviews: no ${previous.slug} review by ${name}`);
      return found;
    });
  });

  // Per-product rating for a product page's AggregateRating and its visible
  // stars. Null when the product has no reviews, so no rating is emitted.
  eleventyConfig.addFilter("ratingFor", (reviews, slug) => {
    const own = reviews.filter((r) => r.product === slug);
    const rated = own.filter((r) => typeof r.score === "number");
    if (!own.length || !rated.length) return null;
    const avg10 = rated.reduce((t, r) => t + r.score, 0) / rated.length;
    const round1 = (n) => Math.round(n * 10) / 10;
    const averageOutOf5 = round1(avg10 / 2);
    return {
      reviewCount: own.length,
      ratedCount: rated.length,
      averageOutOf10: round1(avg10),
      averageOutOf5,
      fillPercent: Math.round((averageOutOf5 / 5) * 100),
    };
  });

  eleventyConfig.addFilter("whereTier", (reviews, tier) =>
    reviews.filter((r) => r.tier === tier)
  );

  // Joins two review lists for the marquee, which draws from tier 3 then tier 2.
  eleventyConfig.addFilter("concatList", (a, b) => (a || []).concat(b || []));

  // Tier 3, with a named opening trio pulled to the front so the first frame of
  // the rotator is deterministic (and identical in the HTML every build).
  eleventyConfig.addFilter("rotatorOrder", (reviews, openingNames) => {
    const tier3 = reviews.filter((r) => r.tier === 3);
    const opening = openingNames
      .map((name) => tier3.find((r) => r.name === name))
      .filter(Boolean);
    if (opening.length !== openingNames.length) {
      const missing = openingNames.filter(
        (n) => !tier3.some((r) => r.name === n)
      );
      throw new Error(
        `rotatorOrder: opening review(s) not found in tier 3: ${missing.join(", ")}`
      );
    }
    const rest = tier3.filter((r) => !opening.includes(r));
    return opening.concat(rest);
  });

  // FAQ front matter -> schema.org Question/Answer entries, so the copy is
  // written once and the structured data cannot drift from the page.
  eleventyConfig.addFilter("faqSchema", (items) =>
    (items || []).map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    }))
  );

  // Display order comes from the explicit "order" integer in products.json,
  // so reordering the file cannot silently reorder the storefront.
  eleventyConfig.addFilter("byOrder", (list) =>
    [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
  );

  eleventyConfig.addFilter("findBySlug", (products, slug) =>
    products.find((p) => p.slug === slug)
  );

  // Absolute URL for canonicals, og tags and JSON-LD.
  eleventyConfig.addFilter("absolute", (path, base) => new URL(path, base).href);

  // JSON-LD is injected inside a <script> element, so "<" has to be escaped or a
  // "</script>" inside review text would close the block early. U+2028 and
  // U+2029 are valid JSON but illegal raw in a JS string literal, so they go too.
  eleventyConfig.addFilter("jsonld", (value) =>
    JSON.stringify(value)
      .replace(/</g, "\\u003c")
      .split(" ")
      .join("\\u2028")
      .split(" ")
      .join("\\u2029")
  );

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
    templateFormats: ["njk", "md", "html"],
  };
}
