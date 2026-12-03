'use client';

import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { api, ApiError } from '@/lib/api';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Reveal } from '@/components/ui/Misc';
import { Avatar } from '@/components/account/Avatar';
import { uploadFiles } from '@/lib/api';

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name'),
  email: z.string().trim().email('Enter a valid email address'),
  currentPassword: z.string().optional(),
});
type Values = z.infer<typeof profileSchema>;

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const profile = useForm<Values>({ resolver: zodResolver(profileSchema), values: { name: user?.name ?? '', email: user?.email ?? '', currentPassword: '' } });
  const emailChanging = !!user && profile.watch('email').trim().toLowerCase() !== user.email;
  const uploadAvatar = async (file: File | undefined) => {
    if (!file || !user) return;
    if (!file.type.startsWith('image/')) return toast.error('Please choose an image file');
    try {
      const r = await uploadFiles<{ user: User }>('/auth/me/avatar', [file], 'file');
      setUser(r.user);
      toast.success('Profile photo updated');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not upload profile photo');
    }
  };

  const saveProfile = profile.handleSubmit(async (v) => {
    try {
      const r = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: { name: v.name, email: v.email, currentPassword: emailChanging ? v.currentPassword : undefined } });
      setUser(r.user);
      toast.success(emailChanging ? `Saved. We sent a confirmation link to ${r.user.email}` : 'Profile updated');
    } catch (e) {
      if (e instanceof ApiError) {
        Object.entries(e.fields).forEach(([k, m]) => profile.setError(k as keyof Values, { message: m }));
        if (!Object.keys(e.fields).length) profile.setError('email', { message: e.message });
      }
    }
  });

  return (
    <div className="space-y-6">
      <Reveal className="rounded-[var(--radius-panel)] bg-white/60 p-6 sm:p-8">
        <h2 className="text-xl font-semibold tracking-tight">Profile</h2>
        <p className="mt-1 text-[14px] text-stone">Member since {user ? new Date(user.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : ''}</p>
        <div className="mt-5 flex items-center gap-4">
          <Avatar name={user?.name ?? ''} url={user?.avatarUrl} className="h-16 w-16 text-lg ring-4 ring-paper" />
          <label className="cursor-pointer rounded-full border border-ink/15 bg-white/70 px-4 py-2 text-[13px] font-medium transition hover:-translate-y-0.5 hover:bg-white">
            Change photo
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" onChange={(e) => uploadAvatar(e.target.files?.[0])} />
          </label>
          <p className="text-[12px] text-stone">JPG, PNG, WebP or AVIF · max 12 MB</p>
        </div>
        <form onSubmit={saveProfile} noValidate className="mt-6 grid gap-3 sm:grid-cols-2">
          <Field label="Full name" autoComplete="name" {...profile.register('name')} error={profile.formState.errors.name?.message} />
          <Field label="Email" type="email" autoComplete="email" {...profile.register('email')} error={profile.formState.errors.email?.message} />
          <AnimatePresence initial={false}>
            {emailChanging && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden sm:col-span-2">
                <Field
                  label="Current password (needed to change your email)"
                  type="password"
                  autoComplete="current-password"
                  {...profile.register('currentPassword')}
                  error={profile.formState.errors.currentPassword?.message}
                />
              </motion.div>
            )}
          </AnimatePresence>
          <div className="sm:col-span-2">
            <Button type="submit" loading={profile.formState.isSubmitting} disabled={!profile.formState.isDirty}>
              Save changes
            </Button>
          </div>
        </form>
      </Reveal>
      <Reveal delay={0.08} className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-panel)] bg-white/60 p-6 sm:p-8">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Password & security</h2>
          <p className="mt-1 text-[14px] text-stone">Change your password, see where you’re signed in, and set up two-factor authentication.</p>
        </div>
        <Link href="/account/security" className="h-11 rounded-full border border-ink/15 px-5 text-sm font-medium leading-[2.75rem] hover:border-ink/40 hover:bg-white/60">
          Open security settings
        </Link>
      </Reveal>
    </div>
  );
}
