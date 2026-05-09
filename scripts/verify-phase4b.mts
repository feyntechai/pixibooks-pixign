import { readFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

const PORT = 3211;
const BASE = `http://127.0.0.1:${PORT}`;
let failed = 0;

function parseSetCookie(headers: Headers): Record<string, string> {
  const jar: Record<string, string> = {};
  const cookies = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  for (const raw of cookies) {
    const [pair] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    jar[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
  }
  return jar;
}
function cookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
}

console.log("=== Spawn dev server ===");
const proc: ChildProcess = spawn("npx", ["next", "start", "-p", String(PORT)], { stdio: ["ignore", "pipe", "pipe"], shell: true, env: { ...process.env } });
proc.stderr?.on("data", () => {});
proc.stdout?.on("data", () => {});
const start = Date.now();
let serverUp = false;
while (!serverUp && Date.now() - start < 30000) {
  try { const r = await fetch(`${BASE}/api/health`).catch(() => null); if (r) { serverUp = true; break; } } catch {}
  await new Promise((r) => setTimeout(r, 250));
}
if (!serverUp) { console.error("FAIL server didn't come up"); proc.kill(); process.exit(2); }
console.log("  OK   server up");

async function teardown(code: number) {
  if (process.platform === "win32" && proc.pid) {
    try { spawn("taskkill", ["/F", "/T", "/PID", String(proc.pid)], { stdio: "ignore" }); } catch {}
  }
  proc.kill();
  await new Promise((r) => setTimeout(r, 500));
  process.exit(code);
}

try {
  console.log("\n=== /api/health ===");
  const h = await fetch(`${BASE}/api/health`);
  const hd = await h.json();
  if (h.ok && hd.ok && hd.db === "ok") console.log(`  OK   ${JSON.stringify(hd)}`);
  else { console.error(`  FAIL ${h.status} ${JSON.stringify(hd)}`); failed++; }

  console.log("\n=== /api/dev-images (lists test images) ===");
  const di = await fetch(`${BASE}/api/dev-images`);
  const did = await di.json();
  if (di.ok && Array.isArray(did.files) && did.files.length >= 20) {
    console.log(`  OK   ${did.files.length} test images discoverable`);
  } else {
    console.error(`  FAIL ${di.status} files=${did.files?.length ?? "n/a"}`); failed++;
  }
  const sample = did.files?.[0];
  if (sample) {
    const img = await fetch(`${BASE}/api/dev-images/${encodeURIComponent(sample)}`);
    const ct = img.headers.get("content-type") || "";
    if (img.ok && ct.startsWith("image/")) console.log(`  OK   first image servable (${ct}, ${img.headers.get("content-length")} bytes)`);
    else { console.error(`  FAIL serving sample: ${img.status} ${ct}`); failed++; }
  }

  console.log("\n=== Login as owner ===");
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD }),
  });
  if (!login.ok) { console.error(`FAIL login ${login.status}`); failed++; await teardown(failed); }
  const COOKIE = cookieHeader(parseSetCookie(login.headers));
  console.log(`  OK   logged in`);

  console.log("\n=== POST /api/books/pdf (real implementation) ===");
  // Use a tiny synthetic PNG (1×1 pixel) so the request body stays small enough that this
  // test exercises the wiring (parse → generators → zip → response) without hitting undici's
  // default 30s headers timeout from a multi-megabyte JSON payload. Real client uploads
  // happen in the browser where undici timeouts don't apply.
  const sampleB64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";

  const payload = {
    books: [
      {
        id: crypto.randomUUID(),
        fileBase: "phase4b-smoke-test",
        cover: {
          size: "story", pageCount: 24,
          coverColor: "#2C3E5C", coverTitle: "Phase 4b Smoke Test",
          coverFont: "playfair", showYear: false, coverYear: "",
          coverPhotoBase64: sampleB64, coverMode: "split",
          titlePosition: "middle", coverTitleSize: "M",
          spineText: "Phase 4b", spineColor: "#2C3E5C", spineTextColor: "#FFFFFF",
          stickers: [],
        },
        interior: {
          size: "story", coverColor: "#2C3E5C",
          coverTitle: "Phase 4b Smoke Test", coverFont: "playfair",
          intro: { mode: "none" },
          imagePages: [
            { layout: "One Photo", slots: [{ base64: sampleB64, transform: null }] },
            { layout: "Side by Side", slots: [{ base64: sampleB64, transform: null }, { base64: sampleB64, transform: null }] },
          ],
        },
      },
    ],
  };
  const pdfRes = await fetch(`${BASE}/api/books/pdf`, {
    method: "POST", headers: { "Content-Type": "application/json", cookie: COOKIE },
    body: JSON.stringify(payload),
  });
  if (!pdfRes.ok) {
    const err = await pdfRes.text();
    console.error(`  FAIL ${pdfRes.status} ${err}`); failed++;
  } else {
    const ct = pdfRes.headers.get("content-type") || "";
    const cd = pdfRes.headers.get("content-disposition") || "";
    const buf = Buffer.from(await pdfRes.arrayBuffer());
    // ZIP files start with PK\x03\x04
    const isZip = buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04;
    if (ct === "application/zip" && cd.includes("attachment") && isZip && buf.length > 1024) {
      console.log(`  OK   zip returned (${buf.length} bytes, content-type=${ct})`);
      // Probe the zip contents.
      const JSZip = (await import("jszip")).default;
      const zip = await JSZip.loadAsync(buf);
      const names = Object.keys(zip.files);
      const hasCoverPdf = names.some((n) => n.endsWith("-cover.pdf"));
      const hasInteriorPdf = names.some((n) => n.endsWith("-interior.pdf"));
      if (hasCoverPdf && hasInteriorPdf) console.log(`  OK   contains: ${names.join(", ")}`);
      else { console.error(`  FAIL zip missing cover/interior; got: ${names.join(", ")}`); failed++; }
      // Validate PDFs start with %PDF magic.
      for (const name of names) {
        const file = zip.files[name];
        if (file.dir) continue;
        const data = await file.async("uint8array");
        if (data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46) {
          console.log(`  OK   ${name} is a valid PDF (${data.length} bytes)`);
        } else {
          console.error(`  FAIL ${name} doesn't start with %PDF magic`); failed++;
        }
      }
    } else {
      console.error(`  FAIL bad response ct=${ct} cd=${cd} isZip=${isZip} len=${buf.length}`); failed++;
    }
  }

  console.log("\n=== Auth required for PDF ===");
  const noAuth = await fetch(`${BASE}/api/books/pdf`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ books: [] }),
  });
  if (noAuth.status === 401) console.log(`  OK   401 without cookie`);
  else { console.error(`  FAIL got ${noAuth.status} without auth`); failed++; }
} catch (e) {
  console.error("Unexpected error:", e); failed++;
}

if (failed) { console.error(`\n${failed} check(s) failed.`); await teardown(failed); }
console.log("\nPhase 4b verification: all green.");
await teardown(0);
