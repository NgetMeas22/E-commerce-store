# KRAMA — Agent Guide

A guide for AI coding agents working in this repository. Read this before changing code.

## 1. What this project is

KRAMA is a full-stack e-commerce store for clothes, shoes, bags, watches and accessories. The storefront is visually driven: a dark interactive "Rack" hero, a light frosted-glass "Fitting Room", a floating Shoe Room, and a full back office.

Two apps live in one npm-workspaces monorepo:

- `apps/api` — Express 5 REST API, Prisma 7, PostgreSQL
- `apps/web` — Next.js 16 App Router storefront and admin UI

The web app proxies `/api/*` to the API through Next rewrites, so session cookies stay first-party and there is no CORS in the browser.

## 2. Repository map

```
krama/
├─ apps/
│  ├─ api/                      Express API
│  │  ├─ prisma/
│  │  │  ├─ schema.prisma       Data model
│  │  │  ├─ migrations/         SQL migrations
│  │  │  └─ seed.ts             Demo catalogue + accounts
│  │  ├─ src/
│  │  │  ├─ index.ts            Server bootstrap
│  │  │  ├─ app.ts              Express app wiring
│  │  │  ├─ config.ts           Env parsing + defaults
│  │  │  ├─ modules/            auth, catalog, cart, wishlist, addresses, orders, payments, looks, admin, ai
│  │  │  │  ├─ auth/            Password, 2FA, sessions, Google OAuth, email OTP (social-otp.ts)
│  │  │  │  ├─ orders/          Checkout (routes.ts), order serialisation + access (serialize.ts)
│  │  │  │  ├─ payments/        Payment state machine (service.ts), provider interface, demo + Bakong adapters, routes
│  │  │  │  ├─ assistant/       Krama: shared Gemini loop (agent.ts), store tools (tools.ts), team assistant (admin-agent.ts, admin-tools.ts, admin-help.ts), ratings + unanswered topics (insights.ts, insights-routes.ts), store facts (store-info.ts)
│  │  │  │  ├─ admin/           Products, orders, customers, inventory, audit, media, analytics
│  │  │  │  └─ ai/              Product draft generation/tidying (used by admin media routes)
│  │  │  ├─ middleware/         auth, security, errors
│  │  │  ├─ lib/                prisma, validation, permissions, crypto, storage, images, mail, sessions, ai-config, google, email-domain, cutout
│  │  │  └─ generated/prisma/   Prisma client (generated, git-ignored)
│  │  └─ tests/                 Vitest + Supertest integration tests
│  └─ web/
│     ├─ next.config.ts         Rewrites /api to API_URL, security headers
│     └─ src/
│        ├─ app/                Routes, layouts, server actions (App Router)
│        ├─ components/         rack, fitting, home, product, shop, cart, checkout, account, admin, layout, providers, ui, room, looks, shoes
│        ├─ lib/                API clients, types, session/auth-cookies, i18n, media, server-api
│        └─ proxy.ts            Next 16 request proxy: CSP nonce, locale routing, session gate
├─ docker-compose.yml           Local Postgres (creates krama + krama_test)
├─ scripts/preflight.mjs        Creates env files, validates DATABASE_URL
├─ docs/                        PLAN.md, screenshots, motion demo
└─ README.md                    User-facing documentation
```

## 3. Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, Motion, Lenis, lucide-react, react-hook-form + zod, sonner |
| Backend | Node.js, Express 5, TypeScript, zod, pino, helmet, express-rate-limit, bcryptjs, jsonwebtoken, otplib |
| Database | PostgreSQL + Prisma 7 with `@prisma/adapter-pg` |
| Images / AI | sharp, multer, onnxruntime-node (background removal), Anthropic SDK / Google GenAI (product drafts) |
| Auth extras | Google OAuth/OIDC + PKCE, email OTP login codes, nodemailer/SMTP, disposable-email-domains |
| Tests | Vitest + Supertest (API), Playwright walkthrough (docs) |

