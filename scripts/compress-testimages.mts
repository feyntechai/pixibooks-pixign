import { readdirSync, statSync, renameSync, unlinkSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

// Resize-to-print-spec for testimages/. Largest book size we ship is A4 landscape
// (~8.27" × 11.69") at 300 DPI = ~2481 × 3507 px. We target 2500 px on the longer edge,
// JPEG quality 85, mozjpeg progressive. PNGs become JPEGs (we don't need transparency
// for photo content). Originals are backed up to testimages/_originals/ on first run.

const SRC_DIR = "testimages";
const BACKUP_DIR = join(SRC_DIR, "_originals");
const MAX_LONG_EDGE = 2500;
const JPEG_QUALITY = 85;

if (!existsSync(BACKUP_DIR)) mkdirSync(BACKUP_DIR, { recursive: true });

const files = readdirSync(SRC_DIR).filter((f) => /\.(jpe?g|png|webp|heic|heif)$/i.test(f));
let beforeBytes = 0;
let afterBytes = 0;

for (const file of files) {
  const src = join(SRC_DIR, file);
  const stat = statSync(src);
  if (!stat.isFile()) continue;
  beforeBytes += stat.size;

  // Back up the original.
  const backup = join(BACKUP_DIR, file);
  if (!existsSync(backup)) {
    renameSync(src, backup);
  } else {
    // Already backed up — source must have been re-emitted by a prior partial run.
    unlinkSync(src);
  }

  // Output: same basename, but force .jpg extension since we always emit JPEG.
  const baseNoExt = file.replace(/\.(jpe?g|png|webp|heic|heif)$/i, "");
  const out = join(SRC_DIR, `${baseNoExt}.jpg`);

  await sharp(backup)
    .rotate() // honour EXIF orientation
    .resize({ width: MAX_LONG_EDGE, height: MAX_LONG_EDGE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true, progressive: true })
    .toFile(out);

  const afterStat = statSync(out);
  afterBytes += afterStat.size;
  const beforeKb = Math.round(stat.size / 1024);
  const afterKb = Math.round(afterStat.size / 1024);
  const pct = Math.round((1 - afterStat.size / stat.size) * 100);
  console.log(`  ${file.padEnd(60)}  ${String(beforeKb).padStart(6)} KB → ${String(afterKb).padStart(5)} KB  (-${pct}%)`);
}

const beforeMb = (beforeBytes / 1024 / 1024).toFixed(1);
const afterMb = (afterBytes / 1024 / 1024).toFixed(1);
const totalPct = Math.round((1 - afterBytes / beforeBytes) * 100);
console.log(`\nTotal: ${beforeMb} MB → ${afterMb} MB  (-${totalPct}%)`);
console.log(`Originals backed up in ${BACKUP_DIR}/ (gitignored).`);
