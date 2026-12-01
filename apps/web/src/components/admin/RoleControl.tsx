'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { ROLE_LABEL, type Role, type User } from '@/lib/types';
import { ConfirmDialog } from './AdminKit';

const ROLES: Role[] = ['CUSTOMER', 'STAFF', 'ADMIN', 'SUPER_ADMIN'];
const WHAT: Record<Role, string> = {
  CUSTOMER: 'Shops and manages their own account. No back-office access.',
  STAFF: 'Handles orders and stock. Can’t change prices, products, users or roles.',
  ADMIN: 'Runs the store: products, prices, orders, customers and the audit log. Can’t change roles.',
  SUPER_ADMIN: 'Everything, including changing roles. Must use two-factor authentication.',
};

/** Role picker for super admins. The API refuses to demote the last super admin. */
export function RoleControl({ userId, role, onChanged }: { userId: string; role: Role; onChanged: (user: User) => void }) {
  const [next, setNext] = useState<Role | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (!next) return;
    setBusy(true);
    try {
      const r = await api<{ user: User }>(`/admin/users/${userId}/role`, { method: 'PATCH', body: { role: next } });
      onChanged(r.user);
      toast.success(`Role changed to ${ROLE_LABEL[next]}`);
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
        aria-label="Role"
        value={role}
        onChange={(e) => setNext(e.target.value as Role)}
        className="h-10 cursor-pointer rounded-full border border-ink/10 bg-white pl-4 pr-8 text-[13px] font-medium outline-none focus:ring-2 focus:ring-ink/15"
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      <ConfirmDialog
        open={!!next && next !== role}
        title={next ? `Make this person ${ROLE_LABEL[next].toLowerCase()}?` : ''}
        body={next ? WHAT[next] : undefined}
        confirmLabel="Change role"
        tone={next === 'SUPER_ADMIN' || role === 'SUPER_ADMIN' ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={confirm}
        onClose={() => setNext(null)}
      />
    </>
  );
}
