# Migration Plan: Drop Google Drive · Move to Supabase + Fly.io

## Context

Service accounts can't upload to a regular Google Drive in a way that exposes files to the human owner, so the Drive-based persistence for photos, book layouts, and order PDFs is broken in production. We're replacing it end-to-end:

- **Database**: Neon → **Supabase Postgres**
- **Auth**: NextAuth → **Supabase Auth**
- **Blob storage**: Google Drive → **Supabase Storage**
- **Reliability**: fire-and-forget fulfillment → **persisted `fulfillment_jobs` with retries**
- **Owner PDF delivery**: Drive folder link → **`/admin` download UI + emailed zip per order**
- **Hosting**: local/Replit only → **Fly.io with Dockerfile + secrets**

Google Sheets order logging is dropped — the `orders` table in Postgres becomes the source of truth.

---

## Phase 0 — Decisions locked in

| Decision | Choice |
|---|---|
| Blob storage | Supabase Storage (private buckets, signed URLs) |
| PDF delivery to owner | `/admin` page with signed links + emailed zip per order |
| Owner account | Single user, `OWNER_EMAIL` + `OWNER_PASSWORD` from env, seeded into Supabase Auth on first boot |
| Auth | Supabase Auth (replaces NextAuth) |
| Reliability | `fulfillment_jobs` table; in-process worker with retry + backoff |
| Data migration | **Clean cutover** — no `migrate-from-drive.ts`, no legacy user import |
| Razorpay | **Deferred** — checkout stub returns success; webhook + verify wiring postponed |
| Custom domain | Deferred — ship on `*.fly.dev` first |
| Supabase tier | Free (1 GB Storage, 500 MB DB) |

### Tooling already installed (this session)
- `@supabase/supabase-js`, `@supabase/ssr` — npm packages
- `supabase` and `supabase-postgres-best-practices` skills under `.agents/skills/` — consult these before writing schema or RLS policies

### Env file gap to fix before deployment
Current `.env.txt` is **not loaded by Next.js** — needs to be renamed to `.env.local` (dev) or set as Fly secrets (prod). It also currently only contains the `NEXT_PUBLIC_*` publishable key, `OWNER_EMAIL`, `OWNER_PASSWORD`. Still required before the migration can run:
- `SUPABASE_SECRET_KEY` (the new name for service-role key) — needed server-side for Storage uploads, signed URLs, admin user creation
- `DATABASE_URL` — Supabase pooler connection string (port 6543)
- `DIRECT_URL` — Supabase direct connection string (port 5432) for Drizzle migrations
- `SMTP_*` — for emailing the owner the PDF zip
- `APP_SECRET` (replaces `NEXTAUTH_SECRET`) — internal calls + cron auth
- `CRON_SECRET` — Fly cron tick auth

---

## Phase 1 — Supabase project setup

1. **Create Supabase project** (region: `ap-south-1` to match Razorpay/India users).
2. **Provision three private buckets**:
   - `photos` — user uploads, deduped by sha256 (path: `{userId}/{sha256}.{ext}`)
   - `book-assets` — `book-layout.json` per book (path: `{userId}/{bookId}/layout.json`)
   - `order-pdfs` — generated print PDFs (path: `{orderId}/cover.pdf`, `{orderId}/interior-{bookId}.pdf`)
3. **RLS off on these buckets** — server-side service role key handles all access; clients only ever see signed URLs from our API routes.
4. **Enable Auth providers**: Email/password (with bcrypt import for legacy users) + Google OAuth.
5. **Capture secrets** for Fly: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (pooler, port 6543), `DIRECT_URL` (port 5432, for Drizzle migrations).

---

## Phase 2 — Database schema

Drop `sessions` (NextAuth legacy). Replace `stagedPhotos` semantics with first-class tables.

### New / changed tables in `src/db/schema.ts`

