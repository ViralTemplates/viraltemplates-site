// Moves the source screenshots into src/assets/img as an optimised JPG fallback
// plus a WebP primary. Run once via `npm run images`; outputs are committed.
import sharp from "sharp";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const SRC = "_source-images";
const OUT = "src/assets/img";
mkdirSync(OUT, { recursive: true });

// The gallery stage is a fixed 16:9 frame with object-fit: cover. The V2
// section shots are framed cards (a 6px navy border with rounded, transparent
// corners) and most are taller than 16:9, so as-is they would either lose
// their headings to the crop or sit in dark bars. `fill` makes them fill the
// stage instead, without cropping or squashing anything:
//   1. trim FRAME_INSET px off every edge, which removes the border and the
//      transparent corners;
//   2. widen (or, rarely, heighten) the canvas to exactly 16:9 by extending
//      the image's own edge pixels, then blur that whole layer — the shots'
//      backgrounds are already out-of-focus scenery, so it reads as more of it.
//      Some shots have a panel running into one edge; extending that edge
//      would smear the panel, so when one side carries far more detail than
//      the other (EDGE_BIAS), all the extension goes on the calm side;
//   3. lay the sharp image back on top, its seams feathered into the blur;
//   4. scale to the 1600x900 output.
const FRAME_INSET = 16;
const FILL_OUT = { width: 1600, height: 900 };
const FEATHER = 48;
const EDGE_BIAS = 2.5;

// Mean neighbour-pixel difference over a 12px strip: near zero on blurred
// scenery, high where a sharp UI panel meets the edge.
function edgeDetail(raw, w, h, axis, fromEnd) {
  const at = (x, y, c) => raw[(y * w + x) * 3 + c];
  const span = axis === "x" ? h : w;
  let sum = 0, n = 0;
  for (let i = 0; i < 12; i++) {
    for (let j = 1; j < span - 1; j++) {
      const [x, y] = axis === "x"
        ? [fromEnd ? w - 2 - i : i, j]
        : [j, fromEnd ? h - 2 - i : i];
      for (let c = 0; c < 3; c++) {
        sum += Math.abs(at(x, y, c) - at(x, y - 1, c)) + Math.abs(at(x + 1, y, c) - at(x, y, c));
      }
      n++;
    }
  }
  return sum / n;
}

// Splits `pad` between the two sides of one axis.
function split(pad, before, after) {
  if (after > before * EDGE_BIAS) return [pad, 0];
  if (before > after * EDGE_BIAS) return [0, pad];
  return [Math.floor(pad / 2), Math.ceil(pad / 2)];
}

async function fillToStage(src, { inset = FRAME_INSET, out = FILL_OUT } = {}) {
  const meta = await sharp(src).metadata();
  const w = meta.width - 2 * inset;
  const h = meta.height - 2 * inset;
  const ratio = out.width / out.height;
  const inner = await sharp(src)
    .extract({ left: inset, top: inset, width: w, height: h })
    .removeAlpha().png().toBuffer();

  // Extension needed on each axis to reach 16:9 (one of them is zero).
  const padX = Math.max(0, Math.round(h * ratio) - w);
  const padY = Math.max(0, Math.round(w / ratio) - h);
  const raw = await sharp(inner).raw().toBuffer();
  const [left, right] = padX
    ? split(padX, edgeDetail(raw, w, h, "x", false), edgeDetail(raw, w, h, "x", true))
    : [0, 0];
  const [top, bottom] = padY
    ? split(padY, edgeDetail(raw, w, h, "y", false), edgeDetail(raw, w, h, "y", true))
    : [0, 0];
  const ext = { left, right, top, bottom };
  const W = w + padX;
  const H = h + padY;

  const backdrop = await sharp(inner)
    .extend({ ...ext, extendWith: "copy" })
    .blur(28).png().toBuffer();

  // Alpha mask for the sharp layer: opaque, fading to clear across the last
  // FEATHER px of each side that borders an extension.
  // Feather only a side that borders an extension; a side left at the stage
  // edge stays sharp to the last pixel.
  const f = (e, len) => Math.min(FEATHER, e) / len;
  const stops = (a, b) => `<stop offset="0" stop-opacity="${a ? 0 : 1}"/><stop offset="${a}" stop-opacity="1"/>` +
    `<stop offset="${1 - b}" stop-opacity="1"/><stop offset="1" stop-opacity="${b ? 0 : 1}"/>`;
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
    `<defs><linearGradient id="x" x1="0" x2="1" y1="0" y2="0">${stops(f(left, w), f(right, w)).replace(/<stop /g, '<stop stop-color="#fff" ')}</linearGradient>` +
    `<linearGradient id="y" x1="0" x2="0" y1="0" y2="1">${stops(f(top, h), f(bottom, h)).replace(/<stop /g, '<stop stop-color="#fff" ')}</linearGradient>` +
    `<mask id="m"><rect width="100%" height="100%" fill="url(#y)"/></mask></defs>` +
    `<rect width="100%" height="100%" fill="url(#x)" mask="url(#m)"/></svg>`
  );
  const feathered = await sharp(inner).ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();

  const composed = await sharp(backdrop)
    .composite([{ input: feathered, left: ext.left, top: ext.top }])
    .png().toBuffer();
  return {
    img: sharp(composed).resize(out.width, out.height),
    note: `${meta.width}x${meta.height} -> trim ${w}x${h} -> fill ${W}x${H}, extend L${left} R${right} T${top} B${bottom}`,
  };
}

