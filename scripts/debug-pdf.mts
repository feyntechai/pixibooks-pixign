import { readFileSync, writeFileSync } from "node:fs";
for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

const { generateCoverPdf } = await import("../src/lib/pdf/coverPdf");
const { generateInteriorPdf } = await import("../src/lib/pdf/interiorPdf");

console.log("=== generateCoverPdf (no photo, no spine) ===");
try {
  const bytes = await generateCoverPdf({
    size: "story", pageCount: 24,
    coverColor: "#2C3E5C", coverTitle: "Test",
    coverFont: "elegant", showYear: false, coverYear: "",
    coverMode: "split", titlePosition: "middle", coverTitleSize: "M",
    spineText: "", spineColor: "#2C3E5C", spineTextColor: "#FFFFFF",
    stickers: [],
  });
  writeFileSync("/tmp/cover.pdf", bytes);
  console.log(`  OK   ${bytes.length} bytes`);
} catch (e) {
  console.error("  FAIL", e);
}

console.log("\n=== generateInteriorPdf (no pages) ===");
try {
  const bytes = await generateInteriorPdf({
    size: "story", coverColor: "#2C3E5C",
    coverTitle: "Test", coverFont: "elegant",
    intro: { mode: "none" },
    imagePages: [],
  });
  writeFileSync("/tmp/interior.pdf", bytes);
  console.log(`  OK   ${bytes.length} bytes`);
} catch (e) {
  console.error("  FAIL", e);
}

console.log("\n=== generateInteriorPdf (one One Photo page) ===");
const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";
try {
  const bytes = await generateInteriorPdf({
    size: "story", coverColor: "#2C3E5C",
    coverTitle: "Test", coverFont: "elegant",
    intro: { mode: "none" },
    imagePages: [{ layout: "One Photo", slots: [{ base64: tinyPng, transform: null }] }],
  });
  writeFileSync("/tmp/interior2.pdf", bytes);
  console.log(`  OK   ${bytes.length} bytes`);
} catch (e) {
  console.error("  FAIL", e);
}
