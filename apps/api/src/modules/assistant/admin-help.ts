import type { Permission } from '../../lib/permissions.js';

/**
 * How-to guides for the back office, for Krama's back_office_help tool. Krama explains them in the person's language.
 * Keep them in step with the screens: when a page changes, change its guide here.
 */
export type HelpArticle = { id: string; title: string; keywords: string[]; steps: string[]; link: string; permission?: Permission };

export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: 'add-product',
    title: 'Add a product (AI fills it in from photos)',
    keywords: ['add', 'new', 'create', 'product', 'photo', 'upload', 'ai', 'draft', 'price'],
    permission: 'products:write',
    steps: [
      'Products → New product.',
      'Drop in one or more photos. The AI suggests the name, description, category, colours and sizes. Read and correct them; it never sets prices or stock.',
      'Set the price, and the stock for each colour and size.',
      'Save. The product appears in the store when it is Active.',
    ],
    link: '/admin/products/new',
  },
  {
    id: 'stock',
    title: 'Change stock, or find what is low or sold out',
    keywords: ['stock', 'inventory', 'restock', 'sold out', 'low', 'quantity', 'sku', 'size'],
    permission: 'inventory:write',
    steps: [
      'Inventory. Use the tabs for Sold out, Low (1–3) or In stock, and search by product or SKU.',
      'Type the new number in the Stock column and press Enter (Escape cancels).',
      'Select several rows to change them together.',
      'The dashboard’s Low stock card lists every variant at 3 or fewer.',
    ],
    link: '/admin/inventory',
  },
  {
    id: 'outfits',
    title: 'Create an outfit ("Try the look")',
    keywords: ['outfit', 'look', 'try the look', 'set', 'style'],
    permission: 'products:write',
    steps: [
      'Outfits → New outfit.',
      'Upload one photo with the whole outfit. Each piece is cut out and shown as a card; the AI fills in name, kind, sizes and colour.',
      'Enter the price and stock per size for new pieces, or choose "Use a product from the store" for pieces you already sell.',
      'Pick a name (the AI suggests some) and Save. The outfit appears on the Outfits page and the home page.',
    ],
    link: '/admin/looks',
  },
  {
    id: 'order-status',
    title: 'Order statuses and shipping orders',
    keywords: ['order', 'status', 'ship', 'shipped', 'deliver', 'delivered', 'pending', 'paid', 'fulfil', 'cancel'],
    permission: 'orders:read',
    steps: [
      'Pending: placed, waiting for payment. It becomes Paid only when the payment provider confirms it; nobody can mark it paid by hand. An unpaid order can be cancelled (its stock goes back).',
      'Paid → Shipped → Delivered: change it on the Orders page (or select several orders and use the bulk bar).',
      'A paid order is cancelled with Refund, which sends the money back first.',
      'Filter by status with the tabs; search by order number, email or name.',
    ],
    link: '/admin/orders',
  },
  {
    id: 'refund',
    title: 'Refund an order',
    keywords: ['refund', 'money back', 'return', 'cancel paid'],
    permission: 'orders:refund',
    steps: [
      'Orders → open the order → Refund, and give a reason.',
      'Bakong KHQR has no refund API: first send the money back from your bank app, then choose "Already refunded outside KRAMA" so it is recorded.',
      'A paid order not yet shipped is cancelled and its stock goes back; a shipped or delivered order becomes Refunded.',
      'Only roles with the refund permission (Admin and Super Admin) see the Refund button.',
    ],
    link: '/admin/orders',
  },
  {
    id: 'khqr',
    title: 'How KHQR (Bakong) payments work',
    keywords: ['khqr', 'bakong', 'qr', 'payment', 'pay', 'pending payment', 'i have paid', 'review', 'flagged', 'limit', 'check'],
    permission: 'orders:read',
    steps: [
      'At checkout the customer gets a QR code for the exact amount. It expires after 10 minutes; then the order is cancelled and the stock goes back.',
      'After paying in their bank app, the customer taps "I’ve paid" and the order turns Paid within seconds. KRAMA also checks a few times on its own.',
      'Bakong allows a limited number of checks per day (shown on the Orders page as "Bakong checks today").',
      'A payment marked "needs review" did not match the order (for example a different amount): check your Bakong account before shipping.',
    ],
    link: '/admin/orders',
  },
  {
    id: 'bakong-token',
    title: 'Renew the Bakong token (every 90 days)',
    keywords: ['token', 'renew', 'expired', 'bakong token', '401', 'api'],
    permission: 'settings:manage',
    steps: [
      'Bakong tokens expire every 90 days (NBC emails a reminder 3 days before).',
      'Renew it at https://api-bakong.nbc.gov.kh (Register → Renew) with the registration email.',
      'Put the new token in BAKONG_API_TOKEN in apps/api/.env on the server and restart the API.',
      'Until then, payments made can’t be confirmed automatically.',
    ],
    link: '/admin/orders',
  },
  {
    id: 'customers-roles',
    title: 'Customers, staff and roles',
    keywords: ['customer', 'user', 'role', 'staff', 'admin', 'permission', 'access', 'account'],
    permission: 'users:read',
    steps: [
      'Customers lists every account; open one to see its orders.',
      'Staff: products (read), stock and orders. Admin: also revenue, product editing, refunds, customers, settings and the audit log. Super Admin: also changes roles.',
      'Only a Super Admin can change someone’s role.',
    ],
    link: '/admin/customers',
  },
  {
    id: 'two-factor',
    title: 'Two-factor sign-in (2FA)',
    keywords: ['2fa', 'two factor', 'authenticator', 'security', 'code', 'locked'],
    steps: [
      'Account → Security → set up two-factor with an authenticator app (Google Authenticator, Microsoft Authenticator…).',
      'Scan the QR code, type the 6-digit code, and keep the backup codes somewhere safe.',
      'A Super Admin must have it on to use the back office.',
    ],
    link: '/account/security',
  },
  {
    id: 'audit',
    title: 'Audit log (who changed what)',
    keywords: ['audit', 'log', 'history', 'who changed', 'activity'],
    permission: 'audit:view',
    steps: ['Audit log lists sign-ins, product, stock, order, refund, payment and role changes, with who did it and when.', 'Filter by action or search.'],
    link: '/admin/audit',
  },
  {
    id: 'dashboard',
    title: 'Reading the dashboard',
    keywords: ['dashboard', 'revenue', 'sales', 'report', 'chart', 'kpi'],
    steps: [
      'Pick 7 days, 30 days, 90 days or 12 months; every figure is compared with the period before.',
      'Revenue counts paid, shipped and delivered orders only (not pending or cancelled).',
      'Staff without the reports permission see item counts instead of money.',
    ],
    link: '/admin',
  },
  {
    id: 'krama-insights',
    title: 'Krama insights: ratings and unanswered questions',
    keywords: ['krama', 'assistant', 'chatbot', 'insight', 'feedback', 'rating', 'unanswered', 'gap'],
    permission: 'reports:view',
    steps: [
      'Krama insights shows how people rate Krama’s answers and the questions it couldn’t answer, most asked first.',
      'Fix a gap (publish the policy, add the product or size), then mark it fixed.',
      'Store policies Krama may quote (returns, delivery times, support hours, address) are set by your developer in apps/api/src/modules/assistant/store-info.ts.',
    ],
    link: '/admin/assistant',
  },
];

/** The best matching guides for a question (by keyword), limited to what the person may do. */
export function findHelp(topic: string, allowed: (p: Permission) => boolean, limit = 2) {
  const words = topic.toLowerCase();
  const visible = HELP_ARTICLES.filter((a) => !a.permission || allowed(a.permission));
  const scored = visible
    .map((a) => ({ a, score: a.keywords.reduce((n, k) => n + (words.includes(k) ? k.split(' ').length + 1 : 0), 0) + (words.includes(a.id) ? 2 : 0) }))
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map((x) => x.a);
  return scored.length ? { guides: scored.map(({ title, steps, link }) => ({ title, steps, link })) } : { noMatch: true, topics: visible.map((a) => a.title) };
}
