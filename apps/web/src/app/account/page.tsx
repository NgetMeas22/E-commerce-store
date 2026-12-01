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
