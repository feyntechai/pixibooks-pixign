import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth-server";
import { db } from "@/db";
import { addresses } from "@/db/schema";
import { eq, and } from "drizzle-orm";

export async function GET() {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const userAddresses = await db
      .select()
      .from(addresses)
      .where(eq(addresses.userId, auth.id))
      .orderBy(addresses.createdAt);

    return NextResponse.json({ addresses: userAddresses });
  } catch (error) {
    console.error("Address list error:", error);
    return NextResponse.json({ error: "Failed to fetch addresses" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const body = await req.json();
    const { fullName, phone, addressLine1, addressLine2, city, state, pinCode, isDefault } = body;

    if (!fullName?.trim() || !phone?.trim() || !addressLine1?.trim() || !city?.trim() || !state?.trim() || !pinCode?.trim()) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }
    if (!/^\d{6}$/.test(pinCode.trim())) {
      return NextResponse.json({ error: "PIN code must be 6 digits" }, { status: 400 });
    }

    if (isDefault) {
      await db.update(addresses).set({ isDefault: false, updatedAt: new Date() }).where(eq(addresses.userId, auth.id));
    }

    const existing = await db.select().from(addresses).where(eq(addresses.userId, auth.id));
    const shouldBeDefault = isDefault || existing.length === 0;

    const [created] = await db
      .insert(addresses)
      .values({
        userId: auth.id,
        fullName: fullName.trim(),
        phone: phone.trim(),
        addressLine1: addressLine1.trim(),
        addressLine2: addressLine2?.trim() || null,
        city: city.trim(),
        state: state.trim(),
        pinCode: pinCode.trim(),
        isDefault: shouldBeDefault,
      })
      .returning();

    return NextResponse.json(created);
  } catch (error) {
    console.error("Address create error:", error);
    return NextResponse.json({ error: "Failed to create address" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const body = await req.json();
    const { id, fullName, phone, addressLine1, addressLine2, city, state, pinCode, isDefault } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "Address ID required" }, { status: 400 });
    }
    if (fullName !== undefined && !fullName?.trim()) return NextResponse.json({ error: "Full name cannot be empty" }, { status: 400 });
    if (phone !== undefined && !phone?.trim()) return NextResponse.json({ error: "Phone cannot be empty" }, { status: 400 });
    if (addressLine1 !== undefined && !addressLine1?.trim()) return NextResponse.json({ error: "Address line 1 cannot be empty" }, { status: 400 });
    if (city !== undefined && !city?.trim()) return NextResponse.json({ error: "City cannot be empty" }, { status: 400 });
    if (state !== undefined && !state?.trim()) return NextResponse.json({ error: "State cannot be empty" }, { status: 400 });
    if (pinCode !== undefined) {
      if (!pinCode?.trim()) return NextResponse.json({ error: "PIN code cannot be empty" }, { status: 400 });
      if (!/^\d{6}$/.test(pinCode.trim())) return NextResponse.json({ error: "PIN code must be 6 digits" }, { status: 400 });
    }

    const [existing] = await db
      .select()
      .from(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.userId, auth.id)))
      .limit(1);
    if (!existing) return NextResponse.json({ error: "Address not found" }, { status: 404 });

    if (isDefault) {
      await db.update(addresses).set({ isDefault: false, updatedAt: new Date() }).where(eq(addresses.userId, auth.id));
    }

    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (fullName !== undefined) updateData.fullName = fullName.trim();
    if (phone !== undefined) updateData.phone = phone.trim();
    if (addressLine1 !== undefined) updateData.addressLine1 = addressLine1.trim();
    if (addressLine2 !== undefined) updateData.addressLine2 = addressLine2?.trim() || null;
    if (city !== undefined) updateData.city = city.trim();
    if (state !== undefined) updateData.state = state.trim();
    if (pinCode !== undefined) updateData.pinCode = pinCode.trim();
    if (isDefault !== undefined) updateData.isDefault = isDefault;

    const [updated] = await db
      .update(addresses)
      .set(updateData)
      .where(and(eq(addresses.id, id), eq(addresses.userId, auth.id)))
      .returning();

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Address update error:", error);
    return NextResponse.json({ error: "Failed to update address" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireUser();
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Address ID required" }, { status: 400 });

    const [existing] = await db
      .select()
      .from(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.userId, auth.id)))
      .limit(1);
    if (!existing) return NextResponse.json({ error: "Address not found" }, { status: 404 });

    await db.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, auth.id)));

    if (existing.isDefault) {
      const [nextAddr] = await db.select().from(addresses).where(eq(addresses.userId, auth.id)).limit(1);
      if (nextAddr) {
        await db.update(addresses).set({ isDefault: true, updatedAt: new Date() }).where(eq(addresses.id, nextAddr.id));
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Address delete error:", error);
    return NextResponse.json({ error: "Failed to delete address" }, { status: 500 });
  }
}
