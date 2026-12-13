/**
 * Seed data for KRAMA. Idempotent: wipes catalog/orders and recreates them.
 *   npm run db:seed
 * Refuses to wipe a database that has accounts other than the demo ones unless run with --force:
 *   npm run db:seed -- --force
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { prisma } from '../src/lib/prisma.js';
import { DEMO_EMAILS, DEMO_USERS, ensureDemoUsers } from './demo-users.js';
import { addDemoOrders, DEMO_DOMAIN } from './demo-orders.js';
import { refuseDemoDataInProduction } from './demo-guard.js';

// Deterministic PRNG so stock/ratings are stable between seeds.
let seed = 20261201;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

type Color = [name: string, hex: string];
type Def = {
  name: string;
  art: string;
  price: number;
  compareAt?: number;
  colors: Color[];
  sizes: string[];
  material: string;
  description: string;
  details: string[];
  featured?: boolean;
  isNew?: boolean;
};

const APPAREL = ['XS', 'S', 'M', 'L', 'XL'];
const WAIST = ['28', '30', '32', '34', '36'];
const SHOES = ['39', '40', '41', '42', '43', '44', '45'];
const ONE = ['One Size'];

const categories: { slug: string; name: string; tagline: string; products: Def[] }[] = [
  {
    slug: 'tops',
    name: 'Tops',
    tagline: 'Everyday tees, shirts and knits cut to layer.',
    products: [
      { name: 'Basic T-shirt', art: 'tee', price: 45, colors: [['White', '#F4F2EE'], ['Black', '#1C1C1E'], ['Sand', '#D9C7A7'], ['Navy', '#243A5E']], sizes: APPAREL, material: '100% organic cotton, 180 gsm', description: 'The tee everything else is built around. Mid-weight organic cotton with a clean crew neck that keeps its shape wash after wash.', details: ['Regular fit', 'Ribbed crew neck', 'Pre-shrunk', 'Made in Portugal'], featured: true },
      { name: 'Ringer Tee', art: 'ringer', price: 55, colors: [['White', '#F4F2EE'], ['Cream', '#EFE6D2'], ['Heather', '#C9CACC']], sizes: APPAREL, material: '100% cotton jersey', description: 'A seventies staple with contrast binding at the collar and sleeves. Slightly cropped body for an easy tuck.', details: ['Contrast ribbing', 'Boxy fit', 'Garment dyed'], isNew: true },
      { name: 'Heavyweight Tee', art: 'tee', price: 52, colors: [['Cobalt', '#2F5BD3'], ['Tomato', '#E2553B'], ['Mint', '#A9D8B0'], ['Butter', '#F2D27A'], ['Slate', '#5D6D7E']], sizes: APPAREL, material: '240 gsm cotton', description: 'Dense, structured cotton in saturated colours. Drapes like a vintage tee from day one.', details: ['Relaxed fit', 'Dropped shoulder', 'Double-stitched hems'], featured: true },
      { name: 'Linen Shirt', art: 'shirt', price: 95, colors: [['White', '#F6F4EF'], ['Sand', '#DCCBAE'], ['Sky', '#BFD3E6'], ['Sage', '#B6C2A6']], sizes: APPAREL, material: '100% European linen', description: 'Breathable washed linen with a soft collar and chest pocket. Wear it buttoned, open or sleeves rolled.', details: ['Relaxed fit', 'Mother-of-pearl buttons', 'Garment washed'], featured: true },
      { name: 'Oxford Shirt', art: 'shirt', price: 88, colors: [['Sky Blue', '#9EBBDD'], ['White', '#F6F4EF'], ['Pink', '#EBC3C4']], sizes: APPAREL, material: 'Cotton oxford cloth', description: 'A button-down oxford woven tight enough to look sharp and soft enough to live in.', details: ['Button-down collar', 'Box pleat back', 'Curved hem'] },
      { name: 'Piqué Polo', art: 'polo', price: 68, colors: [['Forest', '#2F5D46'], ['Navy', '#243A5E'], ['Cream', '#EFE6D2']], sizes: APPAREL, material: 'Cotton piqué', description: 'A textured piqué polo with a two-button placket and a clean flat-knit collar.', details: ['Regular fit', 'Side vents', 'Flat-knit collar'], isNew: true },
      { name: 'Basic Sweater', art: 'sweater', price: 105, colors: [['White', '#F1EEE7'], ['Oat', '#D8CDB8'], ['Charcoal', '#3B3D42']], sizes: APPAREL, material: 'Brushed cotton fleece', description: 'A clean crew sweatshirt with a brushed interior. The quiet layer that goes over everything.', details: ['Ribbed cuffs and hem', 'Raglan sleeves', 'Brushed inside'], featured: true },
      { name: 'Merino Crew', art: 'sweater', price: 135, compareAt: 165, colors: [['Camel', '#B98B5B'], ['Navy', '#243A5E'], ['Burgundy', '#6E2433']], sizes: APPAREL, material: 'Extra-fine merino wool', description: 'Fine-gauge merino that regulates temperature and resists odour. Light enough for spring evenings.', details: ['Fully fashioned', 'Machine washable', 'Responsibly sourced wool'] },
      { name: 'Grey Hoodie', art: 'hoodie', price: 110, colors: [['Heather Grey', '#B4B6B8'], ['Black', '#1C1C1E'], ['Sage', '#9DAA8C']], sizes: APPAREL, material: 'Loopback cotton', description: 'A heavyweight hoodie with a double-layer hood and a roomy kangaroo pocket.', details: ['Double-layer hood', 'No drawcords', 'Kangaroo pocket'], featured: true },
    ],
  },
  {
    slug: 'bottoms',
    name: 'Bottoms',
    tagline: 'Trousers, denim and shorts with considered fits.',
    products: [
      { name: 'Pleated Trouser', art: 'trousers', price: 120, colors: [['Charcoal', '#3B3D42'], ['Stone', '#B8AE9C'], ['Black', '#1C1C1E']], sizes: WAIST, material: 'Wool-blend twill', description: 'A single-pleat trouser with a relaxed thigh and tapered leg. Sharp enough for work, easy enough for weekends.', details: ['Single pleat', 'Side adjusters', 'Tapered leg'], featured: true },
      { name: 'Straight Jean', art: 'jeans', price: 98, colors: [['Indigo', '#2E3F66'], ['Washed Blue', '#7C97BE'], ['Black', '#26272B']], sizes: WAIST, material: '13.5 oz selvedge denim', description: 'A straight-leg jean in rigid selvedge denim that fades with you.', details: ['Straight leg', 'Button fly', 'Selvedge cuffs'] },
      { name: 'Chino Short', art: 'shorts', price: 64, colors: [['Khaki', '#C7B48D'], ['Navy', '#243A5E'], ['Olive', '#6B7048']], sizes: WAIST, material: 'Cotton twill', description: 'A 7-inch inseam short with a flat front and a clean finish.', details: ['7" inseam', 'Flat front', 'Back welt pockets'], isNew: true },
      { name: 'Relaxed Sweatpant', art: 'trousers', price: 85, colors: [['Heather Grey', '#B4B6B8'], ['Black', '#1C1C1E']], sizes: APPAREL, material: 'Loopback cotton', description: 'The partner to our hoodie: a roomy sweatpant with a straight leg and no cuffs.', details: ['Elastic waist', 'Straight hem', 'Deep pockets'] },
      { name: 'Linen Short', art: 'shorts', price: 58, compareAt: 72, colors: [['Sand', '#DCCBAE'], ['White', '#F6F4EF']], sizes: APPAREL, material: '100% linen', description: 'A drawstring linen short for hot afternoons.', details: ['Drawstring waist', '6" inseam', 'Garment washed'] },
    ],
  },
  {
    slug: 'outerwear',
    name: 'Outerwear',
    tagline: 'Jackets and coats that carry you through the seasons.',
    products: [
      { name: 'Field Jacket', art: 'jacket', price: 210, colors: [['Olive', '#5F6B45'], ['Sand', '#C9B58F'], ['Navy', '#243A5E']], sizes: APPAREL, material: 'Waxed cotton canvas', description: 'Four pockets, a corduroy collar and waxed canvas that shrugs off light rain.', details: ['Corduroy collar', 'Four bellow pockets', 'Two-way zip'], featured: true },
      { name: 'Bomber Jacket', art: 'jacket', price: 185, colors: [['Black', '#1C1C1E'], ['Sage', '#9DAA8C']], sizes: APPAREL, material: 'Recycled nylon', description: 'A lightweight bomber with a quilted lining and ribbed trims.', details: ['Ribbed collar and cuffs', 'Quilted lining', 'Sleeve pocket'], isNew: true },
      { name: 'Trench Coat', art: 'coat', price: 320, colors: [['Camel', '#B98B5B'], ['Stone', '#B8AE9C'], ['Black', '#1C1C1E']], sizes: APPAREL, material: 'Water-repellent cotton gabardine', description: 'A double-breasted trench with a storm flap, belted waist and a modern, softer shoulder.', details: ['Double-breasted', 'Detachable belt', 'Water repellent'], featured: true },
      { name: 'Wool Overcoat', art: 'coat', price: 360, compareAt: 420, colors: [['Charcoal', '#3B3D42'], ['Camel', '#B98B5B']], sizes: APPAREL, material: 'Italian wool-cashmere blend', description: 'A single-breasted overcoat that falls just above the knee.', details: ['Notch lapel', 'Half lining', 'Made in Italy'] },
      { name: 'Chore Coat', art: 'jacket', price: 175, colors: [['Indigo', '#2E3F66'], ['Ecru', '#E8DFCB']], sizes: APPAREL, material: 'Cotton drill', description: 'A workwear classic: boxy, patch-pocketed and better with every wear.', details: ['Three patch pockets', 'Corozo buttons', 'Boxy fit'] },
    ],
  },
  {
    slug: 'shoes',
    name: 'Shoes',
    tagline: 'Sneakers and boots made to walk the city.',
    products: [
      { name: 'Court Sneaker', art: 'sneaker', price: 130, colors: [['White', '#F4F2EE'], ['Black', '#1C1C1E'], ['Cream', '#EFE6D2']], sizes: SHOES, material: 'Full-grain leather, rubber cupsole', description: 'A minimal court shoe in full-grain leather on a stitched rubber cupsole.', details: ['Leather lining', 'Cushioned insole', 'Stitched cupsole'], featured: true },
      { name: 'Trail Runner', art: 'runner', price: 150, colors: [['Cobalt', '#2F5BD3'], ['Grey', '#9A9DA1'], ['Tomato', '#E2553B']], sizes: SHOES, material: 'Recycled mesh, EVA midsole', description: 'A grippy, cushioned runner for city miles and weekend trails.', details: ['Rock plate', 'Lugged outsole', 'Breathable mesh'], isNew: true },
      { name: 'Chelsea Boot', art: 'boot', price: 240, colors: [['Black', '#1C1C1E'], ['Tan', '#9A6A3F']], sizes: SHOES, material: 'Calf leather, Goodyear welt', description: 'An elastic-sided boot on a Goodyear-welted sole that can be resoled for years.', details: ['Goodyear welt', 'Pull tab', 'Leather sole with rubber insert'], featured: true },
      { name: 'Desert Boot', art: 'boot', price: 190, colors: [['Sand', '#C9B58F'], ['Brown', '#5B4030']], sizes: SHOES, material: 'Suede, crepe sole', description: 'Soft suede uppers on a springy crepe sole.', details: ['Two-eyelet lacing', 'Crepe sole', 'Unlined'] },
      { name: 'Canvas Low', art: 'sneaker', price: 75, compareAt: 90, colors: [['Ecru', '#E8DFCB'], ['Navy', '#243A5E'], ['Red', '#B83A30']], sizes: SHOES, material: 'Organic cotton canvas', description: 'The easy summer sneaker. Vulcanised rubber and organic canvas.', details: ['Vulcanised sole', 'Metal eyelets', 'Removable insole'] },
    ],
  },
  {
    slug: 'bags',
    name: 'Bags',
    tagline: 'Totes, packs and slings for what you carry.',
    products: [
      { name: 'Canvas Tote', art: 'tote', price: 65, colors: [['Natural', '#E6DCC6'], ['Black', '#1C1C1E'], ['Olive', '#6B7048']], sizes: ONE, material: '16 oz cotton canvas', description: 'An oversized canvas tote with an inner zip pocket. Carries a laptop and lunch.', details: ['Inner zip pocket', 'Reinforced handles', '40 × 38 × 12 cm'], featured: true },
      { name: 'Leather Tote', art: 'tote', price: 280, colors: [['Tan', '#9A6A3F'], ['Black', '#1C1C1E']], sizes: ONE, material: 'Vegetable-tanned leather', description: 'A structured tote in vegetable-tanned leather that develops a deep patina.', details: ['Magnetic closure', 'Laptop sleeve', 'Hand-finished edges'] },
      { name: 'Daypack', art: 'backpack', price: 145, colors: [['Black', '#1C1C1E'], ['Sage', '#9DAA8C'], ['Navy', '#243A5E']], sizes: ONE, material: 'Recycled ripstop nylon', description: 'A 20-litre pack with a padded laptop sleeve and a weatherproof zip.', details: ['20 L capacity', '16" laptop sleeve', 'Water-resistant'], isNew: true },
      { name: 'Crossbody Sling', art: 'crossbody', price: 95, colors: [['Black', '#1C1C1E'], ['Tan', '#9A6A3F'], ['Stone', '#B8AE9C']], sizes: ONE, material: 'Pebbled leather', description: 'A compact sling for phone, keys and wallet. Wear it across the body or on the shoulder.', details: ['Adjustable strap', 'Two compartments', 'Brass hardware'], featured: true },
      { name: 'Mini Crossbody', art: 'crossbody', price: 120, colors: [['Cream', '#EFE6D2'], ['Burgundy', '#6E2433']], sizes: ONE, material: 'Smooth calf leather', description: 'A small structured bag with a chain-link strap.', details: ['Chain strap', 'Card slots', 'Snap closure'] },
    ],
  },
  {
    slug: 'watches',
    name: 'Watches',
    tagline: 'Clean dials and honest movements.',
    products: [
      { name: 'Field Watch', art: 'watch', price: 195, colors: [['Olive', '#5F6B45'], ['Black', '#1C1C1E'], ['Tan', '#9A6A3F']], sizes: ONE, material: 'Stainless steel, 38 mm', description: 'A legible field watch with a sapphire crystal and a swappable strap.', details: ['38 mm case', 'Sapphire crystal', '100 m water resistance'], featured: true },
      { name: 'Chronograph', art: 'watch', price: 340, colors: [['Navy', '#243A5E'], ['Black', '#1C1C1E']], sizes: ONE, material: 'Stainless steel, 40 mm', description: 'A panda-dial chronograph with a tachymeter bezel.', details: ['40 mm case', 'Quartz chronograph', 'Leather strap'], isNew: true },
      { name: 'Minimal Watch', art: 'watch', price: 165, colors: [['Sand', '#C9B58F'], ['Charcoal', '#3B3D42']], sizes: ONE, material: 'Brushed steel, 36 mm', description: 'No numerals, no fuss. A slim case and a quiet dial.', details: ['36 mm case', '6 mm thin', 'Italian leather strap'] },
      { name: 'Diver', art: 'watch', price: 420, compareAt: 480, colors: [['Cobalt', '#2F5BD3'], ['Black', '#1C1C1E']], sizes: ONE, material: 'Stainless steel, 41 mm, automatic', description: 'An automatic dive watch with a ceramic bezel and lume you can read in the dark.', details: ['200 m water resistance', 'Automatic movement', 'Ceramic bezel'], featured: true },
    ],
  },
  {
    slug: 'accessories',
    name: 'Accessories',
    tagline: 'The small things that finish an outfit.',
    products: [
      { name: 'Wool Cap', art: 'cap', price: 40, colors: [['Navy', '#243A5E'], ['Black', '#1C1C1E'], ['Sand', '#D9C7A7']], sizes: ONE, material: 'Wool-blend melton', description: 'A six-panel cap in soft melton wool with a leather strap.', details: ['Six panel', 'Leather back strap', 'Cotton sweatband'] },
      { name: 'Ribbed Beanie', art: 'beanie', price: 35, colors: [['Oat', '#D8CDB8'], ['Charcoal', '#3B3D42'], ['Orange', '#E07A3A']], sizes: ONE, material: 'Merino wool', description: 'A chunky ribbed beanie in merino. Fold it once or twice.', details: ['Merino wool', 'Fold-up cuff', 'One size'], isNew: true },
      { name: 'Round Sunglasses', art: 'sunglasses', price: 120, colors: [['Black', '#1C1C1E'], ['Tortoise', '#7A4B2A'], ['Clear', '#D9D4CB']], sizes: ONE, material: 'Acetate, polarised lenses', description: 'Round acetate frames with polarised, UV400 lenses.', details: ['Polarised', 'UV400', 'Case included'], featured: true },
      { name: 'Aviator Sunglasses', art: 'sunglasses', price: 140, colors: [['Gold', '#C9A961'], ['Silver', '#A8ABB0']], sizes: ONE, material: 'Titanium frame', description: 'Feather-light titanium aviators with gradient lenses.', details: ['Titanium', 'Gradient lenses', 'Adjustable nose pads'] },
      { name: 'Leather Belt', art: 'belt', price: 70, colors: [['Black', '#1C1C1E'], ['Brown', '#5B4030']], sizes: ['S', 'M', 'L'], material: 'Full-grain leather, brass buckle', description: 'A 3 cm belt in full-grain leather that will outlast your trousers.', details: ['3 cm width', 'Solid brass buckle', 'Made in Spain'] },
    ],
  },
];

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

type Slot = 'HEAD' | 'EYES' | 'NECK' | 'TOP' | 'OUTER' | 'WRIST' | 'WAIST' | 'BOTTOM' | 'SOCKS' | 'SHOES' | 'CARRY';

/** Outfits for "Try the look" (same as the curated fallback in apps/web/src/components/looks/looks.ts): product slug, colour, slot. */
const looks: { name: string; mood: string; pieces: [slug: string, color: string, slot: Slot][] }[] = [
  {
    name: 'Studio Day',
    mood: 'Clean basics for long days at the bench.',
    pieces: [['basic-t-shirt', 'White', 'TOP'], ['straight-jean', 'Indigo', 'BOTTOM'], ['court-sneaker', 'White', 'SHOES'], ['canvas-tote', 'Natural', 'CARRY']],
  },
  {
    name: 'Gallery Opening',
    mood: 'Soft merino, sharp trouser, quiet boot.',
    pieces: [['merino-crew', 'Camel', 'TOP'], ['pleated-trouser', 'Black', 'BOTTOM'], ['chelsea-boot', 'Black', 'SHOES']],
  },
  {
    name: 'Weekend Market',
    mood: 'Linen on linen for the hottest mornings.',
    pieces: [['wool-cap', 'Sand', 'HEAD'], ['linen-shirt', 'Sky', 'TOP'], ['linen-short', 'Sand', 'BOTTOM'], ['canvas-low', 'Ecru', 'SHOES'], ['crossbody-sling', 'Tan', 'CARRY']],
  },
  {
    name: 'City Commute',
    mood: 'A trench that handles the rain on the way in.',
    pieces: [['trench-coat', 'Camel', 'TOP'], ['straight-jean', 'Black', 'BOTTOM'], ['desert-boot', 'Brown', 'SHOES'], ['leather-tote', 'Black', 'CARRY']],
  },
  {
    name: 'Rainy Season',
    mood: 'Fleece, a beanie and shoes that can get wet.',
    pieces: [['ribbed-beanie', 'Charcoal', 'HEAD'], ['grey-hoodie', 'Heather Grey', 'TOP'], ['relaxed-sweatpant', 'Black', 'BOTTOM'], ['trail-runner', 'Grey', 'SHOES'], ['daypack', 'Black', 'CARRY']],
  },
  {
    name: 'Late Dinner',
    mood: 'Overcoat, oxford and a boot that has seen a few streets.',
    pieces: [['round-sunglasses', 'Tortoise', 'EYES'], ['wool-overcoat', 'Charcoal', 'TOP'], ['pleated-trouser', 'Stone', 'BOTTOM'], ['chelsea-boot', 'Tan', 'SHOES']],
  },
];

