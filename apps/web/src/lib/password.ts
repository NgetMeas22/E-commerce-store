import { translator, type Translate, type TranslationKey } from './i18n';

/**
 * Client-side password guidance. The API enforces the real policy (apps/api/src/lib/auth.ts);
 * this mirrors its rules so people see problems while typing, and adds a strength score.
 *
 * Messages come from `lib/messages/account.ts`. Pass `t` (from `useT()`) to get them in the visitor's
 * language; without it they are English, as before.
 */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

const COMMON_STARTS = /^(password|passw0rd|p@ssw0rd|qwerty|letmein|welcome|iloveyou|admin|abc123|krama)/i;
const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '0123456789', 'qwertyuiopasdfghjklzxcvbnm', '1qaz2wsx3edc4rfv5tgb6yhn'];
const english = translator('en');

/** The rule a password breaks, as a translation key, or null if it passes. */
export function passwordProblemKey(pw: string, ctx: { email?: string; name?: string } = {}): TranslationKey | null {
  if (!pw) return null;
  if (pw.length < PASSWORD_MIN) return 'account.pwMin';
  if (pw.length > PASSWORD_MAX) return 'account.pwMax';
  const lower = pw.toLowerCase();
  if (COMMON_STARTS.test(lower) && /^[a-z@0]+[\d!@#$%^&*.]*$/.test(lower)) return 'account.pwCommon';
  if (/^(.)\1+$/.test(lower) || /^(.{1,3})\1{3,}$/.test(lower) || SEQUENCES.some((s) => s.includes(lower) || [...s].reverse().join('').includes(lower))) {
    return 'account.pwSequence';
  }
  const local = ctx.email?.split('@')[0]?.toLowerCase();
  const names = (ctx.name ?? '').toLowerCase().split(/\s+/).filter((n) => n.length >= 4);
  if ((local && local.length >= 4 && lower.includes(local)) || names.some((n) => lower.includes(n))) return 'account.pwPersonal';
  return null;
}

export function passwordProblem(pw: string, ctx: { email?: string; name?: string } = {}, t: Translate = english): string | null {
  const key = passwordProblemKey(pw, ctx);
  return key ? t(key, { min: PASSWORD_MIN, max: PASSWORD_MAX }) : null;
}

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: string; problem: string | null };

const LABELS: TranslationKey[] = ['account.pwTooWeak', 'account.pwWeak', 'account.pwFair', 'account.pwStrong', 'account.pwVeryStrong'];

export function passwordStrength(pw: string, ctx: { email?: string; name?: string } = {}, t: Translate = english): Strength {
  const problem = passwordProblem(pw, ctx, t);
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter((r) => r.test(pw)).length;
  let score = 0;
  if (pw.length >= PASSWORD_MIN) score++;
  if (pw.length >= 14) score++;
  if (pw.length >= 18 || (pw.length >= 12 && classes >= 3)) score++;
  if (classes >= 3 && pw.length >= 12) score++;
  if (problem) score = Math.min(score, pw.length >= PASSWORD_MIN ? 1 : 0);
  const s = Math.min(4, score) as Strength['score'];
  return { score: s, label: t(LABELS[s]!), problem };
}
