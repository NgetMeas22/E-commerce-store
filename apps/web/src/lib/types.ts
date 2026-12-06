export type Color = { name: string; hex: string; inStock?: boolean };

export type ProductImage = {
  id: string;
  url: string;
  alt: string | null;
  /** Colourway this photo shows; null = every colour. */
  color: string | null;
  width: number | null;
  height: number | null;
  blurDataUrl: string | null;
  /** Cut-out photo on a transparent background. */
  transparent: boolean;
  assetId: string | null;
};

export type ProductListItem = {
  id: string;
  slug: string;
  name: string;
  priceCents: number;
  compareAtCents: number | null;
  art: string;
  isNew: boolean;
  featured: boolean;
  rating: number;
  ratingCount: number;
  category: { slug: string; name: string };
  colors: (Color & { inStock: boolean })[];
  sizes: string[];
  inStock: boolean;
  images: ProductImage[];
  variants: Variant[];
};

export type Variant = { id: string; color: string; colorHex: string; size: string; stock: number; sku?: string };

export type ProductDetail = ProductListItem & {
  description: string;
  material: string | null;
  details: string[];
  active: boolean;
  variants: Variant[];
};

export type Category = { id: string; slug: string; name: string; tagline: string | null; productCount: number };

export type Pagination = { page: number; limit: number; total: number; pages: number };

export type ColorFamily = { key: string; label: string; hex: string; colors: string[] };
export type Facets = {
  colors: Color[];
  sizes: string[];
  price: { min: number; max: number };
  /** Colours grouped into families (Blue = Navy, Indigo, Cobalt…). */
  colorFamilies?: ColorFamily[];
  /** Sizes grouped by what they measure (Clothing, Waist, Shoes, One size). */
  sizeGroups?: { label: string; sizes: string[] }[];
};

export type Role = 'CUSTOMER' | 'STAFF' | 'ADMIN' | 'SUPER_ADMIN';

/** Mirrors apps/api/src/lib/permissions.ts. The API is the authority; the web app only uses these to hide UI. */
export type Permission =
  | 'admin:access'
  | 'reports:view'
  | 'products:read'
  | 'products:write'
  | 'inventory:write'
  | 'orders:read'
  | 'orders:manage'
  | 'orders:refund'
  | 'users:read'
  | 'users:manage'
  | 'roles:manage'
  | 'settings:manage'
  | 'audit:view';

export type User = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  role: Role;
  createdAt: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  twoFactorRequired: boolean;
  /** A super admin who hasn't set up two-factor yet: the back office stays closed until they do. */
  twoFactorSetupRequired: boolean;
  permissions: Permission[];
};

export const can = (user: Pick<User, 'permissions'> | null | undefined, permission: Permission) => !!user?.permissions.includes(permission);

export const ROLE_LABEL: Record<Role, string> = { CUSTOMER: 'Customer', STAFF: 'Staff', ADMIN: 'Admin', SUPER_ADMIN: 'Super admin' };

export type Totals = {
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  freeShippingThresholdCents: number;
};

export type BagItem = {
  id: string;
  quantity: number;
  variant: Variant;
  product: ProductListItem;
  lineTotalCents: number;
};

export type Bag = { items: BagItem[]; totals: Totals };

export type Address = {
  id: string;
  fullName: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postalCode: string;
  country: string;
  phone: string | null;
  isDefault: boolean;
};

/** PENDING = placed and waiting for the payment provider to confirm payment. */
export type OrderStatus = 'PENDING' | 'PAID' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'REFUNDED';

export type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'EXPIRED' | 'CANCELLED' | 'REFUNDED';

/** What the customer needs to pay. Never card data. */
export type PaymentInstructions = { type: 'demo' } | { type: 'khqr'; qr: string; image: string; merchantName: string } | { type: 'redirect'; url: string };

export type Payment = {
  id: string;
  provider: string;
  testMode: boolean;
  status: PaymentStatus;
  amountCents: number;
  currency: string;
  method: string | null;
  brand: string | null;
  last4: string | null;
  expiresAt: string;
  paidAt: string | null;
  refundedAt: string | null;
  failureMessage: string | null;
  instructions: PaymentInstructions | null;
  /** Back office only. */
  providerRef?: string | null;
  failureCode?: string | null;
  reviewReason?: string | null;
  refundReason?: string | null;
  refundReference?: string | null;
  createdAt?: string;
};

export type PaymentConfig = { available: boolean; provider: string | null; testMode: boolean; currency: string; expiryMinutes: number };

export type Order = {
  id: string;
  number: string;
  email: string;
  status: OrderStatus;
  currency: string;
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  shipping: Omit<Address, 'id' | 'isDefault'>;
  /** Latest payment attempt. `status` is null for orders from before payments were recorded. */
  payment: { brand: string | null; last4: string | null; status: PaymentStatus | null; provider: string | null; testMode: boolean };
  paidAt: string | null;
  /** Back office only: every payment attempt, newest first. */
  payments?: Payment[];
  items: {
    id: string;
    productId: string | null;
    variantId: string | null;
    name: string;
    slug: string;
    art: string;
    color: string;
    colorHex: string;
    size: string;
    imageUrl: string | null;
    unitPriceCents: number;
    quantity: number;
  }[];
  accessToken: string;
  createdAt: string;
  updatedAt: string;
};

/** Where a piece sits on the standing outfit figure ("Try the look"). */
/** Places on the outfit figure; `outer` is a jacket or coat worn over the top. */
export type LookSlot = 'head' | 'eyes' | 'neck' | 'top' | 'outer' | 'wrist' | 'waist' | 'bottom' | 'socks' | 'shoes' | 'carry';

/** An outfit (ឈុត) built in the back office: pieces are live catalogue products in a chosen colour. */
export type ApiLook = {
  id: string;
  name: string;
  mood: string;
  pieces: { slot: LookSlot; color: string; product: ProductListItem }[];
};

/** An outfit as the back office sees it: every piece, archived products included (`product.active`). */
export type AdminLookPiece = { id: string; slot: LookSlot; color: string; product: ProductListItem & { active: boolean } };
export type AdminLook = {
  id: string;
  name: string;
  mood: string;
  active: boolean;
  position: number;
  /** Shown on the home page right now: active, with at least two pieces whose products are in the store. */
  live: boolean;
  createdAt: string;
  updatedAt: string;
  pieces: AdminLookPiece[];
};
