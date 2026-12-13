import type { Request } from 'express';
import { prisma, type Prisma, type Role } from './prisma.js';
import { logger } from './logger.js';

/** Known actions (used for the admin filter). */
export const AUDIT_ACTIONS = [
  'auth.register',
  'auth.login',
  'auth.login_failed',
  'auth.locked',
  'auth.logout',
  'auth.logout_all',
  'auth.session_revoked',
  'auth.refresh_reuse',
  'auth.password_changed',
  'auth.password_reset_requested',
  'auth.password_reset',
  'auth.email_verified',
  'auth.2fa_enabled',
  'auth.2fa_disabled',
  'auth.backup_codes_regenerated',
  'auth.login_code_sent',
  'auth.google_linked',
  'auth.email_claimed',
  'user.role_changed',
  'product.created',
  'product.updated',
  'product.price_changed',
  'product.deleted',
  'product.bulk',
  'look.created',
  'look.updated',
  'look.reordered',
  'look.deleted',
  'inventory.stock_changed',
  'order.status_changed',
  'order.cancelled_by_customer',
  'order.refunded',
  'payment.succeeded',
  'payment.failed',
  'payment.expired',
  'payment.cancelled',
  'payment.review_needed',
  'assistant.insights_resolved',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

type Entry = {
  action: AuditAction;
  summary: string;
  entityType?: string;
  entityId?: string;
  metadata?: Prisma.InputJsonValue;
  /** Defaults to the signed-in user. Pass explicitly for events before a session exists (login). */
  actor?: { id: string; email: string; role: Role } | null;
};

/** Record who did what, from where. Never throws: a failed audit write must not fail the action. */
export async function audit(req: Request | null, entry: Entry, tx: Prisma.TransactionClient = prisma) {
  const actor = entry.actor === undefined ? req?.auth?.user : entry.actor;
  try {
    await tx.auditLog.create({
      data: {
        action: entry.action,
        summary: entry.summary.slice(0, 500),
        entityType: entry.entityType,
        entityId: entry.entityId,
        metadata: entry.metadata,
        actorId: actor?.id,
        actorEmail: actor?.email,
        actorRole: actor?.role,
        ip: req?.ip ?? null,
        userAgent: req?.get('user-agent')?.slice(0, 400) ?? null,
        requestId: req ? String(req.id) : null,
      },
    });
  } catch (err) {
    logger.error({ err, action: entry.action }, 'Audit write failed');
  }
}
