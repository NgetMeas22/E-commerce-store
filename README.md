# KRAMA — full-stack e-commerce

> Shopping that doesn't feel like a boring grid.

KRAMA is a full-stack store for clothes, shoes, bags, watches and accessories. Its design comes from two reference videos:

- **A dark interactive "rack"** (video 2). Garments hang on a chrome rail and sway when you brush past them with the cursor. You drag the rail with inertia, click a garment to pull it forward, and double-click to send it flying into your bag.
- **A light frosted-glass "fitting room"** (video 1). It has sliding category pills and a giant faded category word behind the selected item. A depth carousel of glass cards surrounds the centre stage, and a glass dock holds size, colour and add-to-bag.

The rest of the store (shop, product, bag, checkout, account and admin) carries the same glass-and-motion language through, with stable layouts so nothing gets harder to use.

`docs/krama-motion-demo.mp4` is a 35-second screen capture of the animations. `docs/PLAN.md` has the full research and plan.

| | |
|---|---|
| ![Rack hero](docs/screenshots/01-home-rack.png) | ![Fitting room](docs/screenshots/02-fitting-room.png) |
| ![Shop](docs/screenshots/04-shop-filters.png) | ![Product](docs/screenshots/05-product.png) |

---

## Stack

| Layer | Tech |
|---|---|
| Frontend | **Next.js 16** (App Router, Turbopack) · React 19 · TypeScript · **Tailwind CSS v4** · **Motion** (Framer Motion) · Lenis · lucide-react · react-hook-form + zod · sonner |
| Backend | **Node.js · Express 5** REST API · TypeScript · zod validation · DB-backed sessions (15-min access token + rotating refresh token) · bcrypt (cost 12) · TOTP two-factor · role permissions · audit log · helmet · CSRF origin checks · rate limiting · pino logs · multer + sharp (photo processing) · Anthropic SDK (AI product drafts) |
| Database | **PostgreSQL** · **Prisma 7** (driver adapter `@prisma/adapter-pg`) |
| Tests | Vitest + Supertest (67 API integration tests) · Playwright end-to-end walkthrough |

```
krama/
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
├─ docker-compose.yml          local Postgres (creates krama + krama_test)
└─ docs/                       plan, reference frames, motion demo
```

The web app proxies `/api/*` to Express via Next rewrites. That keeps the session cookie first-party (httpOnly, SameSite=Lax) and avoids CORS.

---

## Getting started

**Prerequisites:** Node.js ≥ 20.9, and either Docker or a local PostgreSQL 14+ (for example, installed with pgAdmin).

Every command below works the same in Windows cmd, PowerShell, macOS and Linux. Run them from the project folder (the one with this README).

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

`npm run dev` and `npm run setup` first run `scripts/preflight.mjs`. It stops with a clear message if `npm install` was never run (instead of `'tsx' is not recognized`), creates `apps/api/.env` and `apps/web/.env.local` from their `.env.example` templates if they're missing (with a new random `JWT_SECRET` and `DATA_ENCRYPTION_KEY` in the API's), and checks that `DATABASE_URL` parses and that `NODE_ENV` and a real `JWT_SECRET` are set.

**Connecting to your own PostgreSQL.** In `apps/api/.env`:

```env
DATABASE_URL="postgresql://postgres:<password>@localhost:5432/<your-database>?schema=public"
TEST_DATABASE_URL="postgresql://postgres:<password>@localhost:5432/krama_test?schema=public"
```

URL-encode special characters in the password: `@` → `%40`, `#` → `%23`, `/` → `%2F`, `?` → `%3F`, `%` → `%25`. `TEST_DATABASE_URL` must point at a different database. `npm test` wipes it, and creates it if it doesn't exist.

**Re-seeding is guarded.** Seeding wipes users, orders and products, so `npm run db:seed` (and `npm run setup`) refuses to run when the database has accounts other than the demo users. Use `npm run db:seed -- --force` when you really want a reset.

### Demo accounts

| Role | Email | Password | What it can do |
|---|---|---|---|
| Super admin | `superadmin@krama.shop` | `Owner1234!` | Everything, including changing roles. **Must set up two-factor on first sign-in** (scan the QR code with Google Authenticator, Microsoft Authenticator, 1Password, …). |
| Admin | `admin@krama.shop` | `Admin123!` | Products and prices, orders, customers, inventory, audit log. Can't change roles. Two-factor optional. |
| Staff | `staff@krama.shop` | `Staff1234!` | Orders and stock only. Can't change prices, products, users or roles. Sees the dashboard without revenue. |
| Customer | `demo@krama.shop` | `Demo1234!` | Shopping and their own account (has past orders and an address). |

