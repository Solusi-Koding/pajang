# Pajang

Self-hosted link-in-bio storefront for Indonesian creators. Buyers pay straight to your own QRIS: no payment gateway, no per-transaction cut. One install runs one store on your own domain, on Cloudflare's free tier.

This is the open-source edition of [pajang.my.id](https://pajang.my.id). It ships the features of the hosted free plan, without the product limit.

[![React Router](https://img.shields.io/badge/React_Router-7-CA4245?logo=reactrouter&logoColor=white)](https://reactrouter.com)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers_·_D1_·_R2-F38020?logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/workers/)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle-ORM-C5F74F?logo=drizzle&logoColor=black)](https://orm.drizzle.team)
[![Better Auth](https://img.shields.io/badge/Better_Auth-1-000000)](https://www.better-auth.com)
[![MCP](https://img.shields.io/badge/MCP-server-6B4FBB)](https://modelcontextprotocol.io)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)

![A Pajang store on a phone: the store page, a product page, and the QRIS checkout with the unique-code amount](./docs/media/store.webp)

| Dashboard | Store editor |
|---|---|
| ![Dashboard with 30-day revenue, paid orders, visits, conversion, best-selling products and most-clicked links](./docs/media/dashboard.webp) | ![Store editor with draggable blocks on the left and a live phone preview on the right](./docs/media/editor.webp) |

Screenshots show the sample store from `npm run demo`.

---

## Features

- **Products**: digital files (with optional PDF watermark), online courses with progress and certificate, secret links, events with tickets and QR check-in, bookings by time slot, physical goods with stock and shipping, donations. Free products (Rp0) are delivered right away.
- **QRIS checkout**: your static QRIS becomes a dynamic one with the exact amount, plus a 3-digit unique code so you can match every payment against your QRIS statement.
- **Store page editor**: 3 theme presets, colors, gradients, fonts, card and button styles, header layouts, and blocks (product, catalog with search and filters, links, text, video/Spotify, image, gallery, FAQ, testimonials, countdown, affiliate links, callout, stats, price list). 12 ready-made templates.
- **Selling tools**: discount codes, flash sales with countdown, verified buyer reviews, categories and featured products, bulk product actions.
- **Stats**: store and product views, revenue, link clicks, and what buyers search for in your catalog.
- **Notifications**: email to buyers (order, payment, delivery, reminder for unpaid orders) and to you when a buyer marks an order as paid.
- **AI integration**: a remote MCP server at `/mcp`, so Claude, ChatGPT, Cursor and other MCP clients can manage products, orders, promos, reviews and the store design.

Not included (hosted Pro/Bisnis only): affiliate program, order bump, upsell, bundles, memberships, conversion funnel and traffic sources, push notifications, automatic WhatsApp, CSV export, premium themes and photo backgrounds.

## Stack

Everything runs in a single Cloudflare Worker.

- React Router v7 (SSR) via `@cloudflare/vite-plugin`
- D1 + Drizzle ORM (`app/lib/schema.ts`, migrations in `drizzle/`)
- R2 for covers and avatars (`pub/`, public), product files (`files/`) and payment proofs (`proofs/`), both private
- Better Auth (email + password, optional Google)
- Resend for email (optional; without it emails are only logged)

## How payment works

1. You upload a photo of your static QRIS. It is decoded in the browser (jsQR) and its CRC is verified on the server.
2. At checkout the static payload becomes a dynamic QRIS: tag `01` = `12`, tag `54` = amount, tip tags 55–57 removed, CRC16-CCITT recomputed (`app/lib/qris.ts`).
3. A 1–299 unique code is added so concurrent pending orders never share the same total.
4. The buyer taps "Saya sudah bayar" (optional proof upload). You get an email, check your QRIS statement, and confirm. Delivery (download links, course access, ticket, booking, tracking) is unlocked and emailed.

Guards worth knowing:

- Pending orders expire after 24 hours. A buyer can hold at most 5 unpaid orders per hour.
- Booking dates are re-validated on the server, and stock and quotas count pending, review and paid orders. After inserting, a checkout re-checks stock and slots and backs out if a simultaneous order got there first, so stock is never oversold and slots are never double-booked.
- Products can't be published until they're deliverable: a file for digital, a lesson for courses, an access link, an event date, or booking days and times.
- Seller-entered URLs (access, meeting, event, lesson video) are only stored as http(s).

## One store per install

- The store is served at `/`. Product pages are `/p/<slug>`, the catalog is `/katalog`, orders are `/o/<id>`.
- The first account created becomes the owner. After that, sign-up is closed (`hasOwner` in `app/lib/auth.server.ts`), including sign-up through Google.
- After signing up you name the store at `/mulai`, then a 5-step wizard at `/siapkan` sets up profile, style, first product, QRIS and sharing. The dashboard lives at `/dasbor`.

## Deploy to Cloudflare

You need a Cloudflare account (the free plan is enough) and Node.js 20+.

```bash
git clone https://github.com/Solusi-Koding/pajang.git && cd pajang
npm install
npx wrangler login

npx wrangler d1 create pajang          # copy the database_id into wrangler.jsonc
npx wrangler r2 bucket create pajang-media
```

In `wrangler.jsonc`, set `database_id`, and under `vars` set `APP_URL` (your final URL, e.g. `https://toko.example.com`), `APP_NAME` and `EMAIL_FROM`. Then:

```bash
npx wrangler secret put BETTER_AUTH_SECRET   # a long random string, e.g. `openssl rand -base64 32`
npm run db:migrate:remote
npm run deploy
```

Add your domain to the Worker under **Workers & Pages → pajang → Settings → Domains & Routes → Custom domain**, open it, and create the owner account.

Optional secrets:

- `RESEND_API_KEY`: send real emails. Verify your sending domain in Resend first and set `EMAIL_FROM` to an address on it.
- `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`: Google sign-in. Redirect URI: `<APP_URL>/api/auth/callback/google`.

Password hashing (scrypt) is CPU-heavy for the Workers Free 10 ms limit. It normally works; if signing in fails with error 1102, move to Workers Paid. The same goes for PDF watermarking of large files.

## Scheduled jobs

`app/lib/maintenance.server.ts` runs two jobs, each claimed atomically in the `job_runs` table so only one isolate runs it per window:

- every 15 minutes: expire unpaid orders and send unpaid-order reminders;
- daily: remove R2 uploads no store or product references (older than 2 days).

`wrangler.jsonc` registers a `*/15 * * * *` cron. Incoming requests also trigger the jobs (checked at most once a minute), so they keep running if you remove the cron because your account is out of cron slots.

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars   # fill BETTER_AUTH_SECRET at least
npm run db:migrate:local
npm run dev                      # http://localhost:5173
```

To try it with a filled-in store, load the demo: a sample creator shop with seven product types, a course, 48 orders, reviews, promo codes and 30 days of stats.

```bash
npm run demo                     # sign in with demo@example.com / demo12345
npm run demo -- --reset          # wipe the local database first
```

It writes to the local database unless you pass `--remote`. Don't run it with `--remote` against a store you use for real: `--reset` deletes everything.

If the dev server runs on another port, set `APP_URL` to match in `.dev.vars`, otherwise sign-in is rejected. Without `RESEND_API_KEY`, emails are logged to the console. Run the scheduled jobs by hand with `curl "http://localhost:5173/cdn-cgi/handler/scheduled"`.

Checks before a pull request:

```bash
npm run typecheck
npm run build
```

## AI integration (MCP)

Create an API token under `/dasbor/pengaturan` → "Integrasi AI (MCP)" (scope `write` or `read`; only the SHA-256 hash is stored). Send it as `Authorization: Bearer <token>`, or use `/mcp/<token>` for clients that only take a URL.

```bash
claude mcp add --transport http pajang https://toko.example.com/mcp --header "Authorization: Bearer pajang_..."
```

Tools call the same functions as the dashboard (`saveProduct`, `saveDiscount`, `confirmOrder`, …), so validation and buyer notifications behave identically.

## Rebranding

UI text and the footer link come from `app/lib/brand.ts`. Icons and the social preview image are in `public/`. Template sample images live in `public/demo/`; media keys starting with `demo/` resolve there.

## License

[AGPL-3.0-or-later](./LICENSE). If you run a modified version as a service for others, you must offer them its source code.
