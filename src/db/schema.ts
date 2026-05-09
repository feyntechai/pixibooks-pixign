import { pgTable, text, timestamp, varchar, integer, jsonb, boolean, bigint, uuid, primaryKey, uniqueIndex, index } from "drizzle-orm/pg-core";

// 1:1 with auth.users — FK to auth.users(id) is added in the migration SQL
// (Drizzle-kit cannot manage cross-schema FKs cleanly, so it lives in the SQL file).
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(),
  email: varchar("email", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }),
  phone: varchar("phone", { length: 20 }),
  isAdmin: boolean("is_admin").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const addresses = pgTable("addresses", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  fullName: varchar("full_name", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 20 }).notNull(),
  addressLine1: varchar("address_line1", { length: 500 }).notNull(),
  addressLine2: varchar("address_line2", { length: 500 }),
  city: varchar("city", { length: 100 }).notNull(),
  state: varchar("state", { length: 100 }).notNull(),
  pinCode: varchar("pin_code", { length: 10 }).notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const photos = pgTable("photos", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  sha256: varchar("sha256", { length: 64 }).notNull(),
  bucketPath: text("bucket_path").notNull(),
  originalFilename: varchar("original_filename", { length: 500 }),
  width: integer("width"),
  height: integer("height"),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  userSha256Unique: uniqueIndex("photos_user_sha256_idx").on(t.userId, t.sha256),
  userCreatedIdx: index("photos_user_created_idx").on(t.userId, t.createdAt),
}));

export const books = pgTable("books", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }),
  category: varchar("category", { length: 50 }),
  sizeKey: varchar("size_key", { length: 50 }),
  layoutJson: jsonb("layout_json").notNull(),
  coverConfig: jsonb("cover_config"),
  spineConfig: jsonb("spine_config"),
  thumbnailPath: text("thumbnail_path"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  userCreatedIdx: index("books_user_created_idx").on(t.userId, t.createdAt),
}));

export const bookPhotos = pgTable("book_photos", {
  bookId: uuid("book_id").notNull().references(() => books.id, { onDelete: "cascade" }),
  photoId: uuid("photo_id").notNull().references(() => photos.id, { onDelete: "restrict" }),
  slotKey: varchar("slot_key", { length: 100 }).notNull(),
}, (t) => ({
  pk: primaryKey({ columns: [t.bookId, t.photoId, t.slotKey] }),
  photoIdx: index("book_photos_photo_idx").on(t.photoId),
}));

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: varchar("order_id", { length: 50 }).notNull().unique(),
  userId: uuid("user_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
  customerName: varchar("customer_name", { length: 255 }),
  customerEmail: varchar("customer_email", { length: 255 }),
  customerPhone: varchar("customer_phone", { length: 20 }),
  shippingAddress: jsonb("shipping_address"),
  bookDetails: jsonb("book_details").notNull(),
  totalAmount: integer("total_amount").notNull(),
  paymentStatus: varchar("payment_status", { length: 50 }).notNull().default("pending"),
  razorpayOrderId: varchar("razorpay_order_id", { length: 255 }),
  razorpayPaymentId: varchar("razorpay_payment_id", { length: 255 }),
  razorpaySignature: varchar("razorpay_signature", { length: 512 }),
  coverPdfPath: text("cover_pdf_path"),
  interiorPdfPaths: jsonb("interior_pdf_paths"),
  fulfillmentStatus: varchar("fulfillment_status", { length: 50 }).notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const fulfillmentJobs = pgTable("fulfillment_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  orderId: varchar("order_id", { length: 50 }).notNull().unique().references(() => orders.orderId, { onDelete: "cascade" }),
  step: varchar("step", { length: 50 }).notNull().default("gen_cover"),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  attempt: integer("attempt").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  lastError: text("last_error"),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  pendingIdx: index("fulfillment_jobs_pending_idx").on(t.status, t.nextRunAt),
}));
