/**
 * Create the store owner's account (SUPER_ADMIN), or promote an existing account to it. Safe on a live database:
 * it never deletes or changes anything else.
 *   npm run admin:create -- --email owner@example.com --name "Owner Name"
 * A new account gets the password in ADMIN_PASSWORD, or a random one that is printed once. An existing account keeps
 * its password and only gets the role. Either way, two-factor sign-in must be set up at the first sign-in.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import { z } from 'zod';
import { audit } from '../src/lib/audit.js';
import { hashPassword, passwordProblem } from '../src/lib/auth.js';
import { prisma } from '../src/lib/prisma.js';

const USAGE = 'Usage: npm run admin:create -- --email owner@example.com --name "Owner Name"';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

const parsedEmail = z.string().trim().toLowerCase().email().max(160).safeParse(arg('email') ?? '');
if (!parsedEmail.success) fail(`Give the owner's email with --email.\n${USAGE}`);
const email = parsedEmail.data;
const name = (arg('name') ?? '').trim();

try {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing?.role === 'SUPER_ADMIN') {
    console.log(`${email} is already a super admin. Nothing changed.`);
  } else if (existing) {
    await prisma.user.update({ where: { id: existing.id }, data: { role: 'SUPER_ADMIN' } });
    await audit(null, {
      action: 'user.role_changed',
      summary: `${email}: ${existing.role} → SUPER_ADMIN (admin:create command)`,
      entityType: 'User',
      entityId: existing.id,
      metadata: { from: existing.role, to: 'SUPER_ADMIN', via: 'admin:create' },
      actor: null,
    });
    console.log(`${email} is now a super admin. Their password is unchanged; they must set up two-factor at the next sign-in.`);
  } else {
    if (name.length < 2 || name.length > 80) fail(`Give the owner's name (2–80 characters) with --name.\n${USAGE}`);
    const given = process.env.ADMIN_PASSWORD;
    if (given) {
      const problem = passwordProblem(given, { email, name });
      if (problem) fail(`ADMIN_PASSWORD is not accepted: ${problem}.`);
    }
    const password = given || crypto.randomBytes(18).toString('base64url');
    const user = await prisma.user.create({
      data: { email, name, role: 'SUPER_ADMIN', passwordHash: await hashPassword(password), emailVerifiedAt: new Date(), passwordChangedAt: new Date() },
    });
    await audit(null, {
      action: 'auth.register',
      summary: `${email} created as super admin (admin:create command)`,
      entityType: 'User',
      entityId: user.id,
      actor: null,
    });
    console.log(`Created super admin ${email}. Two-factor setup is required at the first sign-in.`);
    if (!given) console.log(`Temporary password (shown only now): ${password}\nSign in, then change it in Account → Security.`);
  }
} finally {
  await prisma.$disconnect();
}
