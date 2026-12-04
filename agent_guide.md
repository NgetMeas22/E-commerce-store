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
│  │  │  ├─ modules/            auth, catalog, cart, wishlist, addresses, orders, admin, ai
│  │  │  │  ├─ auth/            Password, 2FA, sessions, Google OAuth, email OTP (social-otp.ts)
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
- **Stock changes are transactional.** Check `src/modules/orders/routes.ts` / `payment.ts` before touching order placement or cancellation.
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
- `Order` / `OrderItem` — line items keep snapshots of name, price, colour, size and image.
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

`apps/web/.env.local`:

```env
API_URL=http://localhost:4000
```

## 11. Testing and quality

- `npm test` runs API integration tests. The suite creates/migrates/seeds `TEST_DATABASE_URL` and refuses to run if it equals `DATABASE_URL`.
- Tests use a fake AI generator and throwaway upload folder; never real API keys or your photos.
- Current API test files include `api.test.ts`, `admin.test.ts`, `security.test.ts`, `ai-config.test.ts`, `ai-models.test.ts`, `social-otp.test.ts`.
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
- **Payments are simulated.** Replace `chargeCard()` in `apps/api/src/modules/orders/payment.ts` for a real provider.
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
