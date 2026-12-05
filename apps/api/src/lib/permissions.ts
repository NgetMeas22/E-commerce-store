import type { Role } from './prisma.js';

/**
 * What each role may do. Routes check permissions (never roles) via requirePermission(),
 * so changing what a role can do happens here and nowhere else.
 */
export const PERMISSIONS = [
  'admin:access', // enter the back office
  'reports:view', // revenue and sales figures
  'products:read',
  'products:write', // create/edit products incl. prices, photos, categories, AI drafts
  'inventory:write', // change stock levels
  'orders:read',
  'orders:manage', // change order status
  'orders:refund', // send money back (full refunds)
  'users:read',
  'users:manage',
  'roles:manage', // change anyone's role
  'settings:manage',
  'audit:view',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const STAFF: Permission[] = ['admin:access', 'products:read', 'inventory:write', 'orders:read', 'orders:manage'];
const ADMIN: Permission[] = [...STAFF, 'reports:view', 'products:write', 'orders:refund', 'users:read', 'users:manage', 'settings:manage', 'audit:view'];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  CUSTOMER: [],
  STAFF,
  ADMIN,
  SUPER_ADMIN: [...ADMIN, 'roles:manage'],
};

export const can = (role: Role, permission: Permission) => ROLE_PERMISSIONS[role].includes(permission);

/** Roles that must have two-factor enabled before using the back office. */
export const TWO_FACTOR_REQUIRED: readonly Role[] = ['SUPER_ADMIN'];
