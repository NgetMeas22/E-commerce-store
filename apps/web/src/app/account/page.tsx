'use client';

import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLocale } from '@/components/providers/LocaleProvider';
import { api, ApiError, uploadFiles } from '@/lib/api';
import { messages, type TranslationKey } from '@/lib/i18n';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Reveal } from '@/components/ui/Misc';
import { Avatar } from '@/components/account/Avatar';

// Messages are translation keys, turned into text when shown (API errors arrive as ready-made text).
const profileSchema = z.object({
  name: z.string().trim().min(2, 'account.errName'),
  email: z.string().trim().email('account.errEmail'),
  currentPassword: z.string().optional(),
});
type Values = z.infer<typeof profileSchema>;

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const { t, locale } = useLocale();
  const fieldError = (m?: string) => (m && m in messages.en ? t(m as TranslationKey) : m);
  const profile = useForm<Values>({ resolver: zodResolver(profileSchema), values: { name: user?.name ?? '', email: user?.email ?? '', currentPassword: '' } });
  const emailChanging = !!user && profile.watch('email').trim().toLowerCase() !== user.email;
  const uploadAvatar = async (file: File | undefined) => {
    if (!file || !user) return;
    if (!file.type.startsWith('image/')) return toast.error(t('account.chooseImage'));
    try {
      const r = await uploadFiles<{ user: User }>('/auth/me/avatar', [file], 'file');
      setUser(r.user);
      toast.success(t('account.photoUpdated'));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('account.photoFailed'));
    }
  };

  const saveProfile = profile.handleSubmit(async (v) => {
    try {
      const r = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: { name: v.name, email: v.email, currentPassword: emailChanging ? v.currentPassword : undefined } });
      setUser(r.user);
      toast.success(emailChanging ? t('account.savedEmailSent', { email: r.user.email }) : t('account.profileUpdated'));
    } catch (e) {
      if (e instanceof ApiError) {
        Object.entries(e.fields).forEach(([k, m]) => profile.setError(k as keyof Values, { message: m }));
        if (!Object.keys(e.fields).length) profile.setError('email', { message: e.message });
      }
    }
  });

  const since = user ? new Date(user.createdAt).toLocaleDateString(locale === 'km' ? 'km-KH' : 'en-US', { month: 'long', year: 'numeric' }) : '';
  const errors = profile.formState.errors;

  return (
    <div className="space-y-6">
      <Reveal className="rounded-[var(--radius-panel)] bg-white/60 p-5 sm:p-8">
        <h2 className="text-xl font-semibold tracking-tight">{t('account.profile')}</h2>
        <p className="mt-1 text-[14px] text-stone">{user ? t('account.memberSince', { date: since }) : ''}</p>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <Avatar name={user?.name ?? ''} url={user?.avatarUrl} className="h-16 w-16 text-lg ring-4 ring-paper" />
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            <label className="inline-flex min-h-10 cursor-pointer items-center rounded-full border border-ink/15 bg-white/70 px-4 text-[13px] font-medium transition hover:-translate-y-0.5 hover:bg-white focus-within:ring-2 focus-within:ring-ink/20">
              {t('account.changePhoto')}
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" onChange={(e) => uploadAvatar(e.target.files?.[0])} />
            </label>
            <p className="text-[12px] text-stone">{t('account.photoHint')}</p>
          </div>
        </div>
        <form onSubmit={saveProfile} noValidate className="mt-6 grid gap-3 sm:grid-cols-2">
          <Field label={t('account.fullName')} autoComplete="name" {...profile.register('name')} error={fieldError(errors.name?.message)} />
          <Field label={t('account.email')} type="email" autoComplete="email" {...profile.register('email')} error={fieldError(errors.email?.message)} />
          <AnimatePresence initial={false}>
            {emailChanging && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden sm:col-span-2">
                <Field
                  label={t('account.currentPasswordForEmail')}
                  type="password"
                  autoComplete="current-password"
                  {...profile.register('currentPassword')}
                  error={fieldError(errors.currentPassword?.message)}
                />
              </motion.div>
            )}
          </AnimatePresence>
          <div className="sm:col-span-2">
            <Button type="submit" loading={profile.formState.isSubmitting} disabled={!profile.formState.isDirty} className="w-full sm:w-auto">
              {t('saveChanges')}
            </Button>
          </div>
        </form>
      </Reveal>
      <Reveal delay={0.08} className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-panel)] bg-white/60 p-5 sm:p-8">
        <div className="min-w-0 basis-72 flex-1">
          <h2 className="text-xl font-semibold tracking-tight">{t('account.passwordSecurity')}</h2>
          <p className="mt-1 text-[14px] text-stone">{t('account.passwordSecurityBody')}</p>
        </div>
        <Link
          href="/account/security"
          className="group inline-flex min-h-11 items-center gap-1.5 rounded-full border border-ink/15 px-5 py-2 text-sm font-medium transition hover:border-ink/40 hover:bg-white/60"
        >
          {t('account.openSecurity')}
          <ChevronRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
        </Link>
      </Reveal>
    </div>
  );
}
