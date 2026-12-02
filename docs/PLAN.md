# KRAMA — Project Plan

A full-stack e-commerce store for clothes, shoes, bags, watches and accessories, built so that shopping doesn't feel like a boring grid.

---

## 1. Reference video analysis

### Video 1 — "FIT" virtual fitting room (1280×720, 7 s, light)
| Element | What it does | Why it works |
|---|---|---|
| Frosted-glass pill category tabs (Tops · Bottoms · Outerwear · Shoes · Accessories) | Active tab is a solid white pill that slides between items | One glance shows where you are; zero page reloads |
| Giant low-contrast wordmark ("FIT") behind the subject | Sits behind the hero, barely visible | Brand presence without stealing focus |
| Centre subject wears the selected garment | Garment cross-fades when a new card is chosen | The product is always the hero |
| Depth carousel of glass product cards on both sides | Cards near centre are larger and sharper; far cards shrink, fade and blur | Reads as a physical space, not a list |
| Circular "TRY ON" hover badge on a card | Appears under the cursor on hover | One clear action per card |
| Left vertical glass icon rail (try-on, cart, calendar, profile) | Persistent, compact | Navigation never gets in the way |
| Bottom glass dock: thumbnail, name, price, size pills (S/M/L/XL), colour swatches with label ("Color · Sand") | Updates live as selection changes | Everything needed to buy sits in one bar |
| Warm natural palette: sunlit interior, sage plants, oak, off-white | — | Calm, premium, approachable |

### Video 2 — "THE RACK" (720×1280 phone capture of a desktop site, 10 s, dark)
| Element | What it does | Why it works |
|---|---|---|
| Garments on hangers along a chrome rail on a black stage | Saturated colour against black | Products glow; feels like a boutique |
| Paper price tags (serif "THE RACK", product name, big price) | Hang from the collar | Tactile, a branded detail |
| "Hover to sway" | The garment swings from its hook with spring physics | Instant, playful feedback |
| "Click to view" | Garment scales towards the viewer | Focus without leaving the page |
| "Double-click to add to cart" | Garment lifts off the rail and flies away; the cart pill updates ($0 → $59) | Add-to-cart becomes a satisfying moment |
| "Drag to slide the rack" | Rail scrolls with inertia | Direct manipulation, no arrows needed |
| Hint line at the bottom | Teaches the gestures | Novel interactions stay discoverable |
| Minimal cart pill, top right (icon + running total) | — | Shows the result of an action immediately |

**Common DNA:** the product sits in a *space* (room or rail) rather than a grid, it responds physically to the cursor, and buying controls stay compact and close by.

### Round 2 — three more references (720×1280 phone captures of desktop sites, 11–15 s, light)
| Reference | What it does | How KRAMA applies it (original art and code) |
|---|---|---|
| "Try the Look" lineup | Models stand in a row; the centre one is sharp, the others blur and fade with distance. A round VIEW badge follows the cursor. Clicking zooms into one look with numbered pins, an "In this look" list and *Add full look to bag*, and a numbered timeline auto-plays the looks. | `TryTheLook`: outfits are composed from catalogue art on an invisible mannequin, so there are no model photos. Same depth lineup, cursor badge, zoom with pins, panel with sizes, add-all, and an auto-play timeline that pauses on hover. |
| Floating shoe gallery | Sneakers float scattered at different depths with depth-of-field blur. The hovered pair's name fills the left in huge type with "04 / 07". Clicking flies it to a close-up with a size grid, "Select a size", thumbnails and a pager. | `ShoeStage`: a real CSS 3D scene (`translateZ` per pair, the room tilts with the pointer), the same naming and close-up flow, a drag-to-turn close-up, and pairs rendered at close-up size so they stay sharp. |
| Light hanging rack | The hovered garment lifts and enlarges while the rest recede, and its name and price appear bottom-left. Clicking hangs it alone with colour tags on strings, Front/Back, prev/next and ghosted neighbours. | `Rack` hover focus and `RackSpotlight`, with drawn back views for garments (`ProductArt view="back"`). |

## 2. Research findings applied

- **Baymard checkout research:** guest checkout should be the most prominent option (62 % of sites fail at this); most checkouts need only ~8 form fields; field count matters more than step count. → Guest checkout comes first; one short shipping form; a 3-step stepper with a visible progress path.
- **Baymard product-list research:** combine colour variants into one list item with swatches; show an *applied filters* overview; synchronise hover hit areas; highlight items already in the cart. → One card per product with swatches; removable filter chips; whole-card hit area; an "In bag" badge.
- **Zara:** strong editorial identity, but large editorial images and hidden affordances hurt browsing efficiency. → Keep the drama on the home page; keep shop and listing pages fast and scannable.
- **Nike / Adidas:** sticky filter sidebar, big sort control, colour-swatch hover previews, sticky add-to-bag on mobile PDPs.
- **Apple Store:** generous whitespace, one primary action per section, frosted-glass navigation, scroll-linked reveals.
- **Awwwards e-commerce winners and modern Shopify themes:** micro-interactions on add-to-bag, cart drawers instead of cart page hops, smooth scroll, oversized type.

## 3. Design direction: two rooms

- **The Showroom (dark)**: an interactive hanging Rack with hover-sway, click-to-view, double-click to add, drag with inertia, and a fly-to-cart animation. Used for the home hero and as an optional *Rack view* on the shop page ("Grid | Rack" toggle).
- **The Atelier (light)**: warm off-white, frosted glass and sage accents. Used for the Fitting Room section (depth carousel with a giant category word behind it and a glass buy-dock) and all utility pages.

