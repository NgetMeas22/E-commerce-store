'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, SESSION_ENDED } from '@/lib/api';
import type { User } from '@/lib/types';
import { useLocale } from './LocaleProvider';

/** Sign-in either completes, or needs the second factor first. */
export type LoginResult = { user: User } | { twoFactorRequired: true; challenge: string };

type AuthContext = {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  sendEmailOtp: (email: string) => Promise<{ ok: true; expiresInSeconds: number; resendAfterSeconds: number }>;
  verifyEmailOtp: (email: string, code: string) => Promise<LoginResult>;
  verifyTwoFactor: (challenge: string | undefined, proof: { code: string } | { backupCode: string }) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  logoutEverywhere: () => Promise<void>;
  reload: () => Promise<User | null>;
  setUser: (u: User | null) => void;
};

const Ctx = createContext<AuthContext | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const userRef = useRef<User | null>(null);
  userRef.current = user;
  const { t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;

  const reload = useCallback(async () => {
    const r = await api<{ user: User | null }>('/auth/me').catch(() => ({ user: null }));
    setUser(r.user);
    return r.user;
  }, []);

  useEffect(() => {
    reload().finally(() => setReady(true));
    const ended = () => {
      if (userRef.current) {
        toast.warning(tRef.current('sessionEnded'), {
          id: 'session-ended',
          description: tRef.current('sessionEndedBody'),
          action: { label: tRef.current('signIn'), onClick: () => window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`) },
        });
      }
      setUser(null);
    };
    window.addEventListener(SESSION_ENDED, ended);
    return () => window.removeEventListener(SESSION_ENDED, ended);
  }, [reload]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ user?: User; twoFactorRequired?: true; challenge?: string }>('/auth/login', { method: 'POST', body: { email, password } });
    if (r.twoFactorRequired && r.challenge) return { twoFactorRequired: true as const, challenge: r.challenge };
    setUser(r.user!);
    return { user: r.user! };
  }, []);

  const sendEmailOtp = useCallback(async (email: string) => {
    return api<{ ok: true; expiresInSeconds: number; resendAfterSeconds: number }>('/auth/otp/send', {
      method: 'POST',
      body: { email },
    });
  }, []);

  const verifyEmailOtp = useCallback(async (email: string, code: string) => {
    const r = await api<{ user?: User; twoFactorRequired?: true; challenge?: string }>('/auth/otp/verify', {
      method: 'POST',
      body: { email, code },
    });
    if (r.twoFactorRequired && r.challenge) return { twoFactorRequired: true as const, challenge: r.challenge };
    setUser(r.user!);
    return { user: r.user! };
  }, []);

  const verifyTwoFactor = useCallback(async (challenge: string | undefined, proof: { code: string } | { backupCode: string }) => {
    const r = await api<{ user: User }>('/auth/login/2fa', {
      method: 'POST',
      body: { ...(challenge ? { challenge } : {}), ...proof },
    });
    setUser(r.user);
    return r.user;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const r = await api<{ user: User }>('/auth/register', { method: 'POST', body: { name, email, password } });
    setUser(r.user);
    return r.user;
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
  }, []);

  const logoutEverywhere = useCallback(async () => {
    await api('/auth/logout-all', { method: 'POST' });
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, ready, login, sendEmailOtp, verifyEmailOtp, verifyTwoFactor, register, logout, logoutEverywhere, reload, setUser }),
    [user, ready, login, sendEmailOtp, verifyEmailOtp, verifyTwoFactor, register, logout, logoutEverywhere, reload],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
