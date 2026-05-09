import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import { writeFile, readFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { requireUser } from "@/lib/auth-server";
import { logEvent } from "@/lib/eventLog";

export const runtime = "nodejs";
export const maxDuration = 60;

// Cap so this endpoint can't be abused as a generic file-conversion service.
// iPhone HEIC photos are typically 1-5 MB; 30 MB is generous headroom for
// burst-mode / ProRAW exports without inviting abuse.
const MAX_BYTES = 30 * 1024 * 1024;

const HEIC_MIMES = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

function looksLikeHeic(name: string, mime: string): boolean {
  if (mime && HEIC_MIMES.has(mime.toLowerCase())) return true;
  return /\.(heic|heif)$/i.test(name || "");
}

/**
 * Server-side HEIC/HEIF -> JPEG fallback for the in-browser `heic2any`
 * decoder, which fails (`ERR_LIBHEIF format not supported`) on the tiled-
 * HEVC variant modern iPhones produce.
 *
 * We shell out to `heif-convert` (libheif CLI, from the `libheif-examples`
 * Debian package) instead of going through sharp/libvips. Sharp's
 * prebuilt-bundled libheif is compiled without the dynamic plugin loader,
 * so it can't pick up the system libheif-plugin-libde265 we ship in the
 * runtime image — every HEIC fails at the decode step. The system libheif
 * has the plugin loaded and decodes HEVC reliably.
 *
 * Authenticated, capped at MAX_BYTES, and limited to HEIC/HEIF inputs so
 * it can't double as a generic image-conversion service.
 */
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart/form-data" }, { status: 400 });
  }

  const file = form.get("photo");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "Missing 'photo' field" }, { status: 400 });
  }

  const fileName = (form.get("fileName") as string | null) || (file as File).name || "";
  const mime = file.type || "";

  if (!looksLikeHeic(fileName, mime)) {
    return NextResponse.json(
      { error: "Only HEIC/HEIF inputs are accepted" },
      { status: 415 },
    );
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `File exceeds ${MAX_BYTES} bytes` },
      { status: 413 },
    );
  }

  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.byteLength > MAX_BYTES) {
    return NextResponse.json(
      { error: `File exceeds ${MAX_BYTES} bytes` },
      { status: 413 },
    );
  }

  // heif-convert needs files on disk. Use unique paths so concurrent requests
  // don't collide, and clean up in finally regardless of outcome.
  const id = randomUUID();
  const inPath = join(tmpdir(), `heic-${id}.heic`);
  const outPath = join(tmpdir(), `heic-${id}.jpg`);

  const start = Date.now();
  const refName = (fileName || "?").slice(0, 40);
  logEvent({ origin: "server", category: "heic.convert.start", message: `decoding ${refName} (${buf.byteLength}B)`, user: auth.id, ref: refName });

  try {
    await writeFile(inPath, buf);
    await new Promise<void>((resolve, reject) => {
      const child = spawn("heif-convert", ["-q", "92", inPath, outPath], {
        stdio: ["ignore", "ignore", "pipe"],
      });
      let stderr = "";
      child.stderr?.on("data", (d) => { stderr += d.toString(); });
      child.on("error", reject);
      child.on("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`heif-convert exited ${code}: ${stderr.slice(0, 500)}`));
      });
    });
    const jpeg = await readFile(outPath);
    if (jpeg.byteLength === 0) throw new Error("heif-convert produced empty output");

    logEvent({ origin: "server", category: "heic.convert.ok", message: `decoded ${refName} → ${jpeg.byteLength}B`, user: auth.id, ref: refName, extra: { elapsedMs: Date.now() - start } });
    return new NextResponse(new Uint8Array(jpeg), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logEvent({ origin: "server", category: "heic.convert.fail", message: `failed ${refName}`, user: auth.id, ref: refName, extra: { elapsedMs: Date.now() - start, error: errMsg } });
    console.warn("[photos/heic-convert] heif-convert failed", {
      user: auth.id,
      name: fileName,
      mime,
      error: errMsg,
    });
    return NextResponse.json(
      { error: "Could not decode HEIC/HEIF file" },
      { status: 422 },
    );
  } finally {
    await Promise.allSettled([unlink(inPath), unlink(outPath)]);
  }
}