async function main() {
  refuseDemoDataInProduction('seed demo data');
  const realUsers = await prisma.user.count({ where: { email: { notIn: DEMO_EMAILS }, NOT: { email: { endsWith: DEMO_DOMAIN } } } });
  if (realUsers > 0 && !process.argv.includes('--force')) {
    console.error(
      `Refusing to seed: this database has ${realUsers} account(s) besides the demo users, and seeding wipes all users, orders and products.\n` +
        'Re-run with `npm run db:seed -- --force` if you really want to reset it.',
    );
    process.exit(1);
  }

  console.log('Seeding KRAMA…');
  // Sequential deletes: the pg adapter warns when a batched transaction queues queries on one client.
  await prisma.$transaction(async (tx) => {
    await tx.auditLog.deleteMany();
    await tx.look.deleteMany();
    await tx.orderItem.deleteMany();
    await tx.order.deleteMany();
    await tx.cartItem.deleteMany();
    await tx.wishlistItem.deleteMany();
    await tx.productImage.deleteMany();
    await tx.productVariant.deleteMany();
    await tx.product.deleteMany();
    await tx.category.deleteMany();
    await tx.address.deleteMany();
    await tx.user.deleteMany();
  });

  let day = 0;
  for (const [ci, cat] of categories.entries()) {
    const category = await prisma.category.create({
      data: { slug: cat.slug, name: cat.name, tagline: cat.tagline, sortOrder: ci },
    });
    for (const p of cat.products) {
      const slug = slugify(p.name);
      day += 1;
      await prisma.product.create({
        data: {
          slug,
          name: p.name,
          description: p.description,
          priceCents: p.price * 100,
          compareAtCents: p.compareAt ? p.compareAt * 100 : null,
          categoryId: category.id,
          art: p.art,
          material: p.material,
          details: p.details,
          featured: p.featured ?? false,
          isNew: p.isNew ?? false,
          rating: Math.round((4 + rand()) * 10) / 10,
          ratingCount: 12 + Math.floor(rand() * 400),
          createdAt: new Date(Date.now() - (p.isNew ? day : 60 + day) * 86400000),
          variants: {
            create: p.colors.flatMap(([color, colorHex]) =>
              p.sizes.map((size) => {
                const r = rand();
                return {
                  color,
                  colorHex,
                  size,
                  sku: `${slug}-${color}-${size}`.toUpperCase().replace(/[^A-Z0-9]+/g, '-'),
                  stock: r < 0.08 ? 0 : r < 0.16 ? 2 : 4 + Math.floor(rand() * 20),
                };
              }),
            ),
          },
        },
      });
    }
  }

  // Outfits reference products by slug; a piece whose product or colour isn't in the catalogue is skipped.
  for (const [position, look] of looks.entries()) {
    const products = await prisma.product.findMany({
      where: { slug: { in: look.pieces.map(([slug]) => slug) } },
      select: { id: true, slug: true, variants: { select: { color: true } } },
    });
    const bySlug = new Map(products.map((p) => [p.slug, p]));
    const items = look.pieces.filter(([slug, color]) => bySlug.get(slug)?.variants.some((v) => v.color === color));
    await prisma.look.create({
      data: {
        name: look.name,
        mood: look.mood,
        position,
        items: { create: items.map(([slug, color, slot], i) => ({ productId: bySlug.get(slug)!.id, color, slot, position: i })) },
      },
    });
  }

  await ensureDemoUsers(prisma);
  const demo = await prisma.user.update({
    where: { email: 'demo@krama.shop' },
    data: {
      addresses: {
        create: { fullName: 'Alex Morgan', line1: '24 Wattana Lane', city: 'Bangkok', region: 'Bangkok', postalCode: '10110', country: 'Thailand', phone: '+66 81 234 5678', isDefault: true },
      },
    },
  });

  // A few historic orders so the account + admin dashboards have content.
  const variants = await prisma.productVariant.findMany({ include: { product: true }, take: 400 });
  const pick = () => variants[Math.floor(rand() * variants.length)]!;
  const statuses = ['DELIVERED', 'SHIPPED', 'PAID'] as const;
  for (let i = 0; i < 3; i++) {
    const lines = [pick(), pick()].map((v) => ({ v, q: 1 + Math.floor(rand() * 2) }));
    const subtotal = lines.reduce((s, l) => s + l.v.product.priceCents * l.q, 0);
    const shipping = subtotal >= 15000 ? 0 : 800;
    const tax = Math.round(subtotal * 0.07);
    await prisma.order.create({
      data: {
        number: `KR-${(100000 + i * 7919).toString(36).toUpperCase().padStart(7, '0')}`,
        userId: demo.id,
        email: demo.email,
        status: statuses[i]!,
        subtotalCents: subtotal,
        shippingCents: shipping,
        taxCents: tax,
        totalCents: subtotal + shipping + tax,
        shipName: 'Alex Morgan',
        shipLine1: '24 Wattana Lane',
        shipCity: 'Bangkok',
        shipRegion: 'Bangkok',
        shipPostal: '10110',
        shipCountry: 'Thailand',
        paymentBrand: 'Visa',
        paymentLast4: '4242',
        accessToken: crypto.randomBytes(24).toString('hex'),
        createdAt: new Date(Date.now() - (40 - i * 15) * 86400000),
        // History from the old simulated checkout: paid at placement, no Payment row.
        paidAt: new Date(Date.now() - (40 - i * 15) * 86400000),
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
            unitPriceCents: v.product.priceCents,
            quantity: q,
          })),
        },
      },
    });
  }

  // A year of sales history for the dashboard (the test suite skips it to stay fast).
  const history = process.argv.includes('--no-demo-orders') ? null : await addDemoOrders(prisma);
  if (history) console.log(`Added ${history.orders} demo orders from ${history.customers} demo customers`);

  const count = await prisma.product.count();
  console.log(`Seeded ${categories.length} categories, ${count} products, ${looks.length} outfits, users: ${DEMO_USERS.map((u) => u.email).join(', ')}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
