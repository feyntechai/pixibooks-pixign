// generate-covers.js
// Run: node generate-covers.js
// Requires: npm install sharp @resvg/resvg-js

const sharp = require("sharp");
const { Resvg } = require("@resvg/resvg-js");
const fs = require("fs");
const path = require("path");

// ─── CONFIG ───────────────────────────────────────────────
const COVER_WIDTH = 1400;
const COVER_HEIGHT = 2000;
const OUTPUT_DIR = "./output";
const COVERS_DIR = "./covers";

// ─── TITLES PER CATEGORY (index matches file order in folder) ───
const CATEGORY_TITLES = {
  travel: [],
  wedding: [
    "Always You",
    "Our Love Story",
    "Forever & Always",
    "Two Become One",
    "The Big Day",
  ],
  pregnancy: [
    "A New Chapter",
    "Growing With Love",
    "Before You Arrived",
    "The Journey Begins",
    "Bloom",
  ],
  family: [
    "Us, Always",
    "Home Is Us",
    "Together We Are",
    "Our Little World",
    "Family First",
  ],
  birthday: [
    "Celebrate You",
    "Another Year, Another Adventure",
    "Cheers To Us",
    "The Year We Turned",
    "Let's Party",
  ],
  anniversary: [
    "Still Us",
    "Then & Now",
    "Love, Revisited",
    "Years Well Spent",
    "Our Story Continues",
  ],
  everyday: [
    "Everyday Magic",
    "The Little Things",
    "Ordinary Days",
    "Slow Mornings",
    "Moments Like These",
  ],
  baby: [
    "Baby's First Year",
    "Little One",
    "From The Very Start",
    "Our Tiny Human",
    "The First 365",
  ],
};

// ─── COLOR PALETTES PER CATEGORY ───
const CATEGORY_STYLES = {
  travel: {
    bg: ["#F2C4CE", "#FFE8A3", "#C8E6F5", "#D4EAC8", "#F5D6C8", "#E8D5F5"],
    titleColor: "#FFFFFF",
    yearColor: "#FF4D8D",
    font: "bold",
    titleSize: 180,
    layout: "travel", // big city name top, illustration center, year bottom
  },
  wedding: {
    bg: "#FFF0F5",
    titleColor: "#8B3A5A",
    accentColor: "#D4899A",
    titleSize: 90,
    subtitleSize: 48,
    layout: "elegant",
  },
  pregnancy: {
    bg: "#FFF8F0",
    titleColor: "#7A4E3E",
    accentColor: "#E8B89A",
    titleSize: 88,
    layout: "soft",
  },
  family: {
    bg: "#F0F5FF",
    titleColor: "#3A5A8B",
    accentColor: "#8AAAD4",
    titleSize: 88,
    layout: "warm",
  },
  birthday: {
    bg: "#FFFBF0",
    titleColor: "#8B6A00",
    accentColor: "#F5C842",
    titleSize: 88,
    layout: "fun",
  },
  anniversary: {
    bg: "#F5F0FF",
    titleColor: "#5A3A8B",
    accentColor: "#A889D4",
    titleSize: 88,
    layout: "romantic",
  },
  everyday: {
    bg: "#F0FFF5",
    titleColor: "#2D6B4A",
    accentColor: "#7AC4A0",
    titleSize: 88,
    layout: "minimal",
  },
  baby: {
    bg: "#FFF5F0",
    titleColor: "#8B4A3A",
    accentColor: "#F5B8A0",
    titleSize: 88,
    layout: "soft",
  },
};

// ─── TRAVEL BOOK COLOR PICKER ───
function getTravelBg(index) {
  const colors = CATEGORY_STYLES.travel.bg;
  return colors[index % colors.length];
}

// ─── CONVERT SVG TO PNG BUFFER ───
async function svgToPngBuffer(svgPath, targetW, targetH) {
  let svgContent = fs.readFileSync(svgPath, "utf8");
  // fix missing viewBox if needed
  if (!svgContent.includes("viewBox") && svgContent.includes("<svg")) {
    svgContent = svgContent.replace("<svg", `<svg viewBox="0 0 800 600"`);
  }
  const resvg = new Resvg(svgContent, {
    fitTo: { mode: "width", value: targetW },
  });
  const pngData = resvg.render();
  return pngData.asPng();
}

