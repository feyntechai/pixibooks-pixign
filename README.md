# PixiBooks

A Next.js 14 web app that turns user photos into print-ready photo books. Users upload photos, an auto-layout engine maps them onto book spreads, and the result is generated as cover + interior PDFs ready for print fulfillment.

Built by [Pixign](https://pixign.in), Ahmedabad, India.

## Tech stack

- **Next.js 14** (App Router) + **React 18** + **TypeScript 5**
- **Tailwind CSS** + **Framer Motion** for the studio UI
- **@dnd-kit** for the drag-and-drop spread editor
- **Supabase** (Postgres + Auth + Storage) for persistence
- **Drizzle ORM** with custom migrations runner
- **pdf-lib** + **@pdf-lib/fontkit** + **@react-pdf/renderer** + **@resvg/resvg-js** for print-ready PDF generation
- **Sharp** for image processing
- **Fly.io** for hosting (Dockerized standalone Next build)

## Quick start

### 1. Clone and install

```bash
git clone https://github.com/Panipuriboi/pixibooks.git
cd pixibooks
npm install
```

### 2. Create a Supabase project

1. Sign up at [supabase.com](https://supabase.com) and create a new project (free tier is fine).
2. From **Project Settings → Database → Connection string**, copy:
   - **Transaction pooler** (port 6543) → `DATABASE_URL`
   - **Direct connection** (port 5432) → `DIRECT_URL`
3. From **Project Settings → API Keys**, copy:
   - **URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - **Publishable key** → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - **Secret key** (`sb_secret_...`) → `SUPABASE_SECRET_KEY`

### 3. Configure env

Copy [.env.example](.env.example) to `.env.local` and fill in the values:

```bash
cp .env.example .env.local
# then edit .env.local
```

Generate the two app-side secrets with:

```bash
node -e "console.log('APP_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('CRON_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
```

`OWNER_EMAIL` / `OWNER_PASSWORD` are the credentials of the admin user — used by the seed script and to access `/admin`.

### 4. Run migrations and provision storage

```bash
# Apply DB schema (creates profiles, books, photos, orders, etc.)
npx tsx scripts/migrate.mts

# Create the three private storage buckets
node scripts/setup-buckets.mjs

# Seed the owner account (creates auth.users + flips profiles.is_admin = true)
npx tsx scripts/seed-owner.mts
```

### 5. Run dev server

```bash
npm run dev
# open http://localhost:3000
```

Sign in at the landing page with the owner email/password. Hit `/create` to enter the studio.

## Deploying to Fly.io

This repo ships ready for Fly. Edit [fly.toml](fly.toml) — change `app = "pixibooks-pixign"` to your own app name, and the two `[build.args]` values to YOUR Supabase publishable URL and key. Then:

```bash
fly auth login
fly apps create your-app-name

# Set runtime secrets (regenerates from .env.local)
npx tsx scripts/fly-secrets.mts --ps1   # PowerShell
# or
npx tsx scripts/fly-secrets.mts --bash  # bash
.\_fly-secrets.ps1                      # or: bash _fly-secrets.sh

fly deploy
```

[Dockerfile](Dockerfile) is a multi-stage Debian-slim build (~270 MB). Fly's remote builder handles it — no local Docker needed.

## Project structure

```
src/
├── app/                    Next.js App Router — pages and API routes
│   ├── create/            The studio: upload, layout, customize, bag, checkout
│   ├── my-books/          Saved books list (loads from /api/books/list)
│   ├── orders/            User's order history
│   ├── profile/           Profile + saved addresses
│   ├── admin/             Owner-only console (gated by profiles.is_admin)
│   └── api/               Auth, books, photos, orders, dev-images
├── components/            UI (Navbar, AuthModal, Button, Container) and providers
├── context/StudioContext  ~600 LOC studio state — currentBook, bag, save status, upload queue
├── db/
│   ├── schema.ts          Drizzle tables: profiles, books, photos, orders, fulfillment_jobs
│   └── index.ts           Lazy-initialized pg pool via Drizzle
├── lib/
│   ├── auth-client.ts     useSession() + signIn/signOut on top of Supabase Auth
│   ├── auth-server.ts     getCurrentUser/requireUser/requireAdmin for API routes
│   ├── supabase/          server / browser / admin (service-role) clients
│   ├── storage.ts         Single abstraction for Supabase Storage ops
│   ├── pdf/               Cover + interior PDF generators (pdf-lib + fontkit)
│   ├── AutoFlowEngine.ts  Photo → spreads layout algorithm
│   └── config.ts          zod-validated env, fail-fast on misconfiguration
└── middleware.ts          Refreshes Supabase auth cookie on every request

drizzle/                   SQL migrations (apply with scripts/migrate.mts)
scripts/                   Setup, seed, and verification scripts
testimages/                Sample images for the studio's "Load test images" dev shortcut
public/                    Static assets — fonts, stickers, branding
covers/, output/           SVG sources and rendered covers
```

## Architecture notes

- **Photos** are deduped by SHA-256 hash in the `photos` table. Same content uploaded twice returns the same row id. Files live at `{userId}/{sha256}.{ext}` in the `photos` bucket.
- **Books** store the entire layout JSON in `books.layout_json`. The `book_photos` join table maps client-side photo refs (`slotKey`) to `photos.id`.
- **Auth** uses Supabase Auth with cookie-based sessions managed by `@supabase/ssr`. A trigger on `auth.users` auto-creates a matching `public.profiles` row on signup.
- **PDFs** are generated server-side by `/api/books/pdf` — the client converts photos to base64 in the browser and POSTs `{books: [...]}`. Cover and interior PDFs are zipped and returned as a download.
- **Drizzle** is the source of schema truth. Migrations live in [drizzle/](drizzle/) and apply via [scripts/migrate.mts](scripts/migrate.mts) — a transactional runner with hash-tracked idempotency.

For the original Drive→Supabase migration story see [MIGRATION_PLAN.md](MIGRATION_PLAN.md).

## Commands

```bash
npm run dev      # Dev server on :3000
npm run build    # Production build (set NEXT_PUBLIC_* env vars first)
npm start        # Run the production build
npm run lint     # ESLint

# Schema changes:
npx drizzle-kit generate --name=<descriptive-name>
npx tsx scripts/migrate.mts

# Verification scripts (each requires a working .env.local):
node scripts/verify-env.mjs
npx tsx scripts/verify-phase1.mts   # buckets + clients
npx tsx scripts/verify-phase2.mts   # schema + triggers + RLS
npx tsx scripts/verify-phase3.mts   # auth surface + owner seed
npx tsx scripts/verify-phase4.mts   # storage + book save/load + photo proxy
npx tsx scripts/verify-phase4b.mts  # PDF gen end-to-end
```

## License

MIT — see [LICENSE](LICENSE).

## Forking notes

Before deploying your own copy:

- Replace `app = "pixibooks-pixign"` in [fly.toml](fly.toml) with your own Fly app name.
- Replace the two `[build.args]` values in [fly.toml](fly.toml) with **your** Supabase project's URL and publishable key. The committed values point at the original Pixign project — keeping them means your deploy authenticates against an account you don't control.
- Set your own runtime secrets via `fly secrets set` (or use `scripts/fly-secrets.mts` to generate the command from your `.env.local`).