## 4. Commands

Run from the repository root unless noted.

| Command | What it does |
|---|---|
| `npm install` | Installs workspaces and generates the Prisma client |
| `npm run dev` | Runs API (`:4000`) and web (`:3000`) in watch mode |
| `npm run build` | Builds API then web |
| `npm start` | Serves the production builds |
| `npm run setup` | Applies migrations and seeds the database |
| `npm run db:up` | Starts bundled Postgres via Docker |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:seed` | Re-seeds; refuses if non-demo accounts exist unless `-- --force` |
| `npm run db:demo-users` | Adds missing demo accounts only |
| `npm run db:demo-orders` | Adds/removes a year of demo sales history |
| `npm run db:reset` | Drops, re-migrates and re-seeds |
| `npm test` | API integration tests against `TEST_DATABASE_URL` |
| `npm run typecheck` | TypeScript check for API and web |
| `npm run lint -w apps/web` | ESLint for the web app (root has no lint script) |
| `npm run db:studio -w apps/api` | Prisma Studio |
| `npm run models -w apps/api` | Pre-downloads background-removal models |

`npm run dev`, `npm run setup` and the app-level `predev` hooks run `scripts/preflight.mjs`. It fails early if dependencies are missing, creates `apps/api/.env` and `apps/web/.env.local` from examples, and validates database URLs.

## 5. Request flow

### Browser → storefront

1. Next.js renders a route in `apps/web/src/app/...`.
2. Server components fetch catalogue data through `src/lib/server-api.ts` (`CATALOG_TAG`, revalidated).
3. Client components use `src/lib/api.ts`, which calls `/api/*` with `credentials: 'include'`.
4. Next rewrites `/api/:path*` to the Express API at `API_URL` (default `http://localhost:4000`).
5. Express resolves the session, validates input with zod, runs Prisma queries, returns JSON.

### Auth-aware pages and locale routing

`src/proxy.ts` runs on page requests (not API, static assets, or prefetches). It:

- Generates a per-request CSP nonce and forwards it as `x-nonce`.
- Handles locale routing: Khmer is the default clean URL, English uses a trailing `/en` (e.g. `/shop/en`). It persists `krama_locale`, redirects to the preferred locale, sets `x-krama-locale`, and rewrites English public URLs to internal routes.
- Resolves the session for `/account` and `/admin`, refreshing an expired access token.
- Redirects unauthenticated users to `/login`, users without `admin:access` to `/account`, and super admins without two-factor to `/account/security?setup=2fa`.
- Server components check permissions again per page/layout.

### API session flow

- `attachSession` reads the access cookie and verifies it against a DB `Session` row on every request.
- If the access token is missing/expired but a refresh cookie exists, `requireFreshAccess` returns `401 TOKEN_EXPIRED` for protected endpoints (except auth/refresh paths).
- The browser client catches `TOKEN_EXPIRED`, calls `/api/auth/refresh`, and retries once.
- Auth supports password login, Google OAuth callback, and email OTP routes under `/api/auth/*`.

## 6. API conventions (`apps/api`)

- **ESM + NodeNext.** Local imports must include `.js` even though the source is `.ts`:
  ```ts
  import { prisma } from '../../lib/prisma.js';
  ```
- **Routes → validation → Prisma.** Each module exports a Router (e.g. `catalogRouter`) mounted in `src/app.ts` under `/api`.
- **Validate everything with zod.** Use `body(req, schema)` and `query(req, schema)` from `src/lib/validate.ts`. They produce friendly field-level errors.
- **Throw `HttpError` helpers** from `src/lib/http.ts` (`badRequest`, `unauthorized`, `forbidden`, `notFound`, `conflict`). Do not hand-build error responses in routes.
- **Error shape is fixed:**
  ```json
  { "error": { "code": "CODE", "message": "...", "details": { "fields": { "email": "Email is required" } } } }
  ```
- **Permissions, not roles.** Admin routes call `requirePermission('products:write')` etc. The source of truth is `src/lib/permissions.ts`. The web app mirrors the permission names only to hide UI.
- **Money is integer cents.** Never use floats for prices, shipping or totals.
- **Stock changes are transactional.** Checkout reserves stock in `src/modules/orders/routes.ts`; every release goes through `releaseStock()` in `src/modules/payments/service.ts`, which claims `Order.stockReleasedAt` so stock comes back at most once. Never increment stock for an order anywhere else.
- **Orders become PAID only through `applyVerified()`** in `src/modules/payments/service.ts`, from a provider answer verified server-side (amount + currency checked). No route, admin action or script may set `PAID` directly. All order/payment transitions are conditional `updateMany` calls inside transactions; keep that pattern.
- **Order items are snapshots.** Product edits must not rewrite history.
- **Audit important actions** with `audit(...)` and `AUDIT_ACTIONS` from `src/lib/audit.ts`.
- **Seed changes** belong in `prisma/seed.ts`; the seed is guarded against wiping real accounts.

### Adding an API feature

1. Add/update Prisma models and a migration in `apps/api/prisma/migrations/`.
2. Add zod schemas and route handlers in the relevant `src/modules/<area>/routes.ts`.
3. Register the router in `src/app.ts` if it is new.
4. Add permission checks for admin work.
5. Add integration tests in `apps/api/tests/`.
6. Run `npm test` and `npm run typecheck`.

## 7. Web conventions (`apps/web`)

- **Next.js 16 is not the Next.js in most training data.** Before writing or changing Next-specific code, read the relevant bundled guide in `node_modules/next/dist/docs/` as instructed by `apps/web/AGENTS.md`.
- **App Router.** Routes live in `src/app/`; layouts and pages are server components by default.
- **Client components only when needed.** Add `'use client'` for hooks, Motion, browser APIs, and context.
- **Path alias:** `@/*` maps to `src/*`.
- **API calls:**
  - Server components use `src/lib/server-api.ts`.
  - Client components use `src/lib/api.ts` (`api`, `uploadFiles`, `ApiError`, auto token refresh).
  - `api.ts` refreshes the catalog on successful mutating admin catalog/inventory/category requests via `refreshCatalog()`.
- **Global state** is React context in `src/components/providers/`:
  - `AuthProvider` — user/session
  - `BagProvider` — cart, guest bag, merge on login
  - `WishlistProvider` — guest localStorage wishlist, merge on login
  - `UIProvider` — overlays/drawers
  - `LocaleProvider` — `km`/`en` locale, message lookup, locale switch cookie + route
- **i18n/routing:** `src/lib/i18n.ts` defines locales and path helpers; `proxy.ts` enforces locale URL shape and sets `x-krama-locale`; `layout.tsx` reads the header for `<html lang>`.
- **Catalogue cache invalidation:** `src/app/actions/catalog.ts` exports `refreshCatalog()` (permission-checked) which calls `updateTag(CATALOG_TAG)`. Use it after admin catalogue changes.
- **Design tokens** live in `src/app/globals.css` (ink, paper, sand, stone, sage, stage). Use existing classes and patterns; do not invent a parallel design system.
- **Motion** uses `motion/react`. Respect `prefers-reduced-motion`; the shared `MotionConfig` already sets `reducedMotion="user"`.
- **Images** use `next/image`; uploaded photos are served from `/api/uploads/...`.
- **Icons** come from `lucide-react`.
- **Forms** use `react-hook-form` + zod where applicable.
- **Toasts** use `sonner` (configured in `Providers.tsx`).

### Adding a web feature

1. Find the closest existing route/component and follow its patterns.
2. Decide server vs client: data fetching in a server component, interactivity in a client component.
3. Reuse UI primitives from `src/components/ui/`.
4. Keep URL state in search params for shop/admin tables where already established.
5. Run `npm run typecheck` and `npm run lint -w apps/web`.

## 8. Data model highlights

See `apps/api/prisma/schema.prisma` for the full model.

- `User` — roles `CUSTOMER`, `STAFF`, `ADMIN`, `SUPER_ADMIN`; email verification, lockout, two-factor fields, `googleId`, optional `avatarUrl`.
- `Category` → `Product` → `ProductVariant` / `ProductImage`.
- `ProductVariant` is the stock unit: product + colour + size, unique SKU.
- `MediaAsset` — uploaded/processed WebP photos; cut-outs can point to a `sourceId` original.
- `CartItem` — unique per user+variant.
- `WishlistItem` — unique per user+product.
- `Order` / `OrderItem` — line items keep snapshots of name, price, colour, size and image. `Order.status`: `PENDING` (awaiting payment, stock reserved) → `PAID` → `SHIPPED` → `DELIVERED`, or `CANCELLED` / `REFUNDED`. Also `currency`, `checkoutKey` (hashed idempotency key, unique), `paidAt`, `stockReleasedAt`.
- `Payment` — one attempt per order: provider, `providerRef`, `testMode`, `status` (`PENDING`, `SUCCEEDED`, `FAILED`, `EXPIRED`, `CANCELLED`, `REFUNDED`), amount/currency, `expiresAt`, instructions for the customer (never card data), `reviewReason` when a person must act, refund fields.
- `PaymentEvent` — provider confirmations, unique per `(provider, eventId)`, so repeats are ignored.
- `Session` — DB-backed device sessions; refresh token stored as hash and rotated.
- `AuthToken` — email verification / password reset, hashed and single-use.
- `BackupCode` — hashed two-factor recovery codes.
- `AuditLog` — who did what, when, where.
- `LoginCode` — one-time email sign-in code, hashed, 5-minute expiry.

## 9. Auth and security model

- **Cookies:** httpOnly, SameSite=Lax access token (15 min) and rotating refresh token. Production uses `__Host-` prefixes and `Secure`.
- **Sessions:** every request checks the DB session row, so sign-out/revocation/role changes apply immediately.
- **Passwords:** bcrypt cost 12 (4 in tests), minimum 10 characters, common-password rejection, lockout after 5 failures for 15 minutes.
- **Two-factor:** TOTP for any account; required for `SUPER_ADMIN` before back-office access. Secrets encrypted with AES-256-GCM.
- **Google sign-in:** OAuth/OIDC + PKCE; enabled only when Google env vars are configured. Redirect URI must match exactly.
- **Email OTP:** one-time 6-digit login codes; disposable/undeliverable email domains are rejected before sending/using codes.
- **CSRF:** `originCheck` middleware requires same-origin `Origin`/`Referer` on cookie-authenticated state changes.
- **Authorization:** `requirePermission(...)` in routes; the web only mirrors permissions to hide buttons.
- **CSP:** set per request in `src/proxy.ts` with a nonce; API uses helmet with a strict JSON/image policy.
- **Uploads:** decoded, EXIF-rotated, metadata-stripped, resized to WebP sizes. Never trust uploaded file names or contents.

Do not commit secrets. `.env`, `.env.local`, uploads and models are git-ignored.

## 10. Environment

`apps/api/.env` (copied from `apps/api/.env.example`):

- Required in practice: `DATABASE_URL`, `JWT_SECRET`.
- `TEST_DATABASE_URL` must differ from `DATABASE_URL`; tests wipe it.
- Production also requires `DATA_ENCRYPTION_KEY` (32 random bytes, base64).
- Optional: `WEB_ORIGIN`, `EXTRA_ALLOWED_ORIGINS`, `LOG_LEVEL`.
- Email: `SMTP_URL` or `SMTP_EMAIL` + `SMTP_APP_PASSWORD`, `MAIL_FROM`.
- Google OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.
- AI drafts: `GEMINI_API_KEY` or `ANTHROPIC_API_KEY`, optional `AI_PROVIDER`, `GEMINI_MODEL`, `AI_MODEL`.
- Uploads/background removal: `UPLOAD_DIR`, `BG_REMOVAL`, `BG_MODEL`.
- Krama assistant: uses `GEMINI_API_KEY`; `ASSISTANT=off` disables it; `ASSISTANT_MODEL` (default `gemini-3.5-flash-lite`); `SUPPORT_CONTACT_URL`, `SUPPORT_EMAIL` for the "Talk to a person" link. Parsed in `src/lib/assistant-config.ts`.
- Payments: `PAYMENT_PROVIDER` (`demo` dev/test only — refused in production; `bakong` — Bakong KHQR; `none`), `PAYMENT_EXPIRY_MINUTES` (default 15, capped at 10 for Bakong), `BAKONG_ACCOUNT_ID`, `BAKONG_API_TOKEN`, `BAKONG_API_BASE` (live by default; `sit-api-bakong…` = sandbox), `BAKONG_MERCHANT_NAME`, `BAKONG_MERCHANT_CITY`, `BAKONG_ACCOUNT_TYPE` (+ `BAKONG_MERCHANT_ID`, `BAKONG_ACQUIRING_BANK`), `BAKONG_DAILY_LIMIT` (default 100). Parsed and validated in `src/lib/payment-config.ts` (`bakongProblems`).

`apps/web/.env.local`:

```env
API_URL=http://localhost:4000
```

## 11. Testing and quality

- `npm test` runs API integration tests. The suite creates/migrates/seeds `TEST_DATABASE_URL` and refuses to run if it equals `DATABASE_URL`.
- Tests use a fake AI generator and throwaway upload folder; never real API keys or your photos.
- Current API test files include `api.test.ts`, `admin.test.ts`, `security.test.ts`, `payments.test.ts`, `bakong.test.ts`, `assistant.test.ts`, `assistant-admin.test.ts`, `looks.test.ts`, `ai-config.test.ts`, `ai-models.test.ts`, `social-otp.test.ts`.
- Checkout in tests: send an `Idempotency-Key` header; `placeOrder()` in `tests/helpers.ts` places an order and pays it with the demo provider. `setCheckoutProviderForTests()` swaps the provider (null = unavailable). The suite forces `PAYMENT_PROVIDER=demo`.
- Test helpers live in `apps/api/tests/helpers.ts` (cookie-keeping browser, TOTP, mail outbox).
- `npm run typecheck` checks both apps.
- Web lint: `npm run lint -w apps/web`.

Before finishing a change, run at minimum:

```bash
npm run typecheck
npm test          # if you touched API behavior
npm run lint -w apps/web  # if you touched web code
```

## 12. Gotchas

- **API imports need `.js` extensions** (NodeNext ESM).
- **Prisma client is generated**, not hand-edited. It lives in `apps/api/src/generated/prisma/` and is git-ignored. Run `npm install` or `npm run build -w apps/api` to regenerate.
- **Initial migration was written by hand.** If `prisma migrate dev` reports drift, run `npm run db:reset`.
- **Seeding is destructive and guarded.** Use `-- --force` only when you intend a reset.
- **Do not point tests at the dev database.**
- **Money is cents.**
- **Order snapshots:** never derive historical order lines by joining live products.
- **Stock:** use transactions; prevent overselling.
- **Images:** uploaded photos and background-removal models are local disk by default; change through `UPLOAD_DIR` / `MODEL_DIR` or the storage interface.
- **AI drafts:** admin product drafts are generated in `apps/api/src/modules/ai/*` and exposed via admin media routes; they require AI env config and never set prices.
- **Locale routing:** public English URLs end with `/en`; `proxy.ts` rewrites them internally. Preserve this when adding links/redirects.
- **Payments.** Checkout uses a provider interface (`src/modules/payments/provider.ts`). The `demo` provider is for development/tests only and is refused in production. Bakong KHQR (`bakong.ts`) builds the QR with `khqr.ts` (a dependency-free copy of NBC's SDK, pinned by the SDK's test vectors in `tests/bakong.test.ts`; keep them passing) and confirms payments only through `check_transaction_by_md5`. Bakong's "failed" answer, a 401 (expired token) and outages must stay `pending`, never failed or paid. The test suite never calls the real Bakong API (it stubs `fetch`). Bakong tokens have a daily request quota (about 100):
  - `bakong.ts` rations checks. A customer page poll (`reason: 'poll'`) only reads the database, except for the few `AUTO_CHECK_AT_S` moments. The "I've paid" button calls `POST /api/payments/:id/check` (`'confirm'`, `TAP_GAP_MS` apart, `MAX_TAPS` per payment). Expiry and cancel use `'final'`/`'cancel'`.
  - Every request is counted in `ProviderUsage` (per account and Cambodian day), with tiered caps (`budgetCap`).
  - Don't add code that calls Bakong per poll.
  - A pending answer marked `unverified` (couldn't ask) must never expire a payment: `refreshPayment` keeps it until `GIVE_UP_UNVERIFIED_MS`. Never add a card form or accept card numbers: `POST /orders` rejects a `payment` field. Never mark an order paid from a browser signal.
- **Krama assistant.**
  - Its tools in `apps/api/src/modules/assistant/tools.ts` are read-only.
  - Validate every argument (it comes from the model) and never return addresses, phone numbers or emails.
  - Order lookups must use the same ownership rules as `canAccessOrder`.
  - Store policies it may quote live in `store-info.ts`. A `null` field means "not published", and Krama must then say it doesn't know.
  - Gemini refuses request deadlines under 10 s.
  - The whole reply has a ~25 s budget because Next's rewrite proxy cuts requests at 30 s.
  - Tests use `setAssistantModelForTests()`.
  - The team assistant (`POST /assistant/admin/chat`, behind `requirePermission('admin:access')`):
    - Each tool in `admin-tools.ts` lists the permissions it needs. The model only gets the tools the role allows, and `runAdminTool` checks again.
    - Customer emails are masked with `maskEmail`. Never return street addresses, phone numbers, tokens or settings.
    - Changes are only proposed (`propose_action`, at most 3 per answer, validated against `orders/transitions.ts`). The browser applies them through the existing admin endpoints when the person presses Confirm (`components/assistant/AnswerExtras.tsx`). Never let a tool write to the database except `note_gap`.
  - Insights: `note_gap` and `POST /assistant/feedback` store text only after `scrub()` (removes emails, phone numbers, order numbers, long digit runs). The report is at `/admin/assistant` (`reports:view`).
  - Order status rules live in `src/modules/orders/transitions.ts`, shared by the admin API and the assistant.
- **Checkout idempotency.** `POST /orders` needs an `Idempotency-Key` header (16–100 chars); the same key from the same buyer returns the same order (200, `replayed: true`).
- **Expiry sweep.** `src/index.ts` runs `expireStalePayments()` every minute (not in tests; call it directly there).
- **Next docs:** read `node_modules/next/dist/docs/` before changing Next APIs.
- **Do not commit unless the user explicitly asks.**

## 13. Where to look for common work

| Task | Start here |
|---|---|
| Add a route | `apps/api/src/app.ts`, `apps/api/src/modules/<area>/routes.ts` |
| Change validation/errors | `apps/api/src/lib/validate.ts`, `apps/api/src/lib/http.ts` |
| Change permissions | `apps/api/src/lib/permissions.ts`, `apps/api/src/middleware/auth.ts` |
| Change schema | `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/` |
| Change demo data | `apps/api/prisma/seed.ts` |
| Change auth/session | `apps/api/src/lib/sessions.ts`, `apps/api/src/modules/auth/routes.ts`, `apps/api/src/modules/auth/social-otp.ts`, `apps/web/src/proxy.ts` |
| Change i18n/locale routing | `apps/web/src/lib/i18n.ts`, `apps/web/src/components/providers/LocaleProvider.tsx`, `apps/web/src/proxy.ts` |
| Change AI product drafts | `apps/api/src/modules/ai/`, `apps/api/src/modules/admin/media.ts`, `apps/web/src/components/admin/` |
| Change the Krama assistant | `apps/api/src/modules/assistant/`, `apps/api/src/lib/assistant-config.ts`, `apps/web/src/components/assistant/KramaAssistant.tsx` (`scope="store" \| "admin"`), `AnswerExtras.tsx` (Confirm cards, ratings), `apps/web/src/app/admin/assistant/page.tsx` (insights), `apps/web/src/lib/messages/assistant.ts` |
| Change checkout / payments | `apps/api/src/modules/orders/routes.ts`, `apps/api/src/modules/payments/`, `apps/api/src/lib/payment-config.ts`, `apps/web/src/components/checkout/` |
| Add a payment provider | Implement `PaymentProvider` (`apps/api/src/modules/payments/provider.ts`), register it in `service.ts`, extend `payment-config.ts`; `bakong.ts` is the worked example |
| Change shop UI | `apps/web/src/app/shop/`, `apps/web/src/components/shop/` |
| Change product page | `apps/web/src/app/product/[slug]/`, `apps/web/src/components/product/` |
| Change home animations | `apps/web/src/components/rack/`, `fitting/`, `looks/`, `shoes/`, `home/` |
| Change admin | `apps/web/src/app/admin/`, `apps/web/src/components/admin/` |
| Change design tokens | `apps/web/src/app/globals.css` |
| Add tests | `apps/api/tests/` |

## 14. Task checklist for agents

1. Read the relevant files before editing; follow nearby patterns.
2. Keep changes scoped to the request.
3. Preserve the server/client boundary.
4. Update zod schemas, permissions and tests when API behavior changes.
5. Run typecheck, tests and web lint as applicable.
6. Report verification results and any blockers.
7. Do not commit, push, or open a PR unless explicitly asked.

## 15. Production-readiness roadmap (recommended)

KRAMA has a strong application foundation, but it is **not yet ready to process real customer payments**. The payment and order state model is in place (see P0.1 status below); no real provider is implemented yet, so production checkout stays closed until one is configured and tested.

Build the following in priority order. Keep this list current as production capabilities are delivered.

### P0 — required before a real customer launch

1. **Status (2026-12-05): foundation delivered, provider pending.**
   - **Delivered:**
     - The `Payment` / `PaymentEvent` models, with orders created `PENDING` and stock reserved.
     - Server-verified confirmation through `applyVerified()`, with amount and currency checks.
     - De-duplicated events and guarded transitions.
     - A checkout idempotency key.
     - Stock released exactly once.
     - Expiry (a 1-minute sweep plus a check on status reads) and late-payment flagging.
     - Full refunds (`orders:refund`, through the provider or recorded manually).
     - No manual "mark paid".
     - Revenue limited to paid orders.
     - Audit events `payment.*` and `order.refunded`.
     - A dev/test-only demo provider with no card fields.
     - `tests/payments.test.ts`.
   - **Remaining:**
     - One live low-amount Bakong payment from the production server (the adapter is tested against NBC's documented responses and a mock, not the live API; Bakong reportedly refuses non-Cambodian IPs).
     - Token-expiry monitoring (Bakong tokens last 90 days; a 401 is logged as an error).
     - Partial refunds.
     - Multi-currency (KHR).
     - Payment emails.
     - A reconciliation report against the provider's statements.
     - A signed-webhook route if the chosen provider pushes events.
   - **Rollback:** before any real payment exists, drop `PaymentEvent`, `Payment`, the `PaymentStatus` type and the new `Order` columns from migration `20261205090000_payments`. `REFUNDED` remains in the enum, unused.
   **Original requirement — replace simulated payments with a real provider.** Use provider-hosted payment fields/redirects so raw card PAN and CVC never reach KRAMA. Create a `Payment` record with provider, provider payment ID, currency, amount, status, expiry and idempotency key. Create orders as `PENDING_PAYMENT`, then mark them paid only after a server-side, authenticated provider callback/webhook or verified payment-status response. Deduplicate callbacks, validate the expected amount/currency/order, retain the provider event ID, and implement refund/reconciliation paths. If the first market is Cambodia, evaluate [Bakong KHQR's official merchant integration](https://bakong.nbc.gov.kh/en/download/QR%20Payment%20Integration.pdf): generate one unique, expiring QR per order and verify its status from the server; do not trust a browser "payment succeeded" signal.
2. **Make money, tax and fulfilment rules configurable.** Prices already use integer cents—keep that rule. Add an explicit `currency` to orders/payments, move the fixed tax and shipping thresholds out of source code, and support delivery zones, shipping methods, fulfilment status, carrier, tracking number and refund/return reasons. Preserve the applied rules as order snapshots.
3. **Deploy safely and repeatably.** Add production Dockerfiles, a deployment configuration and a CI pipeline which installs from the lockfile, runs typecheck, API tests, web lint and production builds on every pull request. Run migrations as a controlled release step, not as an implicit application startup action. Add a rollback/runbook document.
4. **Protect data and recover from failure.** Move uploads from local disk to private S3-compatible object storage plus a CDN, retaining the existing `Storage` interface. Schedule encrypted PostgreSQL backups, test restores regularly, define retention, and ensure uploaded assets are backed up or reproducible. Keep production secrets in the hosting provider's secret manager and rotate them without committing `.env` files.
5. **Operate the service.** Keep `/api/health` as a lightweight liveness check and add a readiness check that verifies database connectivity. Add uptime checks, structured-log retention, error tracking, latency/error-rate monitoring and actionable alerts. Do not expose secrets, payment payloads or personal data in telemetry.

### P1 — complete soon after launch

1. **Customer operations.** Send transactional order, payment, shipment, cancellation and refund emails; provide an admin fulfilment workflow with notes and audit history. Publish support contact details, shipping times, return/refund policy, privacy policy, terms, and cookie choices appropriate to the markets served.
2. **Inventory reliability.** Keep the current transactional stock decrement. Reservation expiry and exactly-once release for cancelled/expired payments are done (`stockReleasedAt`, expiry sweep). Still to add: low-stock alerts, stock-adjustment reasons/audit entries, and a periodic reconciliation report.
3. **Discoverability and trust.** Add route metadata, canonical URLs, `robots.txt`, XML sitemap, product/category JSON-LD, social preview images and Search Console verification. Use real product photos, accurate size guides, availability, delivery expectations and clear returns information before investing in more visual effects.
4. **Confidence through testing.** Keep the API integration suite and add browser end-to-end tests for guest checkout, account checkout, payment failure/expiry, cancellation/refund, admin permissions and the Khmer/English routing rules. Run an accessibility scan and keyboard/mobile walkthrough in CI; set Core Web Vitals budgets for image-heavy pages.

### P2 — growth and convenience

1. **Search and merchandising.** Add typo-tolerant search, synonym handling in Khmer and English, relevance controls, zero-result reports and product recommendations. Begin with PostgreSQL search only if the catalogue is small; introduce a managed search service when search quality or catalogue size demands it.
2. **Commerce intelligence.** Track privacy-respecting funnel events (view, search, add-to-bag, checkout start, paid order), consent where required, and build a small operations dashboard for conversion, stock risk, refund rate and failed payments.
3. **Service resilience.** Put slow work—image processing, mail, AI generation, payment reconciliation and notifications—on a durable job queue with retries, idempotency and a dead-letter path. Add rate limits specific to expensive endpoints and per-provider circuit breakers.

### Suggested delivery sequence

`payments + order state model` → `shipping/fulfilment + emails` → `object storage + backups + monitoring` → `CI/deployment` → `SEO, E2E and accessibility` → `search and growth features`.

When implementing any item above, add the data migration, permission checks, audit events, API tests, operating documentation and an explicit rollback/cleanup plan in the same change.





npm run dev:lan
http://192.168.110.211:3000
