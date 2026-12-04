'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import type { Role, User } from '@/lib/types';
import type { TranslationKey } from '@/lib/i18n';
import { useT } from '@/components/providers/LocaleProvider';
import { ConfirmDialog, roleLabel } from './AdminKit';

const ROLES: Role[] = ['CUSTOMER', 'STAFF', 'ADMIN', 'SUPER_ADMIN'];
const WHAT: Record<Role, TranslationKey> = {
  CUSTOMER: 'admin.role.about.CUSTOMER',
  STAFF: 'admin.role.about.STAFF',
  ADMIN: 'admin.role.about.ADMIN',
  SUPER_ADMIN: 'admin.role.about.SUPER_ADMIN',
};

/** Role picker for super admins. The API refuses to demote the last super admin. */
export function RoleControl({ userId, role, onChanged }: { userId: string; role: Role; onChanged: (user: User) => void }) {
  const t = useT();
  const [next, setNext] = useState<Role | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (!next) return;
    setBusy(true);
    try {
      const r = await api<{ user: User }>(`/admin/users/${userId}/role`, { method: 'PATCH', body: { role: next } });
      onChanged(r.user);
      toast.success(t('admin.role.changed', { role: roleLabel(t, next) }));
      setNext(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <select
        aria-label={t('admin.role.label')}
        value={role}
        onChange={(e) => setNext(e.target.value as Role)}
        className="h-10 max-w-full cursor-pointer rounded-full border border-ink/10 bg-white pl-4 pr-8 text-[13px] font-medium outline-none focus:ring-2 focus:ring-ink/15"
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {roleLabel(t, r)}
          </option>
        ))}
      </select>
      <ConfirmDialog
        open={!!next && next !== role}
        title={next ? t('admin.role.confirmTitle', { role: roleLabel(t, next).toLowerCase() }) : ''}
        body={next ? t(WHAT[next]) : undefined}
        confirmLabel={t('admin.role.change')}
        tone={next === 'SUPER_ADMIN' || role === 'SUPER_ADMIN' ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={confirm}
        onClose={() => setNext(null)}
      />
    </>
  );
}
