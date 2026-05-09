import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

const TEST_IMAGES_DIR = path.join(process.cwd(), "testimages");

export async function GET() {
  try {
    const files = fs.readdirSync(TEST_IMAGES_DIR).filter(f =>
      /\.(jpg|jpeg|png|webp|gif)$/i.test(f)
    );
    return NextResponse.json({ files });
  } catch {
    return NextResponse.json({ files: [] });
  }
}
