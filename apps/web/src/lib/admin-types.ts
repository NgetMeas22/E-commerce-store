import type { Address, LookSlot, Order, OrderStatus, Pagination, ProductImage, User } from './types';

export type AdminProductRow = {
  id: string;
  slug: string;
  name: string;
  priceCents: number;
  compareAtCents: number | null;
  active: boolean;
  featured: boolean;
  isNew: boolean;
  art: string;
  colorHex: string;
  image: ProductImage | null;
  imageCount: number;
  category: { id: string; name: string; slug: string };
  colorsCount: number;
  variantsCount: number;
  totalStock: number;
  lowVariants: number;
  createdAt: string;
  updatedAt: string;
};
export type AdminProductList = { products: AdminProductRow[]; pagination: Pagination; counts: { all: number; active: number; archived: number } };

export type AdminOrderList = { orders: Order[]; pagination: Pagination; counts: Record<OrderStatus, number> };

export type AdminCustomerRow = { id: string; name: string; email: string; role: User['role']; createdAt: string; orders: number; spentCents: number; lastOrderAt: string | null };
export type AdminCustomerList = { customers: AdminCustomerRow[]; pagination: Pagination };
export type AdminCustomerDetail = {
  customer: User;
  addresses: Address[];
  orders: Order[];
  stats: { orders: number; spentCents: number; averageCents: number; lastOrderAt: string | null };
};

export type InventoryRow = {
  id: string;
  sku: string;
  color: string;
  colorHex: string;
  size: string;
  stock: number;
  product: { id: string; name: string; slug: string; art: string; active: boolean; category: string };
  image: ProductImage | null;
};
export type InventoryList = { variants: InventoryRow[]; pagination: Pagination; counts: { all: number; out: number; low: number; in: number } };

/** An uploaded photo as returned by POST /admin/uploads. */
export type UploadedAsset = {
  id: string;
  /** Present when this is one item split from a multi-product photo. */
  sourceId?: string | null;
  url: string;
  width: number;
  height: number;
  blurDataUrl: string;
  transparent: boolean;
  originalName: string | null;
  suggestedColor: { name: string; hex: string };
};

export type ProductDraft = {
  name: string;
  slug: string;
  description: string;
  categoryId: string | null;
  art: string;
  material: string;
  details: string[];
  colors: { name: string; hex: string }[];
  sizes: string[];
  /** Where it goes on the outfit figure (the AI decides from the photo). */
  slot?: LookSlot;
  images: { assetId: string; color: string | null; alt: string | null }[];
  notes: string;
  /** Existing products that look like this one, same category first. */
  similar: SimilarProduct[];
  /** Price range of active products in the drafted category. A guide only; AI never sets prices. */
  priceGuide: PriceGuide | null;
};

export type SimilarProduct = {
  id: string;
  name: string;
  slug: string;
  art: string;
  active: boolean;
  category: { id: string; name: string };
  sameCategory: boolean;
  colors: { name: string; hex: string }[];
  /** Drafted colours this product doesn't have yet. */
  newColors: { name: string; hex: string }[];
  sizes: string[];
  image: ProductImage | null;
};

export type PriceGuide = { categoryId: string; categoryName: string; minCents: number; maxCents: number; medianCents: number; count: number };