// ─── GENERATE SVG COVER LAYOUT ───
function buildCoverSVG({ category, title, year, bgColor, titleColor, accentColor, titleSize, layout }) {
  const w = COVER_WIDTH;   // 1400
  const h = COVER_HEIGHT;  // 2000

  if (layout === "travel") {
    // Travel: title at top, year just below, illustration fills the middle
    // Text block ends around y=320, illustration starts at y=400
    return `
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${bgColor}"/>

  <!-- City name - bold, large but not overflowing -->
  <text x="${w / 2}" y="160"
    font-family="'Helvetica Neue', Arial, sans-serif"
    font-weight="900"
    font-size="160"
    fill="${titleColor}"
    text-anchor="middle"
    dominant-baseline="middle"
    letter-spacing="-3">
    ${title.toUpperCase()}
  </text>

  <!-- Year - same color family as title, just lighter/smaller -->
  <text x="${w / 2}" y="265"
    font-family="'Helvetica Neue', Arial, sans-serif"
    font-weight="600"
    font-size="64"
    fill="${titleColor}"
    opacity="0.45"
    text-anchor="middle">
    ${year}
  </text>

  <!-- Thin divider line between text and illustration -->
  <rect x="80" y="310" width="${w - 160}" height="2" fill="${titleColor}" opacity="0.12"/>

  <!-- ILLUSTRATION ZONE: y=340 to y=1820, centered -->
  <!-- compositor places the image here -->

  <!-- Bottom bar -->
  <rect x="0" y="${h - 110}" width="${w}" height="110" fill="${titleColor}" opacity="0.06"/>
  <text x="${w / 2}" y="${h - 42}"
    font-family="'Helvetica Neue', Arial, sans-serif"
    font-weight="400"
    font-size="26"
    fill="${titleColor}"
    text-anchor="middle"
    opacity="0.35"
    letter-spacing="8">
    PIXIBOOKS
  </text>
</svg>`;
  }

  // ─── NON-TRAVEL: elegant layout ───
  // Text block: top line y=90, title y=185, bottom line y=240
  // Illustration starts at y=290, goes to ~y=1820
  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${bgColor}"/>

  <!-- Top decorative line -->
  <rect x="80" y="90" width="${w - 160}" height="1.5" fill="${accentColor}" opacity="0.5"/>

  <!-- Title -->
  <text x="${w / 2}" y="185"
    font-family="Georgia, 'Times New Roman', serif"
    font-weight="normal"
    font-size="${titleSize}"
    fill="${titleColor}"
    text-anchor="middle"
    dominant-baseline="middle">
    ${title}
  </text>

  <!-- Bottom decorative line under title -->
  <rect x="80" y="245" width="${w - 160}" height="1.5" fill="${accentColor}" opacity="0.4"/>

  <!-- ILLUSTRATION ZONE: y=290 to y=1820 -->
  <!-- compositor places image here -->

  <!-- Bottom bar -->
  <rect x="0" y="${h - 110}" width="${w}" height="110" fill="${accentColor}" opacity="0.10"/>
  <text x="${w / 2}" y="${h - 42}"
    font-family="Georgia, serif"
    font-weight="normal"
    font-size="26"
    fill="${titleColor}"
    text-anchor="middle"
    opacity="0.45"
    letter-spacing="8">
    PIXIBOOKS
  </text>
</svg>`;
}

// ─── COMPOSITE COVER = background SVG + illustration PNG ───
async function generateCover({ svgIllusPath, title, category, outputPath, bgIndex, year }) {
  const style = CATEGORY_STYLES[category] || CATEGORY_STYLES.everyday;
  const isTravel = category === "travel";

  const bgColor     = isTravel ? getTravelBg(bgIndex) : style.bg;
  const titleColor  = isTravel ? "#1A1A1A" : style.titleColor;
  const accentColor = isTravel ? "#1A1A1A" : style.accentColor;
  const titleSize   = isTravel ? 160 : style.titleSize;
  const layout      = isTravel ? "travel" : style.layout;

  // 1. Render background SVG → PNG
  const coverSvg = buildCoverSVG({ category, title, year, bgColor, titleColor, accentColor, titleSize, layout });
  const bgBuffer = Buffer.from(coverSvg);
  const bgPng = await sharp(bgBuffer).resize(COVER_WIDTH, COVER_HEIGHT).png().toBuffer();

  // 2. Illustration size:
  //    Available zone: from y=340 (travel) or y=290 (other) down to y=1820
  //    That's ~1480px tall, 1400px wide with 60px padding each side = 1280px wide
  //    We render the illustration to fill this zone, maintaining aspect ratio via sharp
  const illusW = 1160;  // wide enough to fill the cover nicely
  const illusH = 1480;  // tall enough to fill the zone

  // Convert SVG illustration to PNG
  let illustrationPng;
  if (svgIllusPath.endsWith(".svg")) {
    illustrationPng = await svgToPngBuffer(svgIllusPath, illusW, illusH);
  } else {
    // PNG input — resize with sharp preserving aspect ratio
    illustrationPng = await sharp(svgIllusPath)
      .resize(illusW, illusH, { fit: "inside", withoutEnlargement: false })
      .png()
      .toBuffer();
  }

  // 3. Get actual rendered illustration dimensions (may be smaller than illusW x illusH due to aspect ratio)
  const illusMeta = await sharp(illustrationPng).metadata();
  const actualW = illusMeta.width;
  const actualH = illusMeta.height;

  // 4. Center horizontally, place vertically in the illustration zone
  const illusZoneTop  = isTravel ? 340 : 290;
  const illusZoneBot  = 1820;
  const illusZoneH    = illusZoneBot - illusZoneTop;

  // Center vertically within zone (illustration might not fill full zone height)
  const illusLeft = Math.floor((COVER_WIDTH - actualW) / 2);
  const illusTop  = illusZoneTop + Math.floor((illusZoneH - actualH) / 2);

  // 5. Composite
  await sharp(bgPng)
    .composite([{
      input: illustrationPng,
      top: Math.max(illusZoneTop + 20, illusTop), // never overlap text
      left: illusLeft,
    }])
    .png()
    .toFile(outputPath);

  console.log(`✅ Generated: ${outputPath}`);
}

// ─── MAIN ───────────────────────────────────────────────────
async function main() {
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const year = new Date().getFullYear().toString();
  const categories = fs.readdirSync(COVERS_DIR).filter(f =>
    fs.statSync(path.join(COVERS_DIR, f)).isDirectory()
  );

  for (const category of categories) {
    const catDir = path.join(COVERS_DIR, category);
    const outCatDir = path.join(OUTPUT_DIR, category);
    if (!fs.existsSync(outCatDir)) fs.mkdirSync(outCatDir, { recursive: true });

    const files = fs.readdirSync(catDir).filter(f =>
      f.endsWith(".svg") || f.endsWith(".png")
    );

    const titles = CATEGORY_TITLES[category] || [];
    const isTravel = category === "travel";

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const filePath = path.join(catDir, file);
      const baseName = path.basename(file, path.extname(file));

      // Travel: title = city name from filename (e.g. "ae-dubai" → "Dubai")
      let title;
      if (isTravel) {
        title = baseName
          .replace(/^[a-z]{2}-/, "") // remove country code prefix like "ae-"
          .replace(/-/g, " ")
          .replace(/\b\w/g, l => l.toUpperCase());
      } else {
        title = titles[i] || baseName.replace(/-/g, " ").replace(/\b\w/g, l => l.toUpperCase());
      }

      const outputPath = path.join(outCatDir, `${baseName}-cover.png`);

      try {
        await generateCover({
          svgIllusPath: filePath,
          title,
          category,
          outputPath,
          bgIndex: i,
          year,
        });
      } catch (err) {
        console.error(`❌ Failed: ${filePath} — ${err.message}`);
      }
    }
  }

  console.log("\n🎉 All covers generated in /output/");
}

main();
