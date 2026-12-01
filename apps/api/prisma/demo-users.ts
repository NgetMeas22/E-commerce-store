import bcrypt from 'bcryptjs';
import type { PrismaClient, Role } from '../src/lib/prisma.js';

/** One account per role. Documented in the README; the sign-in page has one-click buttons for them. */
export const DEMO_USERS: { email: string; name: string; role: Role; password: string }[] = [
  { email: 'superadmin@krama.shop', name: 'Krama Owner', role: 'SUPER_ADMIN', password: 'Owner1234!' },
  { email: 'admin@krama.shop', name: 'Krama Admin', role: 'ADMIN', password: 'Admin123!' },
  { email: 'staff@krama.shop', name: 'Sok Dara', role: 'STAFF', password: 'Staff1234!' },
  { email: 'demo@krama.shop', name: 'Alex Morgan', role: 'CUSTOMER', password: 'Demo1234!' },
];

export const DEMO_EMAILS = DEMO_USERS.map((u) => u.email);

/** Create any demo account that doesn't exist yet. Never changes or deletes existing accounts. */
export async function ensureDemoUsers(prisma: PrismaClient) {
  const cost = process.env.NODE_ENV === 'test' ? 4 : 12;
  const created: string[] = [];
  for (const u of DEMO_USERS) {
    if (await prisma.user.findUnique({ where: { email: u.email } })) continue;
    await prisma.user.create({
      data: { email: u.email, name: u.name, role: u.role, passwordHash: await bcrypt.hash(u.password, cost), emailVerifiedAt: new Date(), passwordChangedAt: new Date() },
    });
    created.push(`${u.email} (${u.role})`);
  }
  return created;
}
