import crypto from 'node:crypto';
import type { PrismaClient } from '../src/lib/prisma.js';

/**
 * A year of believable sales history so the dashboard has something to show:
 * demo customers (emails ending @demo.krama.shop) and their orders, with weekly rhythm,
 * slow growth and a year-end peak. Everything it creates can be removed with removeDemoOrders().
 */
export const DEMO_DOMAIN = '@demo.krama.shop';

const FIRST = ['Sokha', 'Dara', 'Vanna', 'Chantha', 'Pisey', 'Rithy', 'Sreymom', 'Bopha', 'Visal', 'Kosal', 'Mei', 'Lina', 'Arun', 'Nita', 'Tom', 'Emma', 'Liam', 'Ava', 'Noah', 'Mia'];
const LAST = ['Chan', 'Sok', 'Kim', 'Heng', 'Lim', 'Meas', 'Nget', 'Phan', 'Seng', 'Tan', 'Ly', 'Ouk', 'Pich', 'Morgan', 'Reyes', 'Nguyen'];
const CITIES = [
  ['Phnom Penh', 'Phnom Penh', '12000', 'Cambodia'],
  ['Siem Reap', 'Siem Reap', '17252', 'Cambodia'],
  ['Battambang', 'Battambang', '02000', 'Cambodia'],
  ['Bangkok', 'Bangkok', '10110', 'Thailand'],
  ['Ho Chi Minh City', 'HCMC', '700000', 'Vietnam'],
  ['Singapore', 'Singapore', '049315', 'Singapore'],
] as const;

export async function addDemoOrders(prisma: PrismaClient, opts: { days?: number; seed?: number } = {}) {
  const days = opts.days ?? 365;
  let s = opts.seed ?? 7;
  const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]!;

  const variants = await prisma.productVariant.findMany({
    where: { product: { active: true } },
    include: { product: { include: { images: { orderBy: { sortOrder: 'asc' }, select: { url: true, color: true } } } } },
  });
  if (!variants.length) return { customers: 0, orders: 0 };
  // Popular products sell more: weight by a stable per-product score.
  const score = new Map(variants.map((v) => [v.productId, 0.4 + ((v.product.name.length * 37) % 100) / 100]));
  const weighted = variants.flatMap((v) => Array.from({ length: Math.round(score.get(v.productId)! * 3) }, () => v));

  const now = Date.now();
  const customers = [];
  for (let i = 0; i < 48; i++) {
    const first = pick(FIRST);
    const last = pick(LAST);
    customers.push(
      await prisma.user.create({
        data: {
          email: `${first.toLowerCase()}.${last.toLowerCase()}${i}${DEMO_DOMAIN}`,
          name: `${first} ${last}`,
          // Not a real bcrypt hash: demo customers can't sign in.
          passwordHash: `!demo-${crypto.randomBytes(8).toString('hex')}`,
          emailVerifiedAt: new Date(),
          createdAt: new Date(now - Math.pow(rand(), 0.8) * days * 86400_000),
        },
      }),
    );
  }

  let orders = 0;
  for (let d = days; d >= 0; d--) {
    const date = new Date(now - d * 86400_000);
    const progress = 1 - d / days; // grows over the year
    const weekend = [0, 6].includes(date.getDay()) ? 1.35 : 1;
    const season = date.getMonth() === 11 || date.getMonth() === 10 ? 1.6 : 1;
    const expected = (0.25 + progress * 1.4) * weekend * season;
    const count = Math.floor(expected + rand());
    for (let k = 0; k < count; k++) {
      const customer = rand() < 0.75 ? pick(customers.filter((c) => c.createdAt <= date)) ?? null : null;
      const lines = Array.from({ length: 1 + Math.floor(rand() * rand() * 3) }, () => ({ v: pick(weighted), q: rand() < 0.8 ? 1 : 2 }));
      const subtotal = lines.reduce((sum, l) => sum + l.v.product.priceCents * l.q, 0);
      const shipping = subtotal >= 15000 ? 0 : 800;
      const tax = Math.round(subtotal * 0.07);
      const status = d > 6 ? (rand() < 0.06 ? 'CANCELLED' : 'DELIVERED') : d > 2 ? (rand() < 0.5 ? 'SHIPPED' : 'DELIVERED') : rand() < 0.3 ? 'PENDING' : 'PAID';
      const [city, region, postal, country] = pick(CITIES);
      const name = customer?.name ?? `${pick(FIRST)} ${pick(LAST)}`;
      await prisma.order.create({
        data: {
          number: `KR-${crypto.randomBytes(4).readUInt32BE(0).toString(36).toUpperCase().padStart(7, '0').slice(-7)}`,
          userId: customer?.id ?? null,
          email: customer?.email ?? `guest${orders}${DEMO_DOMAIN}`,
          status,
          subtotalCents: subtotal,
          shippingCents: shipping,
          taxCents: tax,
          totalCents: subtotal + shipping + tax,
          shipName: name,
          shipLine1: `${10 + Math.floor(rand() * 290)} Street ${Math.floor(rand() * 400)}`,
          shipCity: city,
          shipRegion: region,
          shipPostal: postal,
          shipCountry: country,
          paymentBrand: rand() < 0.7 ? 'Visa' : 'Mastercard',
          paymentLast4: String(1000 + Math.floor(rand() * 9000)),
          accessToken: crypto.randomBytes(24).toString('hex'),
          createdAt: new Date(date.getTime() - rand() * 86400_000 * 0.9),
          // Demo history never took stock, so a cancelled or later-cancelled demo order must not add stock back.
          paidAt: status === 'PENDING' || status === 'CANCELLED' ? null : date,
          stockReleasedAt: new Date(),
          items: {
            create: lines.map(({ v, q }) => ({
              productId: v.productId,
              variantId: v.id,
              name: v.product.name,
              slug: v.product.slug,
              art: v.product.art,
              color: v.color,
              colorHex: v.colorHex,
              size: v.size,
              imageUrl: (v.product.images.find((i) => i.color === v.color) ?? v.product.images[0])?.url ?? null,
              unitPriceCents: v.product.priceCents,
              quantity: q,
            })),
          },
        },
      });
      orders++;
    }
  }
  return { customers: customers.length, orders };
}

/** Delete everything addDemoOrders created (identified by the demo email domain). */
export async function removeDemoOrders(prisma: PrismaClient) {
  return prisma.$transaction(async (tx) => {
    const orders = await tx.order.deleteMany({ where: { email: { endsWith: DEMO_DOMAIN } } });
    const customers = await tx.user.deleteMany({ where: { email: { endsWith: DEMO_DOMAIN } } });
    return { orders: orders.count, customers: customers.count };
  });
}
