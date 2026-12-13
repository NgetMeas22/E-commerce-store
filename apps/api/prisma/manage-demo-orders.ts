/**
 * Add a year of demo sales history (for the dashboard), or remove it again.
 *   npm run db:demo-orders              add (skipped if already present)
 *   npm run db:demo-orders -- --remove  delete every demo order and demo customer
 * Demo data is identified by emails ending in @demo.krama.shop; nothing else is touched.
 */
import 'dotenv/config';
import { prisma } from '../src/lib/prisma.js';
import { refuseDemoDataInProduction } from './demo-guard.js';
import { addDemoOrders, DEMO_DOMAIN, removeDemoOrders } from './demo-orders.js';

if (process.argv.includes('--remove')) {
  const r = await removeDemoOrders(prisma);
  console.log(`Removed ${r.orders} demo orders and ${r.customers} demo customers.`);
} else if (await prisma.user.count({ where: { email: { endsWith: DEMO_DOMAIN } } })) {
  console.log('Demo sales history is already there. Run with -- --remove first to regenerate it.');
} else {
  refuseDemoDataInProduction('add demo sales history');
  const r = await addDemoOrders(prisma);
  console.log(`Added ${r.orders} demo orders from ${r.customers} demo customers over the last 12 months.`);
}
await prisma.$disconnect();
