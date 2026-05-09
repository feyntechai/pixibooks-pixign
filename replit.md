# PixiBooks

A Next.js website for creating and customizing photo books with integrated payment and fulfillment.

## Run & Operate

- **Dev server**: `npx next dev -H 0.0.0.0 -p 5000`
- **Admin seed**: `npx tsx scripts/seed-admin.ts` (creates `admin@gmail.com` with `admin123`)
- **Environment Variables**:
    - `DATABASE_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`
    - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_DRIVE_FOLDER_ID`, `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`
    - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`
    - `GOOGLE_SHEET_ID`
    - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`
    - `ADMIN_EMAILS` (comma-separated for admin panel access)

## Stack

- **Framework**: Next.js 14.2.35 (App Router)
- **Language**: TypeScript
- **Styling**: Tailwind CSS 3.4.1, PostCSS
- **UI**: React 18, Framer Motion, Lucide React, dnd-kit
- **Image Processing**: Sharp, @resvg/resvg-js
- **Auth**: NextAuth.js v4 (Credentials, Google OAuth), bcryptjs
- **Database**: PostgreSQL, Drizzle ORM
- **Cloud Storage**: Google Drive API
- **Payments**: Razorpay
- **Email**: Nodemailer
- **Sheets**: Google Sheets API

## Where things live

- `/src/app`: Next.js pages and API routes (auth, books, orders, user)
- `/src/components`: Reusable UI components (`sections/`, `studio/`, `ui/`, `providers/`)
- `/src/context/StudioContext.tsx`: Global studio state, multi-book bag system
- `/src/db`: Drizzle schema and database connection
- `/src/lib`: Utilities (AutoFlowEngine, auth config, Google Drive, email, Google Sheets, upload queue)
- `/src/types/next-auth.d.ts`: NextAuth type augmentations
- `/covers` & `/output`: SVG source assets and rendered PNG cover images
- `drizzle.config.ts`: Drizzle ORM configuration
- `next.config.mjs`: Next.js configuration
- `tailwind.config.ts`: Tailwind CSS custom tokens

## Architecture decisions

- **Immutable User IDs for Drive**: User folders in Google Drive are keyed by immutable `userId` to ensure stable storage paths regardless of user email changes.
- **Client-side Image Staging**: Photos are uploaded to a staging area on the server in the background and deduped by hash, allowing for efficient re-use and robust saving without re-uploading binary data with every book save.
- **Internal API Secret Protection**: Critical fulfillment and admin endpoints are protected by an internal secret (`NEXTAUTH_SECRET`) rather than relying solely on session authentication, enabling secure server-to-server communication and admin proxies.
- **Graceful Degradation**: Core features like Google Drive storage, Google Sheets logging, and email notifications are designed to fail independently without blocking the user's payment success, ensuring a resilient checkout experience.
- **Cover-Fit-and-Pan Model**: Image adjustments within book slots use CSS transforms with specific clamping and zoom-towards-pointer logic, ensuring images always cover the slot while maintaining aspect ratios and intuitive user control.

## Product

- User authentication via email/password or Google OAuth.
- Creation and customization of photo books with multiple size options (keepsake, story, journey).
- Multi-book shopping bag system with persistent storage.
- Secure checkout process with Razorpay integration.
- Order fulfillment pipeline including print-ready PDF generation, image storage in Google Drive, and order logging in Google Sheets.
- User profile management with saved addresses.
- Admin panel for monitoring recent orders and testing Google service connectivity.

## User preferences

- _Populate as you build_

## Gotchas

- **Google Service Account Setup**: Ensure the Google Drive root folder and Google Sheet are explicitly shared with the service account's client email as Editor.
- **Admin Access**: The `/admin` panel is only accessible if `ADMIN_EMAILS` environment variable is set and includes the logged-in user's email.
- **Admin Seed Script**: The `scripts/seed-admin.ts` script is a one-off operation and is not automatically re-run; manual execution is required for initial admin user setup.
- **Internal Endpoints**: Internal API routes (`/api/orders/fulfill`, `/api/admin/google-check`, `/api/admin/test-export`) require `NEXTAUTH_SECRET` in the request body or `X-Internal-Secret` header.

## Pointers

- **Next.js Documentation**: `https://nextjs.org/docs`
- **NextAuth.js Documentation**: `https://next-auth.js.org/`
- **Drizzle ORM Documentation**: `https://orm.drizzle.team/`
- **Tailwind CSS Documentation**: `https://tailwindcss.com/docs`
- **Google APIs Node.js Client**: `https://github.com/googleapis/google-api-nodejs-client`
- **Razorpay Documentation**: `https://razorpay.com/docs/`