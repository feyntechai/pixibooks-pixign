import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { eq, desc } from "drizzle-orm";

export async function GET() {
  const auth = await requireAdmin();
  if (auth instanceof NextResponse) return auth;

  const rows = await db
    .select({
      orderId: orders.orderId,
      customerName: orders.customerName,
      customerEmail: orders.customerEmail,
      bookDetails: orders.bookDetails,
      totalAmount: orders.totalAmount,
      paymentStatus: orders.paymentStatus,
      fulfillmentStatus: orders.fulfillmentStatus,
      coverPdfPath: orders.coverPdfPath,
      interiorPdfPaths: orders.interiorPdfPaths,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.paymentStatus, "paid"))
    .orderBy(desc(orders.createdAt))
    .limit(25);

  return NextResponse.json({ orders: rows });
}
