import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

const TEST_IMAGES_DIR = path.join(process.cwd(), "testimages");

export async function GET(
  _req: NextRequest,
  { params }: { params: { filename: string } }
) {
  const safeName = path.basename(params.filename); // prevent path traversal
  const filePath = path.join(TEST_IMAGES_DIR, safeName);

  if (!fs.existsSync(filePath)) {
    return new NextResponse("Not found", { status: 404 });
  }

  const buffer = fs.readFileSync(filePath);
  const ext = path.extname(safeName).toLowerCase();
  const contentType =
    ext === ".png" ? "image/png" :
    ext === ".webp" ? "image/webp" :
    "image/jpeg";

  return new NextResponse(buffer, {
    headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" },
  });
}
