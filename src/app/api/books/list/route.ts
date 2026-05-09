import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-server";
import { db } from "@/db";
import { books } from "@/db/schema";
import { eq, desc } from "drizzle-orm";

export async function GET() {
  const auth = await requireUser();
  if (auth instanceof NextResponse) return auth;

  const rows = await db
    .select({
      id: books.id,
      title: books.title,
      category: books.category,
      sizeKey: books.sizeKey,
      coverConfig: books.coverConfig,
      layoutJson: books.layoutJson,
      thumbnailPath: books.thumbnailPath,
      createdAt: books.createdAt,
      updatedAt: books.updatedAt,
    })
    .from(books)
    .where(eq(books.userId, auth.id))
    .orderBy(desc(books.updatedAt));

  // Slim each row to what /my-books needs to render the card without sending the full layout JSON.
  const summaries = rows.map((b) => {
    const layout = (b.layoutJson ?? {}) as Record<string, unknown>;
    return {
      id: b.id,
      title: b.title,
      category: b.category,
      sizeKey: b.sizeKey,
      coverColor: (b.coverConfig as { coverColor?: string })?.coverColor ?? null,
      titleColor: (b.coverConfig as { titleColor?: string })?.titleColor ?? null,
      pageCount: typeof layout.pageCount === "number" ? layout.pageCount : null,
      thumbnailPath: b.thumbnailPath,
      updatedAt: b.updatedAt,
    };
  });

  return NextResponse.json({ books: summaries });
}
