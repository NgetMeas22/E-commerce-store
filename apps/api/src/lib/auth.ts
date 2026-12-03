import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { ROLE_PERMISSIONS, TWO_FACTOR_REQUIRED } from './permissions.js';
import type { Role } from './prisma.js';

/* ---------- Password hashing ---------- */

export const hashPassword = (password: string) => bcrypt.hash(password, config.auth.bcryptCost);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);
/** Hashes made with a lower cost (older accounts) are upgraded on the next successful sign-in. */
export const needsRehash = (hash: string) => bcrypt.getRounds(hash) < config.auth.bcryptCost;

let dummyHash: string | null = null;
/** Compare against a throwaway hash so "no such user" takes as long as "wrong password". */
export async function burnPasswordCheck(password: string) {
  dummyHash ??= await bcrypt.hash('not-a-real-password', config.auth.bcryptCost);
  await bcrypt.compare(password, dummyHash);
}

/* ---------- Password policy ---------- */

export const PASSWORD_MIN = 10;

/** Frequently breached passwords of 10+ characters (shorter ones already fail the length rule). */
const COMMON = new Set([
  '1234567890', '0987654321', '12345678910', '123456789a', 'a123456789', '1234567890a', '1q2w3e4r5t', '1q2w3e4r5t6y',
  '1qaz2wsx3edc', 'qazwsxedcrfv', 'qwertyuiop', 'qwertyuiop1', 'qwerty1234', 'qwerty12345', 'qwerty123456', 'asdfghjkl1',
  'asdfghjkl;', 'zxcvbnm123', 'zaq12wsxcde', 'password12', 'password123', 'password1234', 'password!1', 'passw0rd12',
  'passw0rd123', 'p@ssw0rd12', 'p@ssword123', 'iloveyou12', 'iloveyou123', 'iloveyou1234', 'princess12', 'princess123',
  'sunshine12', 'sunshine123', 'football12', 'football123', 'baseball12', 'baseball123', 'basketball', 'basketball1',
  'superman12', 'superman123', 'batman1234', 'starwars12', 'starwars123', 'welcome123', 'welcome1234', 'letmein123',
  'letmein1234', 'admin12345', 'admin123456', 'administrator', 'administrator1', 'changeme12', 'changeme123',
  'computer12', 'computer123', 'internet12', 'monkey1234', 'dragon1234', 'shadow1234', 'master1234', 'michael123',
  'jennifer12', 'chocolate1', 'chocolate12', 'butterfly1', 'butterfly12', 'football1!', 'trustno1234', 'whatever12',
  'freedom123', 'pokemon123', 'liverpool1', 'liverpool12', 'chelsea123', 'arsenal123', 'manchester', 'manchester1',
  'cambodia123', 'phnompenh1', 'phnompenh123', 'khmer12345', 'angkor1234', 'angkorwat1', 'iloveyou!!', 'qwerty!@#$',
  '!qaz2wsx3edc', '1qaz@wsx3edc', 'aa12345678', 'abc1234567', 'abcd123456', 'abcdefghij', 'abcdefg123', 'aaaaaaaaaa',
  '1111111111', '0000000000', '1212121212', '9876543210', '123123123123', 'qweasdzxc123', 'krama12345', 'kramashop1',
]);

const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '0123456789', 'qwertyuiopasdfghjklzxcvbnm', '1qaz2wsx3edc4rfv5tgb6yhn'];

/** True when the whole password is one character repeated, or a run along the alphabet, digits or keyboard. */
function isTrivialPattern(pw: string) {
  const p = pw.toLowerCase();
  if (/^(.)\1+$/.test(p) || /^(.{1,3})\1{3,}$/.test(p)) return true;
  return SEQUENCES.some((seq) => seq.includes(p) || [...seq].reverse().join('').includes(p));
}

/** Returns why a new password is unacceptable, or null if it's fine. Applied on register, reset and change. */
export function passwordProblem(password: string, context: { email?: string; name?: string } = {}): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters`;
  if (password.length > 128) return 'Use 128 characters or fewer';
  const lower = password.toLowerCase();
  const stripped = lower.replace(/[^a-z0-9]/g, '');
  if (COMMON.has(lower) || COMMON.has(stripped) || /^(password|passw0rd|qwerty|letmein|welcome|iloveyou|admin)[\d!@#$%^&*.]*$/.test(lower)) {
    return 'This password is too common. Choose something harder to guess';
  }
  if (isTrivialPattern(password)) return 'Avoid repeated or sequential characters';
  const local = context.email?.split('@')[0]?.toLowerCase();
  const nameParts = (context.name ?? '').toLowerCase().split(/\s+/).filter((n) => n.length >= 4);
  if ((local && local.length >= 4 && lower.includes(local)) || nameParts.some((n) => lower.includes(n))) {
    return 'Don’t use your name or email in your password';
  }
  return null;
}

/* ---------- Public user shape ---------- */

type UserForClient = {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  role: Role;
  createdAt: Date;
  emailVerifiedAt: Date | null;
  twoFactorEnabledAt: Date | null;
};

export function publicUser(u: UserForClient) {
  const twoFactorRequired = TWO_FACTOR_REQUIRED.includes(u.role);
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    avatarUrl: u.avatarUrl,
    role: u.role,
    createdAt: u.createdAt,
    emailVerified: !!u.emailVerifiedAt,
    twoFactorEnabled: !!u.twoFactorEnabledAt,
    twoFactorRequired,
    /** A super admin without two-factor can use their account but not the back office until they set it up. */
    twoFactorSetupRequired: twoFactorRequired && !u.twoFactorEnabledAt,
    permissions: ROLE_PERMISSIONS[u.role],
  };
}
