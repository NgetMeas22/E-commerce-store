# RAIL — full-stack e-commerce

> Shopping that doesn't feel like a boring grid.

RAIL is a full-stack store for clothes, shoes, bags, watches and accessories. Its design comes from two reference videos:

- **A dark interactive "rack"** (video 2). Garments hang on a chrome rail and sway when you brush past them with the cursor. You drag the rail with inertia, click a garment to pull it forward, and double-click to send it flying into your bag.
- **A light frosted-glass "fitting room"** (video 1). It has sliding category pills and a giant faded category word behind the selected item. A depth carousel of glass cards surrounds the centre stage, and a glass dock holds size, colour and add-to-bag.

The rest of the store (shop, product, bag, checkout, account and admin) carries the same glass-and-motion language through, with stable layouts so nothing gets harder to use.

`docs/rail-motion-demo.mp4` is a 35-second screen capture of the animations. `docs/PLAN.md` has the full research and plan.

| | |
|---|---|
| ![Rack hero](docs/screenshots/01-home-rack.png) | ![Fitting room](docs/screenshots/02-fitting-room.png) |
| ![Shop](docs/screenshots/04-shop-filters.png) | ![Product](docs/screenshots/05-product.png) |

---

## Stack

| Layer | Tech |
|---|---|
| Frontend | **Next.js 16** (App Router, Turbopack) · React 19 · TypeScript · **Tailwind CSS v4** · **Motion** (Framer Motion) · Lenis · lucide-react · react-hook-form + zod · sonner |
| Backend | **Node.js · Express 5** REST API · TypeScript · zod validation · JWT in an httpOnly cookie · bcrypt · helmet · rate limiting |
| Database | **PostgreSQL** · **Prisma 7** (driver adapter `@prisma/adapter-pg`) |
| Tests | Vitest + Supertest (23 API integration tests) · Playwright end-to-end walkthrough |

```
rail/
├─ apps/
│  ├─ api/                     Express REST API
│  │  ├─ prisma/               schema.prisma · migrations/ · seed.ts (38 products, 7 categories)
│  │  ├─ src/
│  │  │  ├─ modules/           auth · catalog · cart · wishlist · orders · addresses · admin
│  │  │  ├─ middleware/        session (JWT cookie) · error handler
│  │  │  └─ lib/               prisma client · validation · auth · http errors
│  │  └─ tests/                API integration tests
│  └─ web/                     Next.js storefront
│     └─ src/
│        ├─ app/               routes (home, shop, category, product, bag, checkout, account, admin…)
│        ├─ components/        rack/ · fitting/ · product/ · shop/ · cart/ · checkout/ · layout/ · ui/
│        └─ lib/               API clients, types, helpers
├─ docker-compose.yml          local Postgres (creates rail + rail_test)
└─ docs/                       plan, reference frames, motion demo
```

The web app proxies `/api/*` to Express via Next rewrites. That keeps the session cookie first-party (httpOnly, SameSite=Lax) and avoids CORS.

---

## Getting started

**Prerequisites:** Node.js ≥ 20.9, and either Docker or a local PostgreSQL 14+ (for example, installed with pgAdmin).

Every command below works the same in Windows cmd, PowerShell, macOS and Linux. Run them from the `rail/` folder.

```bash
# 1. Install everything (also generates the Prisma client)
npm install

# 2. Database: either start the bundled Postgres in Docker…
npm run db:up
#    …or create an empty database in your own PostgreSQL (pgAdmin → Databases → Create)
#    and set DATABASE_URL / TEST_DATABASE_URL in apps/api/.env (see below).

# 3. Create tables and load demo data
npm run setup            # = prisma migrate deploy + seed

# 4. Run API (:4000) and web (:3000) together
npm run dev
```

Open http://localhost:3000. The API health check is at http://localhost:4000/api/health.

`npm run dev` and `npm run setup` first run `scripts/preflight.mjs`. It stops with a clear message if `npm install` was never run (instead of `'tsx' is not recognized`), creates `apps/api/.env` and `apps/web/.env.local` from their `.env.example` templates if they're missing, and checks that `DATABASE_URL` parses.

**Connecting to your own PostgreSQL.** In `apps/api/.env`:

```env
DATABASE_URL="postgresql://postgres:<password>@localhost:5432/<your-database>?schema=public"
TEST_DATABASE_URL="postgresql://postgres:<password>@localhost:5432/rail_test?schema=public"
```

URL-encode special characters in the password: `@` → `%40`, `#` → `%23`, `/` → `%2F`, `?` → `%3F`, `%` → `%25`. `TEST_DATABASE_URL` must point at a different database. `npm test` wipes it, and creates it if it doesn't exist.

**Re-seeding is guarded.** Seeding wipes users, orders and products, so `npm run db:seed` (and `npm run setup`) refuses to run when the database has accounts other than the demo users. Use `npm run db:seed -- --force` when you really want a reset.

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Customer (has past orders and an address) | `demo@rail.shop` | `Demo1234!` |
| Admin (dashboard, products, orders) | `admin@rail.shop` | `Admin123!` |

The sign-in page has one-click buttons that fill these in.

### Test cards (payments are simulated; no card data is stored)

| Card | Result |
|---|---|
| `4242 4242 4242 4242`, any future expiry, any CVC | Succeeds |
| `4000 0000 0000 0002` | Declined (shows the decline flow) |
| Any number that fails the Luhn check | Inline validation error |

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API + web in watch mode |
| `npm run build` / `npm start` | Production build / serve |
| `npm run setup` | Apply migrations and seed |
| `npm run db:seed` | Re-seed (wipes catalogue, users and orders) |
| `npm run db:reset` | Drop, re-migrate and re-seed |
| `npm test` | API integration tests against the `rail_test` database (migrates and seeds it automatically) |
| `npm run typecheck` | TypeScript across both apps |
| `npm run db:studio -w apps/api` | Prisma Studio |