**Brand: KRAMA** (originally RAIL), named after the krama, Cambodia's checked cotton scarf. It's an original name and identity, and no layouts, assets or code are copied from any reference.

### Design tokens
- Colours: `ink #121212`, `paper #F5F2EC`, `sand #E9E3D8`, `stone #9A948A`, `sage #7D8C6E`, `stage #0B0B0C`, `tag #F7F1E3`, `danger #C2410C`
- Type: **Geist Sans** (UI and the heavy display wordmarks), **Instrument Serif** (editorial accents and price tags). Fonts are self-hosted from npm.
- Radius: 14 / 20 / 28 / full pills. Glass surfaces: `bg-white/55 backdrop-blur-xl border-white/60` with a soft shadow.
- Spacing: an 8 pt scale and a 1440 px max content width.

### Product imagery
The store renders original, shaded SVG product art (tees, shirts, hoodies, jackets, trousers, sneakers, boots, bags, watches, caps, sunglasses and more). It recolours live when a colour swatch is picked. The schema also has `ProductImage` URLs, so real photography can replace the art later without code changes.

## 4. Architecture

```
krama/
├─ apps/api   Express 5 · TypeScript · Prisma 7 (pg adapter) · zod · JWT cookie auth
└─ apps/web   Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · Motion
```
- The web app proxies `/api/*` to the API through Next rewrites. This keeps auth cookies first-party (httpOnly, SameSite=Lax) and avoids CORS.
- API layering: `routes → controller (zod validation) → service (Prisma) → errors middleware`.
- Frontend state: React context for auth, bag and wishlist. A guest's bag and wishlist live in localStorage and merge into the account on login.
- Libraries: `motion`, `lenis` (smooth scroll), `lucide-react` (icons), `react-hook-form` + `zod` (forms), `sonner` (toasts), `clsx`.

## 5. Database schema (PostgreSQL via Prisma)
- `User` (role: CUSTOMER | ADMIN) → `Address[]`, `CartItem[]`, `WishlistItem[]`, `Order[]`
- `Category` (slug, name, tagline, sort)
- `Product` (slug, name, description, priceCents, compareAtCents, art kind, material, details[], featured, isNew, rating, active) → `ProductVariant[]` (color, colorHex, size, stock, sku), `ProductImage[]`
- `CartItem` (user, variant, qty; unique user+variant)
- `WishlistItem` (user, product; unique)
- `Order` (number, user?, email, status, subtotal, shipping, tax, total, shipping snapshot, payment last4, accessToken for guests) → `OrderItem[]` (a snapshot of name, colour, size and price)
- Money is stored as integer cents. Stock is decremented inside a transaction when an order is placed and restored on cancel.

## 6. REST API
| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register` `POST /auth/login` `POST /auth/logout` `GET /auth/me` `PATCH /auth/me` |
| Catalog | `GET /categories` `GET /products?q&category&min&max&sizes&colors&sort&page` `GET /products/facets` `GET /products/:slug` `GET /search/suggest?q` |
| Bag | `GET /cart` `POST /cart/items` `PATCH /cart/items/:id` `DELETE /cart/items/:id` `POST /cart/merge` |
| Wishlist | `GET /wishlist` `POST /wishlist` `DELETE /wishlist/:productId` `POST /wishlist/merge` |
| Orders | `POST /orders` (guest or user) `GET /orders` `GET /orders/:number` `POST /orders/:number/cancel` |
| Addresses | `GET/POST/PATCH/DELETE /addresses` |
| Admin | `GET /admin/stats` · products CRUD · `GET /admin/orders` `PATCH /admin/orders/:id` |

## 7. Animation strategy (each one has a job)
| Animation | Purpose |
|---|---|
| Rack sway (spring rotate from the hook, driven by cursor velocity) | Playful feedback; invites exploration |
| Rack drag with inertia; garments lean against drag velocity | Direct manipulation of the collection |
| Click → shared-layout lift into a quick-view | Keeps context while focusing on one item |
| Double-click / Add → fly-to-bag clone + bag pill bump + rolling total | Confirms the action and shows where the item went |
| Fitting-room depth carousel (scale, blur, opacity by distance) | Spatial browsing; the current item is obvious |
| Category pill with a sliding `layoutId` background | Shows the change of state |
| Swatch → animated recolour of the product art | Instant colour preview |
| Navbar hides on scroll down and returns on scroll up | Maximises content area |
| Staggered scroll reveals; wordmark parallax | Guides reading order |
| Cart and filter drawers on springs; items animate out with `layout` | Spatial continuity |
| Page enter transitions (`template.tsx`) | Smooth navigation |
| One-time brand loader; skeleton shimmer; button loading states | Communicates progress |
| Checkout stepper and success check draw | Shows progress and the reward at the end |

All motion respects `prefers-reduced-motion`. It animates only transform, opacity and filter (GPU-friendly), and `lenis` is turned off for reduced motion.

## 8. Roadmap
1. Research and plan *(this document)*
2. API: schema → migrations → seed (~36 products, 7 categories, admin and demo users) → routes → integration tests
3. Web foundation: tokens, fonts, glass UI kit, product art renderer, navbar, dock, loader, transitions
4. Pages: Home (Rack hero, Fitting Room, categories, new arrivals), Shop (filters, sort, search, grid/rack), Category, Product, Search overlay, Bag drawer and page, Wishlist, Auth, Checkout, Account (profile, addresses, orders), Admin (dashboard, products, orders)
5. Integration and testing: API tests, typecheck and build, browser walkthrough on desktop, tablet and mobile
6. Polish: performance, accessibility, responsiveness, motion tuning