The sign-in page has one-click buttons that fill these in. Older databases can get the missing demo accounts without a reset: `npm run db:demo-users` (it only adds accounts that don't exist).

**These passwords are public, so demo data stays out of a live store.**

- The one-click buttons show only in development. A production build shows them only when `NEXT_PUBLIC_DEMO_ACCOUNTS=true` (for a public demo site).
- `npm run db:seed`, `npm run setup`, `npm run db:demo-users` and `npm run db:demo-orders` refuse to run when `NODE_ENV=production`, unless `ALLOW_DEMO_DATA=true` (again, only for a public demo site).

### Your own admin account (live store)

On a live store, run the migrations (`npm run db:migrate`) instead of `npm run setup`, then create the owner's account:

```bash
npm run admin:create -- --email you@example.com --name "Your Name"
```

- It makes a super admin. Two-factor setup is required at the first sign-in.
- The password comes from `ADMIN_PASSWORD` if you set it; otherwise a random one is printed once. Change it after you sign in.
- If the email already has an account (for example, you registered on the site first), it only promotes that account and keeps its password.

In development, emails (verification links, password-reset links) are printed in the API terminal instead of being sent. Set `SMTP_URL` to send real email.

### Test payments (development only)

**KRAMA does not take real payments yet.** In development and tests, checkout uses a **demo payment provider**. It never asks for card details and no money moves. After *Place order*, the checkout shows **Simulate a successful payment** and **Simulate a declined payment**, plus a countdown.

- Success: the order becomes paid and the bag is emptied.
- Decline, cancel or time running out (15 minutes): the order is cancelled, the reserved stock goes back, and the bag stays as it was.

Checkout uses it only when `PAYMENT_PROVIDER=demo` (the example `.env` sets this). An empty `PAYMENT_PROVIDER` means checkout is closed. The demo provider is refused when `NODE_ENV=production`, and also when `WEB_ORIGIN` or `EXTRA_ALLOWED_ORIGINS` is a public address. LAN addresses such as `192.168.x.x` count as local. `ALLOW_DEMO_PAYMENTS=true` lifts the public-address check outside production, for a test site that takes no real orders. See [Payments](#payments) for how it works and what a real provider still needs.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API + web in watch mode |
| `npm run build` / `npm start` | Production build / serve |
| `npm run setup` | Apply migrations and seed |
| `npm run db:seed` | Re-seed (wipes catalogue, users and orders) |
| `npm run db:demo-users` | Add any missing demo accounts (one per role) without touching anything else |
| `npm run db:demo-orders` | Add a year of demo sales history (48 demo customers, ~400 orders, all on `@demo.krama.shop`) so the dashboard has data. `npm run db:demo-orders -- --remove` deletes it again |
| `npm run db:reset` | Drop, re-migrate and re-seed |
| `npm test` | API integration tests against the test database (`TEST_DATABASE_URL`) (migrates and seeds it automatically) |
| `npm run typecheck` | TypeScript across both apps |
| `npm run db:studio -w apps/api` | Prisma Studio |

---

## Features

**Shopping**
- **Home:** dark Rack hero, the Fitting Room, Try the Look, the Shoe Room, a bento category grid, a scroll-linked editorial and new arrivals.
- **The Rack:** hover a piece and it lifts forward while its neighbours step back, and its name and price slide into the hint line. Drag with inertia, use trackpad sideways scroll, or double-click for fly-to-bag. Click opens a full-screen **spotlight**: the piece swings onto a rail under a light, colour tags hang beside it on strings, neighbours wait blurred at the sides, and ←/→ or a swipe moves along the rack. A **Front / Back** toggle (or F) turns garments round in 3D to a drawn back view.
- **Try the Look:** six styled outfits stand in a lineup with depth of field: the centre look is sharp, the rest recede and blur. A cursor badge says VIEW. Clicking the centre look steps into it, with numbered pins on every piece. The "In this look" panel has a size per piece, single adds, and *Add full look to bag*. An auto-play timeline moves through the looks and pauses on hover or when off screen.
- **The Shoe Room** (home and the Shoes page): pairs float in a real CSS 3D space at different depths. The room tilts with the pointer, far pairs fall out of focus, and hovering a pair names it in giant type. Clicking flies the pair into a crisp close-up: it sways in 3D, drag turns it, and it comes with sizes, colours, thumbnails and a pager.
- **Hover depth everywhere:** product cards and category tiles tilt towards the cursor with a soft light sheen (off with reduced motion).
- **Shop and categories:** URL-driven filters (size, colour, price, new, sale), removable applied-filter chips, sort, show more, and a **Grid ⇄ Rack view toggle**. Filters sit in a sidebar on desktop and a drawer on mobile.
- **Product page:** cursor-follow zoom, colourway thumbnails, live recolouring, size pills with sold-out states, stock messaging, a size guide, accordions, a sticky buy bar once the main button scrolls away, and related products.
- **Search:** a ⌘K or `/` command palette with live suggestions and keyboard navigation.
- **Bag:** a drawer and a full page, quantity steppers, a free-shipping meter, rolling totals, and "In bag" badges on product cards.
- **Wishlist:** a heart with a burst animation. Guests keep it in localStorage and it merges into the account on sign-in.
- **Checkout:** guest checkout is the default path. It has three animated steps (shipping → payment method → review) and saved addresses. After *Place order* comes a payment step: the order is reserved and waits for the payment provider, with a countdown. Decline, expiry and cancel all keep the bag. No card details are ever asked for. The confirmation page draws an animated checkmark only for paid orders; otherwise it shows *Waiting for your payment* or *This order wasn't paid*.

**Krama, the shopping assistant:** a chat button on every store page (not in checkout, sign-in or the back office). Krama answers in Khmer or English, following the language of each message, and runs on Google Gemini. It can:
- search the catalogue (it turns Khmer requests into English search words) and show product cards with *View* and *Add to bag*, including the fly-to-bag animation;
- give size help from real stock;
- suggest outfits from *Try the look*;
- track orders: signed-in customers see their own; guests need the order number **and** checkout email;
- answer store questions from facts taken from the configuration (shipping, tax, payment, cancelling).

What it does *not* do:
- Change orders, the bag or accounts. It is read-only.
- Ask for card numbers.
- Invent policies. Returns, delivery times and contact details stay "not published" until you fill them in `apps/api/src/modules/assistant/store-info.ts`.
- Store conversations. The browser tab keeps them, and the API logs only which tools were used and how long a reply took.

Krama is rate-limited (12 messages a minute, 300 a day per visitor) and shows a *Talk to a person* link when `SUPPORT_CONTACT_URL` or `SUPPORT_EMAIL` is set.

**Krama for the team:** the same chat button in the back office, for Staff, Admin and Super Admin. It only uses what the person's role allows, so Staff never see revenue or customer accounts. It can:
- summarise sales and best sellers;
- find orders and explain one in detail;
- report stock and products;
- look up customers;
- check payments (pending, flagged for review, the Bakong daily limit) and recent activity;
- explain how to do things in the back office.

When asked for a change, it prepares a card with **Confirm**. Nothing changes until the person presses it, and the change then goes through the normal admin endpoint, with its permission checks, validation and audit log. Krama can prepare three kinds of change:
- an order status (shipped, delivered, cancelling an unpaid order);
- a stock level;
- showing or hiding a product.

**Ratings and Krama insights:** every answer, in the store and the back office, has a thumbs up and down.
- A thumbs-down keeps that question and answer, with emails, phone numbers and order numbers removed.
- When Krama can't answer because something is missing (an unpublished policy, a product the store doesn't carry, a feature the back office lacks), it notes the topic in a few words.
- The back office page **Krama insights** (Admin) shows the ratings and the most asked unanswered topics, with *Mark fixed* and *Mark reviewed* buttons.

**Alerts:** signing out asks for confirmation first and then says goodbye; adding to the bag offers *View bag*, removing offers *Undo*, saving to the wishlist offers *View*; you get a notice if your session ends on another device, and when the connection drops or comes back.

**Accounts:** register and sign in (the guest bag and wishlist merge on login), profile and password changes, an order history with a status timeline and cancel-before-shipping, and address management.

**Admin** (`/admin`, admin role only):
- **Dashboard:** pick 7 days, 30 days, 90 days or 12 months. Headline tiles (revenue, orders, average order value, new customers) show the change against the previous period and a sparkline. A revenue trend chart compares this period with the last one (hover for exact values), next to the order-status mix, orders per day/week/month, sales by category, top products with photos, low stock and recent orders. Buckets follow your own time zone. Staff see the same dashboard without any money figures. Charts draw in on scroll. Hovering a bar dims the rest and shows a tooltip (orders, revenue, average order, change against the average), and arrow keys do the same. Category bars reveal their share of revenue, KPI tiles count up and tilt, and list rows slide on hover. All of it is off with reduced motion.
- **Add with AI:** drop product photos, or paste them (Ctrl/Cmd+V anywhere on the page, or the *Paste image* button), then press *Fill in with AI*. Claude reads the photos and drafts the name, description, category, colours (with hex values), sizes, details and alt text, and tags each photo with the colour it shows. You review everything and **always set the price yourself**; AI never sets prices. Without an API key the same editor works by hand, and an uploaded photo still pre-fills its colour.
  - **Duplicates:** the draft is compared with the catalogue. If the photo looks like an existing product (say the Oxford Shirt in a new Navy), a card offers *Add as new colour*, which adds the colour across that product's sizes at stock 0 and appends the photos. The AI is also told the existing product names so it can flag a likely duplicate.
  - **No URL clashes:** drafted slugs are always free (`oxford-shirt-navy`, then `-2`, `-3`…). Saving with a slug that's taken shows the error on the field with a one-click free alternative, instead of a generic "already exists".
  - **Price guide:** the Pricing card shows the price range and median of similar items in your store, with a *Use $88* shortcut. It's a guide only.
  - **While it works:** a scanner runs over the photo with a step-by-step checklist. Afterwards, chips list what was filled, the filled fields glow briefly, and *Regenerate* tries again. Busy Gemini models are skipped for a few minutes and the last model that answered is tried first, so drafts stay quick.
- **Products:** a data table with search (name or SKU), category and stock filters, Active / Archived tabs with counts, sortable columns (name, price, stock, updated), pagination and bulk actions (activate, archive, feature, delete). The editor has drag-to-reorder photos, per-colour photo tags, a live preview, and a "set all stock to…" shortcut.
- **Orders:** status tabs with counts, search by number, email or name, a date range, sort by date or total, inline status changes, bulk status updates and an order detail drawer listing every payment attempt. Staff can only make allowed moves: an unpaid order can only be cancelled (its stock goes back once), and paid orders move between paid, shipped and delivered. **Nobody can mark an order paid by hand.** Admins have a *Refund* button with a reason; a provider without automatic refunds records a refund made outside KRAMA. Payments that need a person, such as money that arrived after an order was cancelled, are flagged.
- **Customers:** search, a role filter, sorting by orders, total spent or last order, and a profile page with stats, addresses and order history.
- **Inventory:** every colour and size with its photo and SKU. Edit stock inline (Enter saves), filter by sold out / low / in stock, and bulk set or adjust stock.

Every table keeps its filters, sort and page in the URL, so views can be shared and the Back button works.

**Real product photos:** uploads are decoded (which proves they are images), rotated from EXIF, stripped of metadata such as GPS, and stored as WebP in 320/640/960/1600 px sizes with a blur placeholder. The storefront uses `next/image` with a loader that picks the right size. Photos replace the SVG art everywhere: cards (with a second photo on hover), the product gallery and zoom, the Rack (as a clipped photo card), the Fitting Room, bag, checkout, orders and admin. Products without photos keep their SVG art. Photos with a transparent background are detected as cut-outs and float on the Rack and Fitting Room just like the art.

**Background removal:** new photos get their background removed automatically, so a shirt shot on a white or grey backdrop floats on the store like the drawn art. There's a switch to turn this off. Every photo tile also has *Remove BG* / *Original*, and *Remove all backgrounds* converts existing products. It runs an open-source segmentation model (IS-Net, Apache-2.0, the model rembg uses) on the API server through onnxruntime: no API key, no per-photo cost, and the product's pixels are never redrawn. The model downloads once into `apps/api/models/`. A 5 MB model comes first and works within seconds, then the 180 MB high-quality one follows in the background; downloads resume after interruptions and are checksum-verified. `npm run models -w apps/api` fetches them ahead of time, `BG_REMOVAL=off` turns the feature off, and `BG_MODEL` picks the everyday model. When the backdrop is plain (a studio sweep, a wall, paper), the backdrop colour is traced in from the photo's edges, and anything it can't reach near the model's outline counts as product. That repairs patches a model tears out of plaid or checks, and leaves out badges or props beside the product. *Redo* on a cut-out re-runs it from the kept original with BiRefNet (MIT, ~225 MB, downloaded in the background), the strongest model on busy patterns, as a second opinion. Each photo takes about 2 s on a laptop CPU, and the result is cropped to the product with even padding, with edge colours cleaned so there's no white halo on dark pages. Each order line keeps a snapshot of the photo it was bought with.

**Backend guarantees:** prices are always recomputed on the server. Stock is reserved atomically in a transaction, so overselling isn't possible, and it is released **at most once** per order. Orders become paid only after the server verifies the payment with the provider. A repeated checkout (same safety key) returns the same order instead of a second one, and repeated or simultaneous payment confirmations change nothing the second time. Orders keep snapshots of line items, so history survives product edits. Guests view their orders through a secret access token. No card numbers reach KRAMA.

---

## REST API (prefix `/api`)

| Area | Endpoints |
|---|---|
| Health | `GET /health` |
| Auth | `POST /auth/register` · `POST /auth/login` (→ user, or `{ twoFactorRequired, challenge }`) · `POST /auth/login/2fa` · `POST /auth/refresh` · `POST /auth/logout` · `POST /auth/logout-all` · `GET/PATCH /auth/me` · `GET /auth/sessions` · `DELETE /auth/sessions/:id` · `POST /auth/forgot` · `POST /auth/reset` · `POST /auth/verify-email` · `POST /auth/verify-email/resend` · `GET /auth/2fa` · `POST /auth/2fa/setup` · `POST /auth/2fa/enable` · `POST /auth/2fa/disable` · `POST /auth/2fa/backup-codes` |
| Catalog | `GET /categories` · `GET /products?q&category&min&max&sizes&colors&sort&page&limit&new&sale&featured` · `GET /products/facets` · `GET /products/:slug` · `GET /search/suggest?q` |
| Bag | `GET /cart` · `POST /cart/items` · `PATCH /cart/items/:id` · `DELETE /cart/items/:id` · `DELETE /cart` · `POST /cart/merge` · `POST /cart/resolve` (guest pricing) |
| Wishlist | `GET /wishlist` · `POST /wishlist` · `DELETE /wishlist/:productId` · `POST /wishlist/merge` · `POST /wishlist/resolve` |
| Addresses | `GET/POST /addresses` · `PATCH/DELETE /addresses/:id` |
| Orders | `POST /orders` (guest or user; header `Idempotency-Key` required; card fields refused) · `GET /orders` · `GET /orders/:number[?token]` · `POST /orders/:number/cancel` |
| Assistant (Krama) | `GET /assistant/status` · `POST /assistant/chat` `{ locale: km \| en, messages: [{ role: user \| assistant, text }] }` → `{ reply, products, tools }` · `POST /assistant/admin/chat` (back office) → `{ reply, actions, tools }` · `POST /assistant/feedback` `{ scope: store \| admin, rating: 1 \| -1, … }` |
| Krama insights (admin) | `GET /admin/assistant/report?days=30` · `POST /admin/assistant/resolve` `{ gapIds, feedbackIds }` |
| Payments | `GET /payments/config` · `GET /payments/:id[?token]` (checks with the provider while pending) · `POST /payments/:id/cancel` · `POST /payments/:id/demo` `{ outcome: succeed \| decline }` (demo provider only, never in production) |
| Admin | `GET /admin/stats` · `GET /admin/products?q&category&status&stock&sort&dir&page&limit` · `POST /admin/products` · `POST /admin/products/bulk` · `GET/PATCH/DELETE /admin/products/:id` · `POST/PATCH/DELETE /admin/categories[/:id]` · `GET /admin/orders?q&status&from&to&sort&dir&page&limit` · `GET/PATCH /admin/orders/:id` · `POST /admin/orders/bulk` (returns `skipped` with reasons) · `POST /admin/orders/:id/refund` `{ reason, manual? }` (`orders:refund`) · `GET /admin/customers?q&role&sort&dir&page&limit` · `GET /admin/customers/:id` · `GET /admin/inventory?q&category&stock&sort&dir&page&limit` · `PATCH /admin/inventory/:id` · `POST /admin/inventory/bulk` · `PATCH /admin/users/:id/role` (super admin) · `GET /admin/audit?q&action&actor&entityType&entityId&from&to&page&limit` |
| Photos & AI (admin) | `POST /admin/uploads` (multipart `files`) · `DELETE /admin/uploads/:id` · `GET /admin/ai/status` · `POST /admin/ai/product-draft` `{ assetIds, hint? }` · photos served at `GET /uploads/<file>.webp` |

Errors share one shape: `{ "error": { "code", "message", "details": { "fields": { "email": "…" } } } }`. The forms map `fields` onto their inputs.

---

## Security

**Roles and permissions.** Four roles (CUSTOMER, STAFF, ADMIN, SUPER_ADMIN) map to permissions such as `orders:manage`, `orders:refund` (admins), `products:write`, `users:read`, `roles:manage` and `audit:view` in `apps/api/src/lib/permissions.ts`. Every admin route declares the permission it needs with `requirePermission(...)`; the web app only uses the same list to hide buttons. Only a super admin can change roles, and the last super admin can't be demoted (checked in a serializable transaction).

**Sessions.** Signing in creates a row in `Session` (device, IP, user agent). The browser gets two httpOnly, SameSite=Lax cookies (Secure and `__Host-` prefixed in production): a 15-minute access token and a refresh token, stored only as a hash. Each refresh rotates the refresh token. Presenting an already-rotated token (a stolen copy) revokes the session; two tabs refreshing at the same moment are recognised as a harmless race. The access token is checked against its session on every request, so signing out, revoking a device and role changes take effect immediately. Account → Security lists devices with a revoke button and "Sign out of all devices".

**Signing in.** Five wrong passwords in a row lock the account for 15 minutes, with per-IP and per-email rate limits. Unknown emails and wrong passwords get the same answer, take the same time, and the forgot-password form always says the same thing, so nobody can discover which emails have accounts. Passwords use bcrypt cost 12 (older hashes are upgraded on the next sign-in), must be at least 10 characters, and common, sequential or name-based passwords are refused; the forms show a live strength meter. Changing the password signs out every other device.

**Checkout limits.** Every unpaid order holds its stock, and payment checks use the provider's daily request budget, so ordering is limited:
- 10 orders per 15 minutes per IP address, and 10 per hour per buyer (account, or email for guests).
- At most 3 unpaid orders per buyer at a time (they free up when paid, cancelled or expired).
- At most 10 of one item per order; a bag that lists the same item twice is added up.
- "I've paid" checks and cancelling an unpaid order: 30 per 15 minutes per IP address (on top of the per-payment limits below).

**Email links.** Sign-up sends a verification link (48 hours). "Forgot password" sends a single-use reset link valid for 30 minutes; using it signs out every device. Both tokens are stored hashed. Mail goes through a `Mailer` interface: console output in development, SMTP (Resend, Postmark, any provider via `SMTP_URL`) in production.

**Two-factor.** Any account can turn on TOTP two-factor (QR code + setup key, then 10 one-time backup codes). It's required for super admins: until they set it up they can use their account but not the back office. Secrets are AES-256-GCM encrypted at rest, backup codes are stored as keyed hashes, and a code can't be used twice.

**Requests.** State-changing requests that carry session cookies must come from the store's own origin (CSRF check on `Origin`/`Referer`). Every endpoint validates input with zod, bodies are capped at 200 KB, unexpected errors return a generic message with a request id, and logs are structured JSON (pino) with cookies, tokens and passwords redacted.

**Pages.** `apps/web/src/proxy.ts` gives every page a fresh nonce for a strict Content-Security-Policy (scripts only with the nonce, no framing, no plugins) and checks the session for `/account` and `/admin` on the server, refreshing an expired access token on the way. Admin layouts check permissions again in server components. Other headers: HSTS (production), `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `nosniff`.

**Audit log.** Sign-ins (and failures, lockouts, token reuse), password and two-factor changes, role changes, product and price edits, stock changes, order status changes, payments (succeeded, failed, expired, cancelled, needs review) and refunds are recorded with who, when, IP, browser and request id. Admin → Audit log filters by area, action, person, text and date.

---

## Design system and motion

- **Tokens** (in `apps/web/src/app/globals.css`): ink `#121212`, paper `#F5F2EC`, sand, stone, sage `#7D8C6E` and stage `#0B0B0C`. Fonts are Geist Sans and Instrument Serif (both self-hosted from npm). There are glass surfaces, 20/28 px radii and an expo-out easing curve.
- **Product imagery:** every product renders original, shaded SVG art (`components/product/ProductArt.tsx`, 22 kinds) that recolours live when you pick a swatch. To switch to real photography, add rows to `ProductImage`. The schema and API already carry `images[]`.
- **Every animation has a job.** Sway gives feedback, drag lean gives a sense of physicality, shared-layout quick view keeps your place, fly-to-bag confirms where the item went, the depth carousel shows spatial hierarchy, and sliding pills show state changes. Motion sticks to transform, opacity and filter, and everything respects `prefers-reduced-motion` (Lenis turns off as well).
- **Accessibility:** a skip link, keyboard paths for the Rack (Enter to view, `A` to add) and the Fitting Room (←/→), ARIA radios for size and colour, `aria-live` quantities, focus rings, and ESC to close every overlay.

---

## Notes

- **Migrations:** the initial migration (`apps/api/prisma/migrations/20261201000000_init`) was written by hand in Prisma's exact format, because the build sandbox couldn't download Prisma's engine binaries. It matches `schema.prisma`. If `prisma migrate dev` ever reports drift on your machine, run `npm run db:reset`.
- **Turning on AI product drafts:** put ONE key in `apps/api/.env` (git-ignored, so it is never committed), then stop `npm run dev` (Ctrl+C) and start it again.
  - **Google Gemini** (free tier): create a key at https://aistudio.google.com → *Get API key*. It starts with `AQ.` or `AIza`: `GEMINI_API_KEY="AQ..."`. Drafts use `gemini-3.8-flash` (change with `GEMINI_MODEL`); when Google answers "high demand" the app moves on to other Flash models automatically.
  - **Claude**: create a key at https://console.anthropic.com → *API keys*. It starts with `sk-ant-`: `ANTHROPIC_API_KEY="sk-ant-..."`. Used instead of Gemini when both are set (`AI_PROVIDER` overrides).
  - The AI panel shows which one is active. A Gemini key put in `ANTHROPIC_API_KEY` by mistake is still recognised.
- **AI product drafts (details):** Claude drafts use `claude-opus-5-5` (override with `AI_MODEL`) with structured outputs and server-side refusal fallbacks; Gemini drafts use JSON-schema output. Either way the reply is validated against the same product schema. The API sends at most four photos per draft, at 960 px. It is rate-limited to 60 drafts per hour, and tests use a fake generator, never the real API.
- **Photo storage** is local disk (`apps/api/uploads`, git-ignored; change it with `UPLOAD_DIR`). `apps/api/src/lib/storage.ts` is a three-method interface, so an S3-compatible bucket can replace it for production. iPhone HEIC photos can't be decoded by the bundled image library; export them as JPG first.
- **Payments:** see [Payments](#payments) below.
- **Production:** set `NODE_ENV=production`, a random `JWT_SECRET` of at least 32 characters, `WEB_ORIGIN` (the https address customers open), a `DATA_ENCRYPTION_KEY` (32 random bytes, base64) and `SMTP_URL`/`MAIL_FROM` on the API. The API refuses to start when:
  - `NODE_ENV` is unset or misspelt (for example `prod`).
  - `JWT_SECRET` is missing, still the example value, or shorter than 32 characters.
  - `WEB_ORIGIN` is missing or not https.
  - `DATA_ENCRYPTION_KEY` is missing.

  Checkout stays closed until a real, tested payment provider is configured (`PAYMENT_PROVIDER`); the demo provider stops the API from starting in production. Set `API_URL` (and `NODE_ENV=production`) for the web app; serve both over HTTPS behind the same domain, and run `npm run db:migrate` on deploy. Every variable is listed in `apps/api/.env.example`.

### Krama (store and team assistant)

- **Turn it on:** put a Google Gemini key in `apps/api/.env` (`GEMINI_API_KEY`, the same key the AI product drafts use), then restart `npm run dev`. `ASSISTANT=off` hides it.
- **Model:** `gemini-3.5-flash-lite` by default; change it with `ASSISTANT_MODEL`. Busy or over-quota models fall back automatically, the same way the drafts do. A reply must finish within about 25 seconds, otherwise Krama answers "busy, try again".
- **Policies:** edit `apps/api/src/modules/assistant/store-info.ts` (returns, delivery times, support hours, shop address). Shipping, tax, payment and cancellation facts are read from the configuration, so they stay correct.
- **Talking to a person:** set `SUPPORT_CONTACT_URL` (for example a Telegram link) and/or `SUPPORT_EMAIL`.
- **Privacy:**
  - Messages are sent to Google Gemini to produce the answer, so mention this in your privacy policy.
  - Krama's order lookups in the store never return addresses, phone numbers or emails.
  - The team assistant sends Gemini what the team asks about: names, partly hidden emails (`j•••@gmail.com`), city and country, never street addresses or phone numbers.
  - Conversations are not stored on the server. What is stored: thumbs-up counts; on a thumbs-down, the question and answer with personal details removed; and short unanswered topics.
- **The team assistant:**
  - Its tools are in `apps/api/src/modules/assistant/admin-tools.ts`, each with the permission it needs.
  - Its how-to guides are in `admin-help.ts`. Keep them in step when a back-office page changes.
  - It never changes anything itself: `propose_action` returns a card, and the browser applies it with the normal admin endpoint when the person presses Confirm.
- **Tests:** `tests/assistant.test.ts` and `tests/assistant-admin.test.ts` use a scripted fake model and never call Gemini.

### Payments

**What works today.**
- **Order state.** Checkout creates the order as `PENDING` (awaiting payment) with its stock reserved, plus a `Payment` row holding the provider, amount, currency, expiry and idempotency key.
- **Verification.** The order becomes `PAID` only after the server gets a verified answer from the payment provider. A browser saying "paid" is never enough.
- **Amount check.** The provider's amount and currency must match the order exactly, or the order is not marked paid and is flagged for review.
- **No duplicates.** Provider events are stored once (`PaymentEvent`, unique per provider and event id). Every state change is a guarded update inside a transaction, so repeated or simultaneous confirmations do nothing the second time.
- **Endings.** A failed, expired or cancelled payment cancels the order and returns the stock exactly once (`Order.stockReleasedAt`).
- **Late money.** Money that arrives after an order was cancelled never revives it; the payment is flagged so an admin refunds it.
- **Expiry.** The API sweeps expired payments every minute, after one last check with the provider.
- **Refunds.** Full refunds only, by `orders:refund` (admins). They go through the provider when it supports refunds; otherwise staff refund outside KRAMA and record it. Before shipping, a refund cancels the order and restocks it; after shipping, the order is marked `REFUNDED` and stock is left alone.
- **Revenue.** Revenue and customer spend count only paid, shipped and delivered orders.

**Order statuses.**

| Status | Meaning |
|---|---|
| `PENDING` | Awaiting payment; stock reserved |
| `PAID` | Payment verified with the provider |
| `SHIPPED`, `DELIVERED` | Fulfilment |
| `CANCELLED` | Before shipping: unpaid, payment failed or expired, or refunded before shipping |
| `REFUNDED` | Refunded after shipping |

**Payment statuses:** `PENDING`, `SUCCEEDED`, `FAILED`, `EXPIRED`, `CANCELLED`, `REFUNDED`.

**Configuration** (`apps/api/.env`, see `.env.example`):

| Variable | Meaning |
|---|---|
| `PAYMENT_PROVIDER` | `demo` (development and tests only: refused in production; on a public `WEB_ORIGIN` it also needs `ALLOW_DEMO_PAYMENTS=true`), `bakong`, or `none` (checkout closed). Empty means `none`. |
| `PAYMENT_EXPIRY_MINUTES` | How long a customer has to pay (default 15; at most 10 with Bakong). |
| `BAKONG_ACCOUNT_ID` | Bakong account that receives the money, e.g. `yourshop@aclb`. |
| `BAKONG_API_TOKEN` | Bakong Open API token (expires every 90 days). |
| `BAKONG_API_BASE` | `https://api-bakong.nbc.gov.kh` (default) or the SIT sandbox `https://sit-api-bakong.nbc.gov.kh`. |
| `BAKONG_MERCHANT_NAME`, `BAKONG_MERCHANT_CITY` | What the customer's bank app shows (25 / 15 Latin characters). |
| `BAKONG_ACCOUNT_TYPE` | `individual` (default) or `merchant` with `BAKONG_MERCHANT_ID` and `BAKONG_ACQUIRING_BANK`. |
| `BAKONG_DAILY_LIMIT` | Bakong API requests your token may make per day (default 100). |

**Limitations.**
- Bakong KHQR is implemented and tested against NBC's documented responses and a mock server, but not yet against the live Bakong API: do one real low-amount payment before opening the store (see below).
- Bakong has no refund API: refund from your bank app, then record it in the back office (Refund → "already refunded outside KRAMA").
- Refunds are full refunds only (no partial refunds).
- One currency (USD).
- No payment emails are sent yet. The confirmation page's "a confirmation has been sent" line is not true until order emails exist.

### Bakong KHQR

How it works:
- At checkout the API builds a **dynamic KHQR** for the order: the exact amount, the order number as bill number, and an expiry (at most 10 minutes, as NBC asks) inside the code. The checkout shows it on a KHQR card with a *Save QR image* button for customers paying on the same phone.
- The KHQR string is built by `apps/api/src/modules/payments/khqr.ts`, which reproduces NBC's official `bakong-khqr` SDK. Its tests compare the output with the SDK's own test vectors. The SDK itself isn't installed because it depends on an old axios with known vulnerabilities.
- The API asks Bakong, server to server, `POST /v1/check_transaction_by_md5` with the QR's md5. An order becomes PAID only when Bakong reports the transaction **for the exact amount and currency**; anything else is flagged for staff.
- An expired token, a Bakong outage or a "failed" answer never marks an order paid or failed. It stays pending until the QR expires, then gets one last check before the order is cancelled and its stock released.

**Saving requests (Bakong tokens allow about 100 a day).** Each check is one request, so KRAMA rations them:
- The checkout page refreshes every 4 seconds, but that only reads KRAMA's database. It never calls Bakong.
- The customer taps **"I've paid"** after paying in their bank app. That's one request, usually the only one an order needs. Taps are at least 8 seconds apart, 6 per order at most.
- While the checkout page is open, a few automatic checks run (30 s, 75 s, 2.5 min and 5 min after the QR appears). If the page is closed, none run.
- When a QR expires it gets **one last check** before the order is cancelled.
- Every request is counted per day (Cambodian date) in the `ProviderUsage` table, against `BAKONG_DAILY_LIMIT`. Automatic checks stop at 75 % of the limit, taps and cancels at 95 %, and the rest is kept for expiry checks.
- An order whose expiry check can't run (limit reached, Bakong down) is kept, not cancelled, and checked again later. After a day without an answer it is closed and flagged for staff.
- A **cancelled** order gets one more check 2 minutes after its QR expires. A customer may have saved the QR and paid it after cancelling, or the check made at cancel time may have been skipped or failed. Money found is flagged for a refund; if Bakong can't be asked for a day, the payment is flagged for staff to check their account.
- Typical use: 1 request for a customer who taps "I've paid"; up to 5 for one who leaves the page open without paying; 1 for one who closes it; 2 for one who cancels. That covers roughly 30-60 orders a day.
- The admin **Orders** page shows *Bakong checks today: used / limit*.
- Bakong also documents a check for up to 50 md5s in one request, but it answered 403 for this account's token, so KRAMA doesn't use it.

Setting it up:
1. **Bakong account:** the account that receives the money, from your bank (ABA, ACLEDA, Wing…). Its id looks like `yourshop@aclb`; your bank app shows it with your KHQR.
2. **API token:** register at <https://api-bakong.nbc.gov.kh> (project name, organisation, email). NBC emails a verification code, then the token. The token expires every **90 days**; NBC emails a reminder 3 days before. Renew it on the same site and replace `BAKONG_API_TOKEN`.
3. In `apps/api/.env`:
   ```
   PAYMENT_PROVIDER="bakong"
   BAKONG_ACCOUNT_ID="yourshop@aclb"
   BAKONG_API_TOKEN="…token from the email…"
   BAKONG_MERCHANT_NAME="KRAMA"
   ```
   Restart the API. The log says `Payments: Bakong KHQR to yourshop@aclb…`, or `Checkout is closed: …` with what is missing.
4. **Test with real money once:** place an order for a cheap item, scan it with your own bank app and pay. The order should turn PAID within seconds. Also try letting one QR expire.

Good to know:
- People report that Bakong's API refuses requests from servers outside Cambodia. If the status checks time out, try from a server or network in Cambodia.
- Each order gets a new QR. A customer who lets it expire places the order again; the stock comes back automatically.
- If the API log says *Bakong rejected the API token*, renew the token. Until then, payments made can't be confirmed; they are checked again when the token works, as long as the QR hasn't expired. Staff can see pending orders in the back office.




មុនពេលសាក ត្រូវធ្វើ 2 យ៉ាង
ដំណើរការ npm run db:migrate ដើម្បីបន្ថែម table សម្រាប់ឈុត។ បើមិនធ្វើទេ ទំព័រ /admin/looks នឹងចេញ error 500។ ទំព័រដើមមិនខូចទេ ព្រោះវាប្រើឈុតដែលមានស្រាប់ជំនួស។
Restart npm run dev ម្តង ព្រោះខ្ញុំបានដំឡើង font ខ្មែរ package ថ្មី។
អ្វីដែលបានធ្វើ
ទំព័រចូលគណនី (រូប 1): សម្លៀកបំពាក់ខាងឆ្វេងនៅជិតៗគ្នាជាក្រុមមួយ ហើយអណ្តែតជា 3D ដូចរូប 2៖ ផ្អៀងតាម mouse មានពន្លឺតាម pointer ទំនិញនៅឆ្ងាយព្រិល ហើយដាក់ mouse លើណាវាមកមុខ។ លើទូរស័ព្ទមានទំនិញ 3 មុខអណ្តែតពីលើ form។ ប៊ូតុងប្តូរភាសាដែលធ្លាប់ធ្លាក់មកកណ្តាលទំព័រ ឥឡូវនៅជ្រុងខាងលើស្តាំវិញ ហើយមានតំណត្រឡប់ទៅហាងនៅខាងឆ្វេង។
Font ខ្មែរ: ប្រើ Kantumruy Pro លើគ្រប់ទំព័រ។ វាផ្ទុកតែពេលទំព័រមានអក្សរខ្មែរ។ ក្បាលអត្ថបទខ្មែរលែងកាត់ ឬជាន់គ្នាទៀតហើយ។
ការបកប្រែ: ទំព័រទាំងអស់ (ហាង កន្ត្រក ទូទាត់ប្រាក់ គណនី ផ្ទាំងគ្រប់គ្រង) បកប្រែជាខ្មែរ/អង់គ្លេស ប្រហែល 800 ឃ្លា ក្នុង lib/messages/។ មិនបានបកប្រែ៖ ទិន្នន័យក្នុង database (ឈ្មោះផលិតផល ពណ៌) និងសារ error ដែល API ផ្ញើមកជាអង់គ្លេស។ ការស្វែងរកផលិតផលនៅតែរកបានតែពាក្យអង់គ្លេស។
ម៉ឺនុយទូរស័ព្ទ (រូប 5): ជួរអក្សរធំៗត្រូវបានប្តូរជាប្រអប់តូចៗ 2 ជួរ ដែលនីមួយៗមានរូបអណ្តែតតូចមួយ។ ទំព័រផ្សេងទៀតក៏បានកែឱ្យសមនឹងអេក្រង់ទូរស័ព្ទដែរ៖ footer ទំព័រផលិតផល ការស្វែងរក checkout និងតារាងក្នុងផ្ទាំងគ្រប់គ្រង។
ដាក់ចូលកន្ត្រក: ទំនិញហោះជាខ្សែកោងទៅប៊ូតុងកន្ត្រក មានស្នាមតាមក្រោយ ពេលដល់ប៊ូតុងកន្ត្រកលោតចេញ "+1" ហើយសារជូនដំណឹងមានរូបទំនិញ។ ប្រសិនបើ navbar លាក់ពេល scroll វានឹងលេចមកវិញ ដើម្បីទទួលទំនិញ។
សារជូនដំណឹង (alert): រចនាដូចគ្នាទាំងអស់ មានពណ៌តាមប្រភេទ (បៃតង = ជោគជ័យ ក្រហម = បញ្ហា លឿង = ព្រមាន) បង្ហាញម្តងច្រើនបំផុត 3 ហើយនៅពីលើ dock លើទូរស័ព្ទ។ សារទាំងអស់ជាខ្មែរ។
របៀបបន្ថែមសម្លៀកបំពាក់ជាឈុត (ដូចរូប 4)
ចូលផ្ទាំងគ្រប់គ្រង រួចចុច «បង្កើតឈុតថ្មី» ក្នុងទំព័រផលិតផល ឬម៉ឺនុយ «ឈុតសម្លៀកបំពាក់»។
ផ្ទុកឡើង រូបតែមួយសន្លឹក ដែលដាក់អាវ ខោ ស្បែកជើង កាបូបរួមគ្នា (ទាញទម្លាក់ ចុចជ្រើស ឬ Ctrl+V)។
ប្រព័ន្ធកាត់ចេញជាមុខៗ ហើយបង្ហាញជាកាតទាំងអស់ភ្លាមៗ។ AI បំពេញឈ្មោះ ប្រភេទ ទំហំ និងពណ៌ ហើយដាក់ទីតាំងលើតួ (អាវ ខោ ស្បែកជើង…) ដោយខ្លួនឯង។
អ្នកបញ្ចូលតែ តម្លៃ និង ចំនួនស្តុកក្នុងមួយទំហំ ប៉ុណ្ណោះ (AI មិនដែលកំណត់តម្លៃ ឬស្តុកទេ)។ បើមុខណាមានលក់ក្នុងហាងរួចហើយ ចុច «ប្រើផលិតផលដែលមានក្នុងហាង»។
ដាក់ឈ្មោះឈុត រួចចុច «រក្សាទុកឈុត» តែម្តង។ ផលិតផលទាំងអស់ និងឈុត ត្រូវបានបង្កើតព្រមគ្នា ហើយបង្ហាញនៅផ្នែក «Try the look» លើទំព័រដើម។
ហេតុអ្វី Super Admin ចូល Dashboard មិនបាន?
នេះជាច្បាប់សុវត្ថិភាពរបស់ project មិនមែនជា bug ទេ៖ Super Admin ត្រូវ បើកការផ្ទៀងផ្ទាត់ពីរជំហាន (2FA) សិន ទើបចូលផ្ទាំងគ្រប់គ្រងបាន។ ពីមុនប្រព័ន្ធបញ្ជូនទៅទំព័រ Security ដោយមិនពន្យល់ ឥឡូវវាប្រាប់ច្បាស់ពីមូលហេតុ និងជំហាន៖

ដំឡើង Google Authenticator លើទូរស័ព្ទ។
ស្កេន QR code។
វាយលេខកូដ 6 ខ្ទង់ ហើយរក្សាទុកលេខកូដបម្រុង។
ចុចប៊ូតុង «បើកផ្ទាំងគ្រប់គ្រង»។
Bakong KHQR (ការបង់ប្រាក់ពិត) — រួចរាល់ហើយ
ការបង់ប្រាក់ដោយ Bakong KHQR ត្រូវបានសរសេររួច (apps/api/src/modules/payments/bakong.ts និង khqr.ts)។ របៀបដំឡើង៖

គណនី: account ID របស់ Bakong ដែលទទួលប្រាក់ (ដូចជា yourshop@aclb) មាននៅក្នុងកម្មវិធីធនាគារ ជាមួយ KHQR របស់អ្នក។
Token: ចុះឈ្មោះនៅ api-bakong.nbc.gov.kh។ NBC ផ្ញើលេខកូដផ្ទៀងផ្ទាត់ រួចផ្ញើ token តាម email។ Token ផុតកំណត់រៀងរាល់ 90 ថ្ងៃ (NBC ផ្ញើ email រំលឹក 3 ថ្ងៃមុន)។
.env: ដាក់ PAYMENT_PROVIDER="bakong", BAKONG_ACCOUNT_ID និង BAKONG_API_TOKEN ក្នុង apps/api/.env រួច restart API។
សាកម្តង: បញ្ជាទិញទំនិញថោកមួយ ស្កេនដោយកម្មវិធីធនាគាររបស់អ្នក ហើយបង់។ ការបញ្ជាទិញគួរប្តូរជា PAID ក្នុងរយៈពេលប៉ុន្មានវិនាទី។
ចំណាំ: មានអ្នកនិយាយថា API របស់ Bakong ទទួលតែ request ពី server នៅកម្ពុជា។ បើការពិនិត្យការបង់ប្រាក់ timeout សូមសាកពី server នៅកម្ពុជា។

ចំណុចផ្សេងទៀត
ប្រទេសលំនាំដើម: checkout និងអាសយដ្ឋានថ្មី ឥឡូវដាក់ Cambodia ជាលំនាំដើម។
Lint: npm run lint មិនដំណើរការទេ ព្រោះ repo គ្មាន ESLint ឬ config តាំងពីមុនមក។ ខ្ញុំមិនបានបន្ថែមវាទេ។
Commit: commit 15136b5 របស់អ្នកមានការកែប្រែមួយផ្នែករួចហើយ។ នៅសល់ 34 file មិនទាន់ commit ទេ ហើយខ្ញុំមិនបាន commit អ្វីទាំងអស់។
Sources (Bakong):

Bakong QR Pay Integration (NBC): https://bakong.nbc.gov.kh/download/QR%20Payment%20Integration.pdf
KHQR SDK guideline (NBC): https://bakong.nbc.gov.kh/download/KHQR%20SDK.pdf
bakong-khqr (official JavaScript SDK on npm): https://www.npmjs.com/package/bakong-khqr
Bakong Open API (token registration): https://api-bakong.nbc.gov.kh