```ts
// users — id becomes uuid to match supabase.auth.users.id (1:1 mapping)
users: id (uuid, FK→auth.users), email, name, phone, isAdmin, timestamps
//     Drop passwordHash, googleId, image — Supabase Auth owns those.

// photos — replaces stagedPhotos + photo-manifest.json
photos: id (uuid), userId (FK), sha256 (unique per user), bucketPath,
        width, height, mimeType, sizeBytes, createdAt
//     Bucket path is the source of truth; sha256 still drives client-side dedupe.

// books — replaces book-layout.json in Drive
books: id (uuid), userId (FK), title, category, sizeKey, layoutJson (jsonb),
       coverConfig (jsonb), spineConfig (jsonb), thumbnailPath, createdAt, updatedAt
//     layoutJson holds the spreads array; photos referenced by photos.id.

// book_photos — many-to-many for ordered photo references in a book
book_photos: bookId, photoId, slotKey  (composite PK)

// orders — already exists; add columns
orders + coverPdfPath, interiorPdfPaths (jsonb), fulfillmentJobId

// fulfillment_jobs — NEW
fulfillment_jobs: id, orderId, step (enum: copy_assets|gen_cover|gen_interior|email|done),
                  status (enum: pending|running|succeeded|failed|dead),
                  attempt, maxAttempts (default 5),
                  lastError, nextRunAt, createdAt, updatedAt
//     One row per order; step advances on success, retries on failure with exponential backoff.

// addresses — unchanged
```

