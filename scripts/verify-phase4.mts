import { readFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] ??= m[2];
}

let failed = 0;
const PORT = 3210;
const BASE = `http://127.0.0.1:${PORT}`;

function parseSetCookie(headers: Headers): Record<string, string> {
  const jar: Record<string, string> = {};
  // headers.getSetCookie() — Node 20.4+ — returns each cookie as its own entry.
  // Falls back to splitting on comma if not available.
  const cookies = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  for (const raw of cookies) {
    const [pair] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (name) jar[name] = value;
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
  try {
    const r = await fetch(`${BASE}/api/user/profile`).catch(() => null);
    if (r) { serverUp = true; break; }
  } catch {}
  await new Promise((r) => setTimeout(r, 250));
}
if (!serverUp) { console.error("FAIL server didn't come up"); proc.kill(); process.exit(2); }
console.log("  OK   server up");

async function teardown(code: number) {
  // On Windows, proc.kill() only kills the cmd shell; the next/node child stays alive
  // and holds the port for subsequent runs. Use taskkill /T to kill the process tree.
  if (process.platform === "win32" && proc.pid) {
    try { spawn("taskkill", ["/F", "/T", "/PID", String(proc.pid)], { stdio: "ignore" }); }
    catch { /* fall through to proc.kill */ }
  }
  proc.kill();
  await new Promise((r) => setTimeout(r, 500));
  process.exit(code);
}

try {
  console.log("\n=== POST /api/auth/login (capture Set-Cookie) ===");
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD }),
  });
  if (!login.ok) { console.error(`FAIL login: ${login.status} ${await login.text()}`); failed++; await teardown(failed); }
  const jar = parseSetCookie(login.headers);
  if (Object.keys(jar).length === 0) { console.error("FAIL no Set-Cookie returned"); failed++; await teardown(failed); }
  console.log(`  OK   captured ${Object.keys(jar).length} cookie(s): ${Object.keys(jar).join(", ")}`);
  const COOKIE = cookieHeader(jar);

  console.log("\n=== /api/user/profile (cookie-authed) ===");
  const profileRes = await fetch(`${BASE}/api/user/profile`, { headers: { cookie: COOKIE } });
  const profile = await profileRes.json();
  if (profileRes.ok && profile.email === process.env.OWNER_EMAIL) console.log(`  OK   profile.email=${profile.email}`);
  else { console.error(`  FAIL ${profileRes.status} ${JSON.stringify(profile)}`); failed++; }

  console.log("\n=== POST /api/photos/stage (upload + dedupe) ===");
  const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(64)]);
  const expectedHash = crypto.createHash("sha256").update(jpegBytes).digest("hex");

  const fd = new FormData();
  fd.append("photo", new Blob([jpegBytes], { type: "image/jpeg" }), "test.jpg");
  fd.append("photoHash", expectedHash);
  fd.append("fileName", "test.jpg");
  const up1 = await fetch(`${BASE}/api/photos/stage`, { method: "POST", headers: { cookie: COOKIE }, body: fd });
  const up1Data = await up1.json();
  if (up1.ok && up1Data.id && up1Data.sha256 === expectedHash && up1Data.isExisting === false) {
    console.log(`  OK   first upload: id=${up1Data.id.slice(0,8)}…  isExisting=false`);
  } else { console.error(`  FAIL ${up1.status} ${JSON.stringify(up1Data)}`); failed++; }

  const fd2 = new FormData();
  fd2.append("photo", new Blob([jpegBytes], { type: "image/jpeg" }), "test.jpg");
  const up2 = await fetch(`${BASE}/api/photos/stage`, { method: "POST", headers: { cookie: COOKIE }, body: fd2 });
  const up2Data = await up2.json();
  if (up2.ok && up2Data.id === up1Data.id && up2Data.isExisting === true) {
    console.log(`  OK   second upload deduped (same id, isExisting=true)`);
  } else { console.error(`  FAIL dedupe ${up2.status} ${JSON.stringify(up2Data)}`); failed++; }

  console.log("\n=== GET /api/photos/staged ===");
  const stagedRes = await fetch(`${BASE}/api/photos/staged`, { headers: { cookie: COOKIE } });
  const staged = await stagedRes.json();
  const hit = staged.photos?.find((p: { sha256: string; id: string }) => p.sha256 === expectedHash);
  if (stagedRes.ok && hit && hit.id === up1Data.id) console.log(`  OK   staged list contains our hash`);
  else { console.error(`  FAIL ${stagedRes.status} ${JSON.stringify(staged)}`); failed++; }

  console.log("\n=== POST /api/books/save (with stagedHashes) ===");
  const clientPhotoId = crypto.randomUUID();
  const bookId = crypto.randomUUID();
  const bookData = {
    id: bookId, category: "story", size: "story", pageCount: 24, coverTitle: "Phase 4 Test",
    coverColor: "#2C3E5C", coverFont: "playfair", spineText: "Phase 4",
    spreads: [], photoIds: [clientPhotoId], hasCoverPhoto: false, coverPhotoId: null,
    introMode: "none", stickers: [],
    stagedHashes: { [`${clientPhotoId}.jpg`]: expectedHash },
  };
  const saveFd = new FormData();
  saveFd.append("bookData", JSON.stringify(bookData));
  const save = await fetch(`${BASE}/api/books/save`, { method: "POST", headers: { cookie: COOKIE }, body: saveFd });
  const saveData = await save.json();
  if (save.ok && saveData.bookId === bookId && saveData.photoMap?.[clientPhotoId] === up1Data.id) {
    console.log(`  OK   book saved: photoMap maps client uuid → photo id`);
  } else { console.error(`  FAIL ${save.status} ${JSON.stringify(saveData)}`); failed++; }

  console.log("\n=== GET /api/books/list (sees our book) ===");
  const list = await fetch(`${BASE}/api/books/list`, { headers: { cookie: COOKIE } });
  const listData = await list.json();
  const found = listData.books?.find((b: { id: string }) => b.id === bookId);
  if (list.ok && found && found.title === "Phase 4 Test") console.log(`  OK   book in list`);
  else { console.error(`  FAIL ${list.status} ${JSON.stringify(listData)}`); failed++; }

  console.log("\n=== GET /api/books/:id (load with photo URLs) ===");
  const load = await fetch(`${BASE}/api/books/${bookId}`, { headers: { cookie: COOKIE } });
  const loadData = await load.json();
  if (load.ok && loadData.photoUrls?.[clientPhotoId] === `/api/books/photo?id=${up1Data.id}`) {
    console.log(`  OK   load returns photoUrls map keyed by client id`);
  } else { console.error(`  FAIL ${load.status} ${JSON.stringify(loadData)}`); failed++; }

  console.log("\n=== GET /api/books/photo?id=... (signed URL redirect) ===");
  const photo = await fetch(`${BASE}/api/books/photo?id=${up1Data.id}`, { headers: { cookie: COOKIE }, redirect: "manual" });
  const loc = photo.headers.get("location") || "";
  if ((photo.status === 302 || photo.status === 307) && loc.startsWith("https://") && loc.includes("supabase")) {
    console.log(`  OK   photo proxy redirects to a signed URL`);
    const fetchSigned = await fetch(loc);
    if (fetchSigned.ok) console.log(`  OK   signed URL is fetchable (HTTP ${fetchSigned.status})`);
    else { console.error(`  FAIL signed URL fetch: ${fetchSigned.status}`); failed++; }
  } else { console.error(`  FAIL ${photo.status} location=${loc}`); failed++; }

  console.log("\n=== Photo ownership check (other user gets 404) ===");
  const sbAdmin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const otherEmail = `phase4-other-${Date.now()}@example.test`;
  const other = await sbAdmin.auth.admin.createUser({ email: otherEmail, password: "OtherPass123!", email_confirm: true });
  const otherLogin = await fetch(`${BASE}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: otherEmail, password: "OtherPass123!" }),
  });
  const otherJar = parseSetCookie(otherLogin.headers);
  const otherCookie = cookieHeader(otherJar);
  const stolen = await fetch(`${BASE}/api/books/photo?id=${up1Data.id}`, { headers: { cookie: otherCookie }, redirect: "manual" });
  if (stolen.status === 404) console.log(`  OK   other user gets 404`);
  else { console.error(`  FAIL other user got ${stolen.status}`); failed++; }
  await sbAdmin.auth.admin.deleteUser(other.data.user!.id);

  console.log("\n=== DELETE /api/books/:id ===");
  const del = await fetch(`${BASE}/api/books/${bookId}`, { method: "DELETE", headers: { cookie: COOKIE } });
  if (del.ok) console.log(`  OK   delete returned 200`);
  else { console.error(`  FAIL delete ${del.status}`); failed++; }

  const stillThere = await fetch(`${BASE}/api/books/photo?id=${up1Data.id}`, { headers: { cookie: COOKIE }, redirect: "manual" });
  if (stillThere.status === 302 || stillThere.status === 307) console.log(`  OK   photo survives book delete (sha256-shared)`);
  else { console.error(`  FAIL photo missing after delete: ${stillThere.status}`); failed++; }
} catch (e) {
  console.error("Unexpected error:", e);
  failed++;
}

if (failed) { console.error(`\n${failed} check(s) failed.`); await teardown(failed); }
console.log("\nPhase 4 verification: all green.");
await teardown(0);