---

## Features

**Shopping**
- **Home:** dark Rack hero (hover to sway, drag with inertia, trackpad sideways scroll, click for a shared-layout quick view, double-click for fly-to-bag), the Fitting Room, a bento category grid, a scroll-linked editorial and new arrivals.
- **Shop and categories:** URL-driven filters (size, colour, price, new, sale), removable applied-filter chips, sort, show more, and a **Grid ⇄ Rack view toggle**. Filters sit in a sidebar on desktop and a drawer on mobile.
- **Product page:** cursor-follow zoom, colourway thumbnails, live recolouring, size pills with sold-out states, stock messaging, a size guide, accordions, a sticky buy bar once the main button scrolls away, and related products.
- **Search:** a ⌘K or `/` command palette with live suggestions and keyboard navigation.
- **Bag:** a drawer and a full page, quantity steppers, a free-shipping meter, rolling totals, and "In bag" badges on product cards.
- **Wishlist:** a heart with a burst animation. Guests keep it in localStorage and it merges into the account on sign-in.
- **Checkout:** guest checkout is the default path. Three animated steps (shipping → payment → review), saved addresses, card brand detection and formatting, and decline handling. The confirmation page draws an animated checkmark.

**Accounts:** register and sign in (the guest bag and wishlist merge on login), profile and password changes, an order history with a status timeline and cancel-before-shipping, and address management.

**Admin** (`/admin`, admin role only): a dashboard with revenue, orders, customers and low stock. You can create, edit, archive and delete products, with a live art preview and a variant and stock editor. Orders can be filtered by status, and cancelling one restocks it automatically.

**Backend guarantees:** prices are always recomputed on the server. Stock is decremented atomically in a transaction, so overselling isn't possible. Orders keep snapshots of line items, so history survives product edits. Guests view their orders through a secret access token, and only the card brand and last 4 digits are stored.

---

## REST API (prefix `/api`)

| Area | Endpoints |
|---|---|
| Health | `GET /health` |
| Auth | `POST /auth/register` · `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` · `PATCH /auth/me` |
| Catalog | `GET /categories` · `GET /products?q&category&min&max&sizes&colors&sort&page&limit&new&sale&featured` · `GET /products/facets` · `GET /products/:slug` · `GET /search/suggest?q` |
| Bag | `GET /cart` · `POST /cart/items` · `PATCH /cart/items/:id` · `DELETE /cart/items/:id` · `DELETE /cart` · `POST /cart/merge` · `POST /cart/resolve` (guest pricing) |
| Wishlist | `GET /wishlist` · `POST /wishlist` · `DELETE /wishlist/:productId` · `POST /wishlist/merge` · `POST /wishlist/resolve` |
| Addresses | `GET/POST /addresses` · `PATCH/DELETE /addresses/:id` |
| Orders | `POST /orders` (guest or user) · `GET /orders` · `GET /orders/:number[?token]` · `POST /orders/:number/cancel` |
| Admin | `GET /admin/stats` · `GET/POST /admin/products` · `GET/PATCH/DELETE /admin/products/:id` · `POST/PATCH/DELETE /admin/categories[/:id]` · `GET /admin/orders?status` · `PATCH /admin/orders/:id` |

Errors share one shape: `{ "error": { "code", "message", "details": { "fields": { "email": "…" } } } }`. The forms map `fields` onto their inputs.

---

## Design system and motion

- **Tokens** (in `apps/web/src/app/globals.css`): ink `#121212`, paper `#F5F2EC`, sand, stone, sage `#7D8C6E` and stage `#0B0B0C`. Fonts are Geist Sans and Instrument Serif (both self-hosted from npm). There are glass surfaces, 20/28 px radii and an expo-out easing curve.
- **Product imagery:** every product renders original, shaded SVG art (`components/product/ProductArt.tsx`, 22 kinds) that recolours live when you pick a swatch. To switch to real photography, add rows to `ProductImage`. The schema and API already carry `images[]`.
- **Every animation has a job.** Sway gives feedback, drag lean gives a sense of physicality, shared-layout quick view keeps your place, fly-to-bag confirms where the item went, the depth carousel shows spatial hierarchy, and sliding pills show state changes. Motion sticks to transform, opacity and filter, and everything respects `prefers-reduced-motion` (Lenis turns off as well).
- **Accessibility:** a skip link, keyboard paths for the Rack (Enter to view, `A` to add) and the Fitting Room (←/→), ARIA radios for size and colour, `aria-live` quantities, focus rings, and ESC to close every overlay.

---

## Notes

- **Migrations:** the initial migration (`apps/api/prisma/migrations/20261201000000_init`) was written by hand in Prisma's exact format, because the build sandbox couldn't download Prisma's engine binaries. It matches `schema.prisma`. If `prisma migrate dev` ever reports drift on your machine, run `npm run db:reset`.
- **Payments** are simulated in `apps/api/src/modules/orders/payment.ts`. To swap in Stripe, replace `chargeCard()` with a PaymentIntent confirmation. The order flow around it stays the same.
- **Production:** set a long random `JWT_SECRET` and `NODE_ENV=production` (that makes cookies `secure`), set `API_URL` for the web app, and run `npm run db:migrate` on deploy.
