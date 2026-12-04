'use client';

import { useEffect } from 'react';
import { MotionConfig } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react';
import { toast, Toaster } from 'sonner';
import { AuthProvider } from './AuthProvider';
import { BagProvider } from './BagProvider';
import { WishlistProvider } from './WishlistProvider';
import { SmoothScroll } from './SmoothScroll';
import { UIProvider } from './UIProvider';
import { LocaleProvider } from './LocaleProvider';

/** Tell people when the connection drops or comes back (actions would fail silently otherwise). */
function ConnectionAlerts() {
  useEffect(() => {
    const offline = () => toast.warning('You’re offline', { id: 'net', description: 'Changes won’t save until you’re back online.', duration: Infinity });
    const online = () => toast.success('Back online', { id: 'net', duration: 2500 });
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
      <LocaleProvider>
      <AuthProvider>
        <WishlistProvider>
          <BagProvider>
            <UIProvider>
              <SmoothScroll />
              {children}
            </UIProvider>
          </BagProvider>
        </WishlistProvider>
      </AuthProvider>
      </LocaleProvider>
      <ConnectionAlerts />
      <Toaster
        position="bottom-center"
        offset={96}
        mobileOffset={96}
        closeButton
        icons={{
          success: <CheckCircle2 className="h-[18px] w-[18px] text-sage-deep" />,
          error: <XCircle className="h-[18px] w-[18px] text-danger" />,
          warning: <AlertTriangle className="h-[18px] w-[18px] text-amber-600" />,
          info: <Info className="h-[18px] w-[18px] text-ink/60" />,
          loading: <Loader2 className="h-[18px] w-[18px] animate-spin text-ink/60" />,
        }}
        toastOptions={{
          classNames: {
            toast: '!rounded-[22px] !border-white/70 !bg-white/85 !backdrop-blur-xl !shadow-[0_10px_40px_-12px_rgba(30,26,20,.3)] !text-ink !text-[13px] !py-3 !pl-4 !pr-5 !gap-3',
            title: '!font-semibold',
            description: '!text-stone !text-[12px]',
            actionButton: '!rounded-full !bg-ink !text-paper !px-3 !h-8 !text-[12px] !font-medium',
            closeButton: '!border-ink/10 !bg-white !text-ink/60',
          },
        }}
      />
    </MotionConfig>
  );
}
