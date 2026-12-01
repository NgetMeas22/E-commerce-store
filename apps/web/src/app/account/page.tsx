'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { api, ApiError } from '@/lib/api';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Reveal } from '@/components/ui/Misc';

const profileSchema = z.object({ name: z.string().trim().min(2, 'Enter your name'), email: z.string().trim().email('Enter a valid email address') });
const passwordSchema = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: z.string().min(8, 'Use at least 8 characters'), confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const profile = useForm<z.infer<typeof profileSchema>>({ resolver: zodResolver(profileSchema), values: { name: user?.name ?? '', email: user?.email ?? '' } });
  const pw = useForm<z.infer<typeof passwordSchema>>({ resolver: zodResolver(passwordSchema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });

  const saveProfile = profile.handleSubmit(async (v) => {
    try {
      const r = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: v });
      setUser(r.user);
      toast.success('Profile updated');
    } catch (e) {
      if (e instanceof ApiError) {
        Object.entries(e.fields).forEach(([k, m]) => profile.setError(k as 'name', { message: m }));
        if (!Object.keys(e.fields).length) profile.setError('email', { message: e.message });
      }
    }
  });

  const savePassword = pw.handleSubmit(async ({ currentPassword, newPassword }) => {
    try {
      await api('/auth/me', { method: 'PATCH', body: { currentPassword, newPassword } });
      pw.reset();
      toast.success('Password changed');
    } catch (e) {
      if (e instanceof ApiError) pw.setError('currentPassword', { message: e.fields.currentPassword ?? e.message });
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
          <div className="sm:col-span-2">
            <Button type="submit" loading={profile.formState.isSubmitting} disabled={!profile.formState.isDirty}>
              Save changes
            </Button>
          </div>
        </form>
      </Reveal>
      <Reveal delay={0.08} className="rounded-[var(--radius-panel)] bg-white/60 p-6 sm:p-8">
        <h2 className="text-xl font-semibold tracking-tight">Password</h2>
        <form onSubmit={savePassword} noValidate className="mt-6 grid gap-3 sm:grid-cols-3">
          <Field label="Current password" type="password" autoComplete="current-password" {...pw.register('currentPassword')} error={pw.formState.errors.currentPassword?.message} />
          <Field label="New password" type="password" autoComplete="new-password" {...pw.register('newPassword')} error={pw.formState.errors.newPassword?.message} />
          <Field label="Confirm new password" type="password" autoComplete="new-password" {...pw.register('confirm')} error={pw.formState.errors.confirm?.message} />
          <div className="sm:col-span-3">
            <Button type="submit" variant="outline" loading={pw.formState.isSubmitting}>
              Change password
            </Button>
          </div>
        </form>
      </Reveal>
    </div>
  );
}
