# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this app is

**PixiBooks** is a Next.js 14 (App Router) web app that turns user photos into print-ready photo books. Pipeline: **landing → studio (`/create`) → bag → checkout (PDF download) → async fulfillment**. Built by Pixign, Ahmedabad.

The codebase was migrated from NextAuth + Google Drive + Neon to **Supabase (Auth + Postgres + Storage) on Fly.io**. See `MIGRATION_PLAN.md` for phase context. Phases 5 (fulfillment worker), 6 (admin PDF download UI), and 9 (Razorpay re-enable) are **deferred** — the order/payment routes currently return `501`. Don't try to "implement" these unless explicitly asked.

## Commands

```bash
npm run dev      # Next.js dev server (defaults to :3000)
npm run build    # Production build (NEXT_PUBLIC_SUPABASE_* must be set at build time)
npm start        # Run the built app
npm run lint     # ESLint (eslint-config-next)
```

There is **no test runner and no formatter**. To typecheck manually: `npx tsc --noEmit`. Don't add Jest/Vitest unless asked. Replit-flavored dev (matches `.replit`): `npx next dev -H 0.0.0.0 -p 5000`.

### Database / storage / setup

```bash
npx drizzle-kit generate --name=<descriptive>   # Generate migration from src/db/schema.ts
npx tsx scripts/migrate.mts                     # Apply migrations (custom hash-tracked runner)
node scripts/setup-buckets.mjs                  # Create the 3 private Supabase buckets
npx tsx scripts/seed-owner.mts                  # Provision the owner from OWNER_EMAIL/OWNER_PASSWORD
```

**Migrations are immutable once applied.** `scripts/migrate.mts` records each `drizzle/*.sql` file's SHA256 in `_pixibooks_migrations`; editing an applied file is an error. Add a new migration instead.

### Verification (require working `.env.local`)

```bash
node scripts/verify-env.mjs                # Env shape sanity
npx tsx scripts/verify-phase1.mts          # Buckets + Supabase clients
npx tsx scripts/verify-phase2.mts          # Schema + cross-schema FK + auto-profile trigger
npx tsx scripts/verify-phase3.mts          # Auth surface + owner seed
npx tsx scripts/verify-phase4.mts          # Live photo upload, book save, signed URLs, ownership
npx tsx scripts/verify-phase4b.mts         # End-to-end PDF generation
```

### Deployment (Fly.io)

```bash
npx tsx scripts/fly-secrets.mts --bash     # Generate `fly secrets set` script from .env.local
fly deploy
```

`generate-covers.js` (root, not part of the build) renders cover preview PNGs from `/covers/*.svg` into `/output/`.

## Required environment

Validated by `src/lib/config.ts` (zod, **fail-fast at boot**). SMTP and Razorpay vars are read elsewhere and degrade gracefully.

**Public** (baked into the client bundle at build time):
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

**Server — required:**
- `SUPABASE_SECRET_KEY` — service-role key for admin auth + privileged storage ops
- `DATABASE_URL` — Supabase **pooler** connection (port 6543), runtime queries
- `APP_SECRET` — ≥32 chars; HMAC/signing

