'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/components/providers/AuthProvider';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { ProductArt } from '@/components/product/ProductArt';
import { cn } from '@/lib/utils';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Use at least 8 characters'),
});
type Values = { name?: string; email: string; password: string };

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { login, register: signUp } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') || '/account';
  const [showPw, setShowPw] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const isLogin = mode === 'login';

  const form = useForm<Values>({
    resolver: zodResolver(isLogin ? loginSchema : registerSchema) as never,
    defaultValues: { name: '', email: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const user = isLogin ? await login(v.email, v.password) : await signUp(v.name!, v.email, v.password);
      toast.success(isLogin ? `Welcome back, ${user.name.split(' ')[0]}` : `Welcome to RAIL, ${user.name.split(' ')[0]}`);
      router.push(user.role === 'ADMIN' && next === '/account' ? '/admin' : next);
    } catch (e) {
      if (e instanceof ApiError) {
        for (const [k, msg] of Object.entries(e.fields)) form.setError(k as keyof Values, { message: msg });
        if (!Object.keys(e.fields).length) setFormError(e.message);
      } else setFormError('Something went wrong. Please try again.');
    }
  });

  const pwToggle = (
    <button type="button" onClick={() => setShowPw((s) => !s)} className="flex h-10 w-10 items-center justify-center rounded-full text-stone hover:bg-black/5" aria-label={showPw ? 'Hide password' : 'Show password'}>
      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </button>
  );

  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-2">
      {/* Showroom panel */}
      <div data-nav-theme="dark" className="relative hidden overflow-hidden bg-stage lg:block">
        <div className="absolute inset-x-0 top-[30%] h-[5px] bg-gradient-to-b from-[#f2f3f5] via-[#9a9ea6] to-[#4a4d53]" />
        {[
          { art: 'shirt', c: '#E2553B', x: '8%', d: 0 },
          { art: 'tee', c: '#A9D8B0', x: '36%', d: 0.1 },
          { art: 'jacket', c: '#2F5BD3', x: '64%', d: 0.2 },
        ].map((g) => (
          <motion.div
            key={g.art}
            className="absolute top-[30%] w-[28%] origin-top drop-shadow-[0_30px_30px_rgba(0,0,0,.5)]"
            style={{ left: g.x }}
            initial={{ y: -60, opacity: 0, rotate: -6 }}
            animate={{ y: 0, opacity: 1, rotate: [6, -4, 2, 0] }}
            transition={{ delay: 0.2 + g.d, duration: 1.6, ease: 'easeOut' }}
          >
            <ProductArt kind={g.art} color={g.c} shadow={false} />
          </motion.div>
        ))}
        <div className="absolute bottom-12 left-12 right-12 text-white">
          <p className="font-serif text-[44px] leading-[1.02]">{isLogin ? 'Welcome back to the rail.' : 'Your wardrobe, saved everywhere.'}</p>
          <p className="mt-3 max-w-sm text-[14px] text-white/55">Your bag and wishlist follow you across devices. Track orders and check out in seconds.</p>
        </div>
      </div>

      {/* Form */}
      <div className="flex items-center justify-center px-5 pb-28 pt-28 sm:px-10">
        <div className="w-full max-w-[420px]">
          <div className="relative mb-8 grid grid-cols-2 rounded-full bg-white/60 p-1" role="tablist">
            {(['login', 'register'] as const).map((m) => (
              <Link
                key={m}
                href={`/${m}${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`}
                role="tab"
                aria-selected={mode === m}
                replace
                className={cn('relative h-10 rounded-full text-center text-[13px] font-medium leading-10', mode === m ? 'text-paper' : 'text-ink/70')}
              >
                {mode === m && <motion.span layoutId="auth-tab" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 450, damping: 36 }} />}
                <span className="relative">{m === 'login' ? 'Sign in' : 'Create account'}</span>
              </Link>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div key={mode} initial={{ opacity: 0, x: isLogin ? -20 : 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: isLogin ? 20 : -20 }} transition={{ duration: 0.3 }}>
              <h1 className="text-[40px] font-semibold leading-none tracking-[-0.045em]">{isLogin ? 'Sign in' : 'Create account'}</h1>
              <p className="mt-2 text-[14px] text-stone">{isLogin ? 'Good to see you again.' : 'It takes less than a minute.'}</p>

              <form onSubmit={onSubmit} noValidate className="mt-8 space-y-3">
                {!isLogin && <Field label="Full name" autoComplete="name" {...form.register('name')} error={errors.name?.message} />}
                <Field label="Email" type="email" autoComplete="email" inputMode="email" {...form.register('email')} error={errors.email?.message} />
                <Field
                  label="Password"
                  type={showPw ? 'text' : 'password'}
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                  {...form.register('password')}
                  error={errors.password?.message}
                  hint={!isLogin ? 'At least 8 characters' : undefined}
                  trailing={pwToggle}
                />
                <AnimatePresence>
                  {formError && (
                    <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-[13px] text-danger">
                      {formError}
                    </motion.p>
                  )}
                </AnimatePresence>
                <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
                  {isLogin ? 'Sign in' : 'Create account'}
                </Button>
              </form>

              {isLogin && (
                <div className="mt-6 rounded-2xl border border-dashed border-ink/15 p-4 text-[12px] text-stone">
                  <p className="font-semibold text-ink">Demo accounts</p>
                  <button type="button" className="mt-1 block hover:text-ink" onClick={() => { form.setValue('email', 'demo@rail.shop'); form.setValue('password', 'Demo1234!'); }}>
                    Customer · demo@rail.shop / Demo1234!
                  </button>
                  <button type="button" className="block hover:text-ink" onClick={() => { form.setValue('email', 'admin@rail.shop'); form.setValue('password', 'Admin123!'); }}>
                    Admin · admin@rail.shop / Admin123!
                  </button>
                </div>
              )}
              <p className="mt-6 text-center text-[13px] text-stone">
                Just want to buy something?{' '}
                <Link href="/checkout" className="font-medium text-ink underline underline-offset-2">
                  Check out as a guest
                </Link>
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