### Migration steps
1. `npx drizzle-kit generate:pg` after schema edits.
2. Apply via `drizzle-kit migrate` against `DIRECT_URL` (Drizzle doesn't work over the pooler for DDL).
3. **No data migration** — clean cutover. Existing Drive content is abandoned.
4. **Owner seed script** at `scripts/seed-owner.ts`: reads `OWNER_EMAIL` + `OWNER_PASSWORD` from env, calls `supabase.auth.admin.createUser(...)` with `email_confirm: true`, then sets `users.isAdmin = true` for that row. Idempotent — re-running is a no-op.

---

## Phase 3 — Auth migration (NextAuth → Supabase Auth)

This is the biggest change. Touches every page that reads session.

### New files
- `src/lib/supabase/server.ts` — server-side client (`createServerClient` from `@supabase/ssr`, reads cookies)
- `src/lib/supabase/browser.ts` — browser client (`createBrowserClient`)
- `src/lib/supabase/admin.ts` — service-role client for privileged ops (DB writes outside RLS, signed URLs, storage)
- `src/middleware.ts` — refreshes Supabase auth cookie on every request

### Files to modify
- `src/lib/auth.ts` → delete; replaced by Supabase helpers
- `src/app/api/auth/[...nextauth]/route.ts` → delete
- `src/app/api/auth/signup/route.ts` → call `supabase.auth.signUp()`; if email/password, hash matches Supabase's bcrypt importer for legacy users
- `src/components/providers/AuthProvider.tsx`, `SessionProvider` → replace with Supabase session listener
- `src/components/ui/AuthModal.tsx` → swap NextAuth `signIn()` for `supabase.auth.signInWithPassword()` / `signInWithOAuth({ provider: 'google' })`
- All `getServerSession(authOptions)` call sites → `supabase.auth.getUser()` (server) or `useUser()` (client). Grep:

```bash
grep -rn "getServerSession\|useSession\|next-auth" src
```

- Admin gating: replace `ADMIN_EMAILS` env check with `users.isAdmin` boolean column. One-time seed migrates owner email → `isAdmin = true`. Keep the `ADMIN_EMAILS` env as the seed source so deployment can re-bootstrap.

### Legacy user import
**Skipped — clean cutover.** Only the owner account is seeded (see Phase 2 step 4). Customers re-sign-up after launch.

### Removed deps
`next-auth`, `@auth/drizzle-adapter`, `bcryptjs` (Supabase handles hashing), `googleapis`.

---

## Phase 4 — Storage layer (Drive → Supabase Storage)

### New file: `src/lib/storage.ts`
Single abstraction for all blob ops:
```ts
uploadPhoto(userId, sha256, buffer, mimeType): Promise<{ path: string }>
getSignedPhotoUrl(path, ttlSec=300): Promise<string>
uploadBookLayout(userId, bookId, json): Promise<{ path: string }>
uploadOrderPdf(orderId, kind, buffer): Promise<{ path: string }>
getSignedOrderPdfUrl(path, ttlSec=600): Promise<string>
deletePhoto(path): Promise<void>
```
All functions use the service-role client — never expose anon key to server code.

### Files to delete
- `src/lib/googleDrive.ts`
- `src/lib/googleSheets.ts`
- `src/lib/googleConnectivityCheck.ts`
- `src/lib/orderDrive.ts`
- `src/app/api/admin/google-check/route.ts`

### Files to modify
- `src/app/api/photos/stage/route.ts` → write to `photos` table + upload to `photos` bucket (was: insert into `stagedPhotos` + Drive upload)
- `src/app/api/books/save/route.ts` → upsert `books` row + write `book_photos` + upload `layout.json` (was: Drive folder + manifest merge)
- `src/app/api/books/list/route.ts` → `SELECT * FROM books WHERE userId = ?` (was: walk Drive)
- `src/app/api/books/[id]/route.ts` (DELETE) → `DELETE FROM books WHERE id = ? AND userId = ?` + cascade delete bucket objects
- `src/app/api/books/photo/route.ts` → look up `photos.bucketPath` by id, return signed URL (was: stream Drive file). Ownership check is `WHERE userId = auth.user.id`.
- `src/lib/orderPdf.ts` → upload to `order-pdfs` bucket, store path on `orders.coverPdfPath` / `interiorPdfPaths` (was: Drive folder)

### `src/context/StudioContext.tsx`
- The 1.5s debounced `saveBookToDrive()` becomes `saveBookToServer()` — same signature, hits the new `/api/books/save`. No client-facing API change.
- Remove `currentBookSaveStatus = "drive_unconfigured"` branch.

---

## Phase 5 — Fulfillment reliability

### New file: `src/lib/fulfillment/worker.ts`
A simple worker invoked at the end of `/api/orders/verify`:
```ts
async function runJob(jobId: string): Promise<void>
```
- Loads `fulfillment_jobs` row, dispatches to step handler, on success advances `step`, on failure increments `attempt`, sets `nextRunAt = now() + 2^attempt minutes`, marks `dead` after `maxAttempts`.
- Step handlers: `copyAssets` (no-op now — assets already in Supabase Storage), `genCover`, `genInterior`, `emailOwnerZip`, `emailCustomer`.
- Each step is idempotent — can be safely re-run after partial failure.

### New file: `src/app/api/cron/fulfillment-tick/route.ts`
- Authenticated by header `x-cron-secret` matching env `CRON_SECRET`.
- Picks up to 10 jobs where `status='pending' AND nextRunAt <= now()` and runs them.
- Triggered every 60s by **Fly machine cron** (`fly.toml` schedule).

### `src/app/api/orders/verify/route.ts`
- **Razorpay deferred.** For now, leave this route stubbed: accept the request, mark the order `paymentStatus='test'`, insert the `fulfillment_jobs` row, return success. Real signature verification + webhook are Phase-9 work, not blocking.
- When Razorpay is re-enabled later: verify HMAC, then proceed identically.

### Razorpay webhook — DEFERRED to Phase 9
Stub the route file (`src/app/api/orders/webhook/route.ts`) to return `501 Not Implemented` so the URL exists for future registration in the Razorpay dashboard.

---

## Phase 6 — Owner PDF download UI + emailed zip

### Admin UI
- New page `src/app/admin/orders/page.tsx` — table of all orders with status, customer, and per-row download buttons that hit `/api/admin/orders/[id]/download?kind=cover|interior-{bookId}`.
- API route returns a 600s signed URL from Supabase Storage and 302-redirects.
- Existing `/admin` becomes a hub linking to Orders + (future) other tools.

### Emailed zip
- `src/lib/fulfillment/zip.ts` — uses existing `jszip` to bundle cover + interior PDFs.
- Email step in worker sends the zip as an attachment to `OWNER_EMAIL` (new env var) using existing `src/lib/email.ts`. If zip > 20 MB, fall back to including signed download links instead of attaching.

---

## Phase 7 — Fly.io deployment

### New files (repo root)

**`Dockerfile`** — multi-stage:
1. `node:20-bookworm-slim` builder, install deps incl. native (sharp, resvg, fontkit), `npm run build`.
2. Same base for runtime, copy `.next/standalone` + `.next/static` + `public/` + `covers/` + `output/` + any fonts, expose 3000.
3. Set `NEXT_TELEMETRY_DISABLED=1`.
4. Add `next.config.mjs` line: `output: 'standalone'`.

**`.dockerignore`** — excludes `node_modules`, `.next`, `.env*`, `replit.md`, `buildplan.txt`, `content.txt`.

**`fly.toml`**:
- `app = "pixibooks"`, `primary_region = "bom"`
- `[http_service]` port 3000, force_https, auto_start/stop
- `[vm]` 1 shared cpu / 1024 MB (PDF gen needs RAM headroom)
- `[[services.checks]]` HTTP `/api/health` (new route returning `{ db: ok }` after a `SELECT 1`)
- `[deploy] release_command = "npx drizzle-kit migrate"` — runs migrations against `DIRECT_URL` before swap.
- `[[mounts]]` — none; everything is in Postgres + Storage.
- `[[schedules]]` cron entry calling `fulfillment-tick` every minute (Fly machine cron).

### Secrets to set on Fly
```
fly secrets set \
  DATABASE_URL=... DIRECT_URL=... \
  NEXT_PUBLIC_SUPABASE_URL=... \
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=... \
  SUPABASE_SECRET_KEY=... \
  APP_SECRET=... CRON_SECRET=... \
  SMTP_HOST=... SMTP_PORT=... SMTP_USER=... SMTP_PASS=... EMAIL_FROM=... \
  OWNER_EMAIL=... OWNER_PASSWORD=...
# Razorpay secrets postponed — add when Phase 9 lands.
```

### Removed env vars
`GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_DRIVE_FOLDER_ID`, `GOOGLE_SHEET_ID`, `GOOGLE_CLIENT_ID/SECRET` (replaced by Supabase OAuth config in dashboard), `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`.

---

## Phase 8 — Cross-cutting hardening

1. **Centralized config validation** — `src/lib/config.ts` using `zod` to parse `process.env` once at boot. Missing required secret → fail fast on deploy, not silently at runtime.
2. **Health endpoint** — `src/app/api/health/route.ts` returning `{ db: 'ok', storage: 'ok' }`. Used by Fly checks.
3. **Structured logging** — replace scattered `console.log` in fulfillment paths with a tiny logger that prefixes `orderId` for grepability in `fly logs`.
4. **Smoke tests** (minimum viable) — add `vitest` + 3 tests:
   - `AutoFlowEngine` deterministic snapshot
   - `fulfillmentJobs` retry math
   - `storage.uploadPhoto` happy path against a Supabase test project (gated on env).

---

## Critical files to be modified

**Modify**
- `src/db/schema.ts` — new tables (books, book_photos, photos, fulfillment_jobs), drop `stagedPhotos`, `sessions`
- `src/db/index.ts` — switch driver from `@neondatabase/serverless` to `postgres` (or `pg`) for Supabase
- `drizzle.config.ts` — point at `DIRECT_URL`
- `src/context/StudioContext.tsx` — rename `saveBookToDrive` → `saveBookToServer`; remove Drive status branches
- `src/components/ui/AuthModal.tsx` — Supabase Auth calls
- `src/app/api/photos/stage/route.ts`, `src/app/api/books/{save,list,[id],photo}/route.ts` — rewrite against Supabase
- `src/app/api/orders/{create,verify,fulfill}/route.ts` — wire to `fulfillment_jobs`
- `src/lib/orderPdf.ts`, `src/lib/pdf/*` — write outputs to `order-pdfs` bucket
- `src/lib/email.ts` — add zip-attachment helper
- `next.config.mjs` — `output: 'standalone'`

**Create**
- `Dockerfile`, `.dockerignore`, `fly.toml`
- `src/lib/storage.ts`, `src/lib/config.ts`, `src/lib/supabase/{server,browser,admin}.ts`
- `src/lib/fulfillment/{worker,zip}.ts`
- `src/middleware.ts`
- `src/app/api/health/route.ts`
- `src/app/api/cron/fulfillment-tick/route.ts`
- `src/app/api/orders/webhook/route.ts` — stubbed `501` placeholder for Phase 9
- `src/app/admin/orders/page.tsx`
- `src/app/api/admin/orders/[id]/download/route.ts`
- `scripts/seed-owner.ts` — creates the single owner account from `OWNER_EMAIL` + `OWNER_PASSWORD`

**Delete**
- `src/lib/{auth,googleDrive,googleSheets,googleConnectivityCheck,orderDrive}.ts`
- `src/app/api/auth/[...nextauth]/route.ts`
- `src/app/api/admin/google-check/route.ts`

---

## Verification

End-to-end smoke after deploy:
1. **Health**: `curl https://pixibooks.fly.dev/api/health` → `{db:'ok',storage:'ok'}`.
2. **Auth round-trip**: sign up new user, log out, log back in.
3. **Photo upload**: upload 5 photos in `/create` → verify `photos` table rows + objects in `photos` bucket.
4. **Book save**: build a book, wait 2s, verify `books` row + `layout.json` in `book-assets` bucket.
5. **Razorpay test order**: complete checkout → confirm `orders` row + `fulfillment_jobs` advances `pending → succeeded`.
6. **PDF in storage**: object listing in `order-pdfs/{orderId}/` shows `cover.pdf` + `interior-*.pdf`.
7. **Owner zip**: `OWNER_EMAIL` inbox receives zip; opening it yields valid PDFs that pass `pdfinfo`.
8. **Admin download**: `/admin/orders` lists the order; clicking download serves the file via signed URL.
9. **Failure injection**: temporarily break SMTP creds → confirm `fulfillment_jobs.attempt` increments and retries succeed once creds are restored, no order data lost.
10. **Webhook backstop**: replay a Razorpay test webhook with the verify endpoint disabled → confirm fulfillment still runs.

---

## Phase 9 (later) — Razorpay re-enable

When ready to take real payments:
1. Add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` to Fly secrets.
2. Replace the stubbed signature check in `src/app/api/orders/verify/route.ts` with the real HMAC verification.
3. Implement `src/app/api/orders/webhook/route.ts`: verify webhook HMAC, insert fulfillment job (idempotent on `razorpayOrderId`).
4. Register the webhook URL in the Razorpay dashboard.

---

## Resolved questions (recap)

- **Owner**: single account `pixibooks@pixign.in` — credentials in `.env.txt`, will be seeded into Supabase Auth on first run.
- **Data migration**: clean cutover, no Drive import.
- **Custom domain**: deferred until after Fly smoke-tests pass.
- **Razorpay**: deferred to Phase 9.
- **Supabase tier**: free.

## Still open

- **`.env.txt` rename**: needs to become `.env.local` (dev) / Fly secrets (prod) before anything works.
- **Missing secrets**: `SUPABASE_SECRET_KEY`, `DATABASE_URL`, `DIRECT_URL`, `SMTP_*`, `APP_SECRET`, `CRON_SECRET` not yet supplied.
- **Owner password handling**: `OWNER_PASSWORD` plaintext in env is fine for first-boot seed, but the seed script should warn/no-op if the owner row already exists, and the env value should be rotated to a random string (or removed entirely) once the owner has logged in successfully.
