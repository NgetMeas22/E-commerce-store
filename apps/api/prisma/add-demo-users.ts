/**
 * Add the demo accounts (one per role) to an existing database without wiping anything.
 *   npm run db:demo-users
 */
import 'dotenv/config';
import { prisma } from '../src/lib/prisma.js';
import { refuseDemoDataInProduction } from './demo-guard.js';
import { ensureDemoUsers } from './demo-users.js';

refuseDemoDataInProduction('add the demo accounts');
const created = await ensureDemoUsers(prisma);
console.log(created.length ? `Added demo accounts: ${created.join(', ')}` : 'All demo accounts already exist. Nothing changed.');
await prisma.$disconnect();