**Server — optional:**
- `DIRECT_URL` — Supabase direct connection (port 5432) for `drizzle-kit` and `migrate.mts`; falls back to `DATABASE_URL`
- `OWNER_EMAIL`, `OWNER_PASSWORD` — used only by `scripts/seed-owner.mts`
- `CRON_SECRET` — auth header for the (planned) fulfillment tick; falls back to `APP_SECRET`
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM` — order confirmation email; `src/lib/email.ts` no-ops without these
- Razorpay vars — not yet wired (Phase 9)

## Architecture (the parts that need multiple files to understand)

### State & persistence layers

The studio has **four** state layers and changes often need to land in more than one:

1. **`StudioContext`** (`src/context/StudioContext.tsx`, ~2200 LOC) — source of truth for `currentBook`, `bag`, photo upload progress, save status. **`saveBookToServer`** (formerly `saveBookToDrive`) is debounced 1.5s and POSTs FormData to `/api/books/save`. Returns a `revisionToken` (ISO timestamp) used for idempotent upsert verification.
2. **localStorage / sessionStorage** — `pixibooks_bag` (multi-book bag, blob URLs stripped before persisting), `pixibooks_save_states` (per-book status + revisionToken, 7-day TTL), `pixibooks_photo_hashes` in sessionStorage (clientPhotoId → sha256), `pixibooks_studio_alive` in sessionStorage (`{bookId, at}` refreshed every heartbeat — read on the next `/create` mount to detect tab kills and auto-resume the user's last book; see Tab-kill recovery below).
3. **Postgres (Drizzle)** — tables: `profiles`, `addresses`, `photos`, `books`, `book_photos`, `orders`, `fulfillment_jobs` (see `src/db/schema.ts`). `profiles.id` is FK'd to `auth.users.id` (cross-schema FK lives in `drizzle/0001_supabase_integration.sql`); a Postgres trigger auto-creates a `profiles` row on signup. `photos` is unique on `(user_id, sha256)` for cross-session dedupe. `book_photos` joins books → photos via `slot_key`.
4. **Supabase Storage** — three private buckets, accessed only through signed URLs from `src/lib/storage.ts`:
   - `photos` — `{userId}/{sha256}.{ext}`, long cache
   - `book-assets` — book layout JSON, fonts, stickers
   - `order-pdfs` — cover + interior PDFs (used by the deferred fulfillment worker)

### Tab-kill recovery

Mobile Safari and Android Chrome silently kill the tab when the studio's memory budget is exceeded — no JS error, no error boundary, just a blank tab + reload. Without intervention the user lands on the upload-images modal and loses session context, even though their work is auto-saved on the server.

`StudioPanels` writes `pixibooks_studio_alive` (`{bookId, at}`) into sessionStorage on every heartbeat tick (5 s). On the next `/create` mount, `StudioLayoutInner` checks the flag — if `at` is within 60 s, it re-fetches the book via `/api/books/{id}` and routes it through `loadSavedBookFromSession` (the same path My Books uses), so the user lands back in the studio on the book they were editing. Don't clear the flag on unmount — the time-staleness check is the only signal that distinguishes a clean reload from a tab kill.

If you change `loadSavedBookFromSession`'s sessionStorage shape, update the recovery effect in `src/app/create/page.tsx StudioLayoutInner` to match.

### Photo upload pipeline

Client hashes (SHA-256) and resizes (max 2400px JPEG q=0.85) via `src/lib/imageResize.ts`. The HEIC fallback at `/api/photos/heic-convert` decodes iPhone tiled-HEVC variants server-side via `sharp` when the browser's `heic2any` can't.

`src/lib/uploadQueue.ts` runs concurrency=2 with exponential backoff (3 retries), 45s stall timeout, and tab-backgrounding recovery. `/api/photos/stage` validates the hash, dedupes per-user, uploads to the `photos` bucket, and returns `{ id, sha256, isExisting, bucketPath }`. `/api/photos/staged` returns the user's full sha256→id map so the client can skip re-staging on session start.

### Photo proxy & thumbnail tiers

`/api/books/photo?id=…` is the canonical client surface for accessing user photos — never expose `photos.bucket_path` directly. The proxy cookie-authenticates, ownership-checks, and 302-redirects to a 5-minute signed URL.

It accepts an optional `w` parameter for thumbnails: **`?w=256` | `?w=512` | `?w=1024`**. The proxy resolves the thumb in two passes:

1. **Client-thumb fast path** (canonical, post-deploy). Every photo uploaded via `/api/photos/stage` is staged with an accompanying 512 px JPEG thumb generated client-side by `generateSmallThumbnail` (the same thumb the studio shows in-session today). `stage` writes it to `book-assets/{userId}/photo-thumbs/{sha256}.jpg`. The proxy probes that path first — if it exists, redirect. **Zero server CPU**, no `sharp` work, no first-open delay.
2. **Server lazy-resize fallback** (backfill, for photos uploaded before the client-thumb feature shipped). Downloads original, resizes via `sharp` (rotate → fit:inside → JPEG q75 mozjpeg), uploads to `book-assets/{userId}/photo-thumbs/{sha256}_w{N}.jpg`. Concurrent first-fetches are deduped in-process via `Map<path, Promise>` and capped at 3 in flight (sharp transiently holds 50-100 MB per resize). The width parameter only affects this path; the client-thumb fast path serves one canonical resolution regardless of `w`.

The fast path drains over time as users finish their pre-deploy books; the lazy-fallback could be deleted once those are gone (or replaced by a one-shot backfill script).

**Studio always uses thumbs.** `/api/books/[id]` emits `photoUrls` keyed by `slotKey` pointing at `?w=1024`. PDF generation reads the bucket originals directly server-side (`makePhotoFetcher` in `src/lib/pdf/`); print quality is unchanged.

**Upload-side wiring.** `UploadQueue.enqueue(photoId, file, thumb?)` accepts an optional 512 px thumb `File`. `addPhotos` takes a `(File | null)[]` parallel to its `files[]` array. Both `OnboardingFlow.handleGenerate` and `StudioContext.intakeRawFiles` (the canonical raw-file intake) generate the thumb via `generateSmallThumbnail` and forward it through. `stageAuxPhoto` (cover / intro images) generates one too. If thumb upload fails, the original photo upload still succeeds — `/api/photos/stage` swallows thumb failures and logs `photos.stage.thumb.fail`.

### AutoFlowEngine

`src/lib/AutoFlowEngine.ts` (143 LOC) is a **deterministic** smart-layout that maps a photo set to spread templates (Full Page, One Photo, Side by Side, Stacked, Big + Small, One Big Two Small, 4 Grid, 6 Grid, 9 Grid) based on count + orientation. It scatters photo counts across pages with a prime-7 stride to avoid clumping similar templates. Treat as pure — re-runs are idempotent for the same input. Per-slot pan/zoom/rotate is stored separately on `PageSlot.transforms` (with the slotW/H captured at commit) so re-runs preserve user pans.

### Auth (Supabase, cookie-based)

`src/middleware.ts` runs on every non-static path and calls `supabase.auth.getUser()` to refresh the cookie. **It does not gate routes** — gating happens in API handlers via `requireUser()` / `requireAdmin()` from `src/lib/auth-server.ts`. Both return either a `CurrentUser` or a `NextResponse` (401/403) you forward unchanged.

Three Supabase clients: `src/lib/supabase/server.ts` (RSC + route handlers, reads cookies), `browser.ts` (client components), `admin.ts` (lazy singleton with the service-role key, bypasses RLS — use only server-side, never import from a client component).

Client side: `src/lib/auth-client.ts` exposes `useSession()`, `signIn(provider, opts)`, `signOut()`; the provider is `src/components/providers/AuthProvider.tsx` which subscribes to `onAuthStateChange` and hydrates the profile from `/api/user/profile`. Admin = `profiles.is_admin = true` (no env-based allowlist); seeded via `scripts/seed-owner.mts`.

### Order pipeline — currently STUBBED

All three of `/api/orders/{create,verify,fulfill}` return **`501 Not Implemented`** with messages pointing at `MIGRATION_PLAN.md`. There is no `/api/orders/webhook`, no `src/lib/fulfillment/`, no `/api/cron/fulfillment-tick`, no `src/lib/orderPdf.ts`. The `fulfillment_jobs` table is provisioned but unused. The admin console (`src/app/admin/AdminConsole.tsx`) lists recent **paid** orders but per-order PDF download UI is not built (Phase 6).

The studio's PDF download (`/api/books/pdf` → `src/lib/pdf/clientDownload.ts` → zip) is the only end-to-end path that works today. Treat the order routes as boundaries until Phases 5/6/9 are explicitly green-lit.

### PDF generation

`/api/books/pdf` (POST `{books: [...]}`) generates cover + interior PDFs server-side, then bundles them into a zip:

- `src/lib/pdf/coverPdf.ts` — front + spine + back, embeds custom fonts via fontkit, draws stickers + title at trim/bleed
- `src/lib/pdf/interiorPdf.ts` — per-spread two-page rendering; photo refs resolve to bucket streams via `makePhotoFetcher`
- `src/lib/pdf/pdfConstants.ts` — trim sizes per `sizeKey` (keepsake / story / journey), 3 mm bleed, spine = 0.15 mm × pageCount + 4 mm
- `src/lib/pdf/pdfHelpers.ts` — colors / fonts / title centering
- `src/lib/pdf/clientDownload.ts` — client-side zip + download

Stack: `pdf-lib` (page assembly), `@pdf-lib/fontkit` (custom-font embedding), `@react-pdf/renderer` (declarative interior pages), `@resvg/resvg-js` (SVG → PNG for the cover SVGs in `/covers` + `/output`). Don't swap these naively — each fills a role the others can't.

### Migration runner

`scripts/migrate.mts` is a **custom hash-tracked runner** — not `drizzle-kit migrate`. It applies `drizzle/*.sql` in order and records each file's SHA256 in `_pixibooks_migrations`. Hash mismatch on a previously-applied file is an error. Author new SQL with `npx drizzle-kit generate --name=<...>`, then commit + run `migrate.mts`. Migrations connect via `DIRECT_URL` (port 5432), not the pooler.

## File-tree pointers (only the non-obvious ones)

- `src/app/create/page.tsx` — **~5300 LOC**; the entire studio UI plus bag and checkout. Studio changes will probably touch most of it.
- `src/context/StudioContext.tsx` — **~2200 LOC**; the studio state machine. The hook to extend for any new auto-saved field.
- `src/lib/stickers.ts` — sticker catalog (200+ assets) sourced from `/public/stickers/`. Adding stickers means dropping files there and regenerating.
- `src/lib/AutoFlowEngine.ts` — pure layout engine; treat as a function.
- `src/lib/pdf/` — print-ready PDF generation; mirrors the studio's transform model.
- `src/db/schema.ts` — Drizzle tables (schema-of-record); `drizzle/*.sql` is the migration history.
- `MIGRATION_PLAN.md` — authoritative for what's deferred (Phases 5/6/9) and why.
- `replit.md` — long-form per-task history; not authoritative for current behavior.
- `buildplan.txt` — design tokens (cream/brown/blush, Playfair + DM Sans, 8pt grid, fluid type).
- `Dockerfile` + `fly.toml` — Fly deploy (app `pixibooks-pixign`, region `bom`, `/api/health` check).

## Conventions worth knowing

- Path alias `@/*` → `./src/*` (see `tsconfig.json`).
- Design tokens live in `tailwind.config.ts` and `src/app/globals.css`. Prefer tokens over raw hex/px.
- `next.config.mjs` sets `output: 'standalone'` (for the Fly Docker image) and allows Replit dev origins — leave both alone unless asked.
- Razorpay is the planned **only** payment processor (INR). Don't introduce Stripe/PayPal.
- Image-heavy work goes through `sharp` server-side. Don't process raw images in API routes without it.
- `requireUser()` / `requireAdmin()` is the gating pattern in API routes — pass through the returned `NextResponse` on auth failure.
- Photos are surfaced through signed URLs only. Never expose `photos.bucket_path` to the client directly — go through `/api/books/photo?id=`.
- Don't edit an already-applied `drizzle/*.sql`; add a new migration.
- The studio's `saveBookToServer` (debounced 1.5s) is the canonical write path. Don't write to buckets from the client.
