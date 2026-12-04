'use client';

import { Button } from './Button';
import { Modal } from './Overlay';
import { useT } from '@/components/providers/LocaleProvider';

/** "Are you sure?" dialog for actions that sign out, delete or change something important. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  tone = 'primary',
  loading,
  onConfirm,
  onClose,
  icon,
  children,
}: {
  open: boolean;
  title: string;
  body?: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  icon?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const t = useT();
  return (
    <Modal open={open} onClose={onClose} label={title} className="max-w-md p-7">
      {icon && <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-paper">{icon}</span>}
      <h3 className="text-xl font-semibold tracking-tight">{title}</h3>
      {body && <p className="mt-2 text-[14px] text-stone">{body}</p>}
      {children}
      <div className="mt-6 flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button variant={tone} className="flex-1" onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