// source file -> output basename, or { out, fill: true }
const SHOTS = {
  "JumpTemplate1Main.jpg": "jump-for-template-1",
  "JumpTemplate1_2.jpg": "jump-for-template-2",
  "JumpTemplate1_3.png": "jump-for-template-3",
  "EssentialStudUiPackMain.jpg": "essential-stud-ui-1",
  "EssentialStudUiPack_2.jpg": "essential-stud-ui-2",
  "EssentialStudUiPack_3.jpg": "essential-stud-ui-3",
  "StudUiV2Main.png": "essential-stud-ui-v2-1",
  "StudUiV2_Overview.png": "essential-stud-ui-v2-2",
  "StudUiV2_Shops.png": "essential-stud-ui-v2-3",
  "StudUiV2_Rewards.png": "essential-stud-ui-v2-4",
  "StudUiV2_Progression.png": "essential-stud-ui-v2-5",
  "StudUiV2_GameAdmin.png": { out: "essential-stud-ui-v2-6", fill: true },
  "StudUiV2_HUD.png": "essential-stud-ui-v2-7",
  "StudUiV2_Scripted.png": "essential-stud-ui-v2-8",
  "CartoonUiPackMain.jpg": "essential-cartoon-ui-1",
  "CartoonUiPack_2.jpg": "essential-cartoon-ui-2",
  "CartoonUiPack_3.jpg": "essential-cartoon-ui-3",
};


for (const [name, spec] of Object.entries(SHOTS)) {
  const { out: base, fill = false } = typeof spec === "string" ? { out: spec } : spec;
  const src = path.join(SRC, name);
  if (!existsSync(src)) { console.warn(`skip (missing): ${src}`); continue; }
  let img = sharp(src);
  let { width, height } = await img.metadata();
  let note = `${width}x${height}`;
  if (fill) ({ img, note } = await fillToStage(src));
  await img.clone().jpeg({ quality: 82, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toFile(path.join(OUT, `${base}.jpg`));
  await img.clone().webp({ quality: 80, effort: 6 })
    .toFile(path.join(OUT, `${base}.webp`));
  console.log(`${src} -> ${base}.{jpg,webp} (${note})`);
}

// Smaller copies of every gallery image, so a page never downloads a 1920px
// file to fill a 70px thumbnail or a card: -thumb (320w) and -md (1120w).
{
  const products = JSON.parse(readFileSync("src/_data/products.json", "utf8"));
  const bases = products.flatMap((p) => p.images.map((i) => i.src));
  await Promise.all(bases.map(async (base) => {
    const full = sharp(path.join(OUT, `${base}.jpg`));
    await full.clone().resize(320, 180, { fit: "cover" }).webp({ quality: 74, effort: 6 }).toFile(path.join(OUT, `${base}-thumb.webp`));
    await full.clone().resize(1120, 630, { fit: "cover" }).webp({ quality: 80, effort: 6 }).toFile(path.join(OUT, `${base}-md.webp`));
  }));
  console.log(`${bases.length} gallery images -> -thumb.webp (320w), -md.webp (1120w)`);
}

// Bundle strip thumbnail (site.json "bundle"): the 512px square master goes
// out at 192x192, which is 2x the 96px frame it renders in, so nothing crops.
{
  const bundleSrc = path.join(SRC, "SmallerLogoUltimate.jpg");
  const thumb = sharp(bundleSrc).resize(192, 192, { fit: "cover" });
  await thumb.clone().jpeg({ quality: 82, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toFile(path.join(OUT, "ultimate-ui-pack.jpg"));
  await thumb.clone().webp({ quality: 80, effort: 6 })
    .toFile(path.join(OUT, "ultimate-ui-pack.webp"));
  console.log("SmallerLogoUltimate.jpg -> ultimate-ui-pack.{jpg,webp} (192x192)");
}

// Open Graph card: already 1200x630, just re-encode to trim weight.
await sharp(path.join(SRC, "MainLogo.jpg")).jpeg({ quality: 86, mozjpeg: true }).toFile(path.join(OUT, "og-default.jpg"));
console.log("MainLogo.jpg -> og-default.jpg");

// Per-product link preview (products.json ogImage): the 16:9 cover widened to
// the 1200x630 card shape rather than cropped, so its banner stays whole.
for (const [name, slug] of Object.entries({
  "StudUiV2Main.png": "essential-stud-ui-v2",
  "EssentialStudUiPackMain.jpg": "essential-stud-ui",
  "CartoonUiPackMain.jpg": "essential-cartoon-ui",
})) {
  const { img } = await fillToStage(path.join(SRC, name), { inset: 0, out: { width: 1200, height: 630 } });
  await img.jpeg({ quality: 86, mozjpeg: true }).toFile(path.join(OUT, `og-${slug}.jpg`));
  console.log(`${name} -> og-${slug}.jpg (1200x630)`);
}
// Jump For is a scene, not a framed banner: widening smears its edge, while the
// crop only trims sky and ground.
await sharp(path.join(SRC, "JumpTemplate1Main.jpg")).resize(1200, 630, { fit: "cover" })
  .jpeg({ quality: 86, mozjpeg: true }).toFile(path.join(OUT, "og-jump-for-template.jpg"));

// Wordmark: transparent PNG, keep alpha. Header/footer use the small one.
await sharp(path.join(SRC, "MainVTLogo.png")).png({ compressionLevel: 9, palette: true }).toFile(path.join(OUT, "vt-logo.png"));
await sharp(path.join(SRC, "MainVTLogo.png")).resize({ width: 160 }).webp({ quality: 92, alphaQuality: 100 })
  .toFile(path.join(OUT, "vt-logo.webp"));
console.log("MainVTLogo.png -> vt-logo.{png,webp}");

// Favicons are generated separately by tools/build-favicons.mjs from the nav
// logo file (src/assets/img/vt-logo.png), not from the archived master.


