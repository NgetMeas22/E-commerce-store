'use server';

import { updateTag } from 'next/cache';
import { getSessionUser } from '@/lib/session';
import { CATALOG_TAG } from '@/lib/server-api';
import { can } from '@/lib/types';

/**
 * Called by the back office after it changes products, photos or stock. Expires the storefront's cached
 * catalogue at once, so a deleted or edited product doesn't linger on the shop (or fail at "Add to bag").
 * Only staff who can change the catalogue may trigger it.
 */
export async function refreshCatalog() {
  const user = await getSessionUser();
  if (!user || !(can(user, 'products:write') || can(user, 'inventory:write'))) return { ok: false };
  updateTag(CATALOG_TAG);
  return { ok: true };
}
