// Moves the source screenshots into src/assets/img as an optimised JPG fallback
// plus a WebP primary. Run once via `npm run images`; outputs are committed.
import sharp from "sharp";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const SRC = "_source-images";
const OUT = "src/assets/img";
mkdirSync(OUT, { recursive: true });

// The gallery stage is a fixed 16:9 frame with object-fit: cover, so a master
// that is not 16:9 would lose its top and bottom (where the section headings
// sit). Those are letterboxed onto a 16:9 canvas in the stage's own
// --surface-raised colour instead, which also flattens their transparent
// rounded corners. Output keeps the master's width; nothing is upscaled.
const STAGE_BG = "#141C30";

// source file -> output basename, or { out, letterbox: true }
const SHOTS = {
  "JumpTemplate1Main.jpg": "jump-for-template-1",
  "JumpTemplate1_2.jpg": "jump-for-template-2",
  "JumpTemplate1_3.png": "jump-for-template-3",
  "EssentialStudUiPackMain.jpg": "essential-stud-ui-1",
  "EssentialStudUiPack_2.jpg": "essential-stud-ui-2",
  "EssentialStudUiPack_3.jpg": "essential-stud-ui-3",
  "StudUiV2Main.jpg": "essential-stud-ui-v2-1",
  "StudUiV2_Overview.webp": { out: "essential-stud-ui-v2-2", letterbox: true },
  "StudUiV2_Shops.webp": { out: "essential-stud-ui-v2-3", letterbox: true },
  "StudUiV2_Rewards.webp": { out: "essential-stud-ui-v2-4", letterbox: true },
  "StudUiV2_Progression.webp": { out: "essential-stud-ui-v2-5", letterbox: true },
  "StudUiV2_GameAdmin.webp": { out: "essential-stud-ui-v2-6", letterbox: true },
  "StudUiV2_HUD.webp": { out: "essential-stud-ui-v2-7", letterbox: true },
  "StudUiV2_Scripted.webp": { out: "essential-stud-ui-v2-8", letterbox: true },
  "CartoonUiPackMain.jpg": "essential-cartoon-ui-1",
  "CartoonUiPack_2.jpg": "essential-cartoon-ui-2",
  "CartoonUiPack_3.jpg": "essential-cartoon-ui-3",
};


for (const [name, spec] of Object.entries(SHOTS)) {
  const { out: base, letterbox = false } = typeof spec === "string" ? { out: spec } : spec;
  const src = path.join(SRC, name);
  if (!existsSync(src)) { console.warn(`skip (missing): ${src}`); continue; }
  let img = sharp(src);
  let { width, height } = await img.metadata();
  if (letterbox) {
    height = Math.round((width * 9) / 16);
    img = sharp(await img.flatten({ background: STAGE_BG })
      .resize(width, height, { fit: "contain", background: STAGE_BG })
      .png().toBuffer());
  }
  await img.clone().jpeg({ quality: 82, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toFile(path.join(OUT, `${base}.jpg`));
  await img.clone().webp({ quality: 80, effort: 6 })
    .toFile(path.join(OUT, `${base}.webp`));
  console.log(`${src} -> ${base}.{jpg,webp} (${width}x${height})`);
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

// Wordmark: transparent PNG, keep alpha. Header/footer use the small one.
await sharp(path.join(SRC, "MainVTLogo.png")).png({ compressionLevel: 9, palette: true }).toFile(path.join(OUT, "vt-logo.png"));
await sharp(path.join(SRC, "MainVTLogo.png")).resize({ width: 160 }).webp({ quality: 92, alphaQuality: 100 })
  .toFile(path.join(OUT, "vt-logo.webp"));
console.log("MainVTLogo.png -> vt-logo.{png,webp}");

// Favicons are generated separately by tools/build-favicons.mjs from the nav
// logo file (src/assets/img/vt-logo.png), not from the archived master.


