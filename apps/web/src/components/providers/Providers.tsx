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
import { LocaleProvider, useLocale } from './LocaleProvider';

/** Tell people when the connection drops or comes back (actions would fail silently otherwise). */
function ConnectionAlerts() {
  const { t } = useLocale();
  useEffect(() => {
    const offline = () => toast.warning(t('offline'), { id: 'net', description: t('offlineBody'), duration: Infinity });
    const online = () => toast.success(t('online'), { id: 'net', duration: 2500 });
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, [t]);
  return null;
}

/**
 * One alert style for the whole site: a frosted card with a tinted icon tile and a thin accent bar per type
 * (sage = done, red = problem, amber = warning). Bottom centre on desktop; above the phone dock on phones.
 */
function Alerts() {
  const { t } = useLocale();
  return (
    <Toaster
      position="bottom-center"
      offset={{ bottom: 28 }}
      mobileOffset={{ bottom: 92, left: 12, right: 12 }}
      visibleToasts={3}
      gap={10}
      duration={4500}
      closeButton
      containerAriaLabel={t('notifications')}
      icons={{
        success: <CheckCircle2 className="h-[18px] w-[18px] text-sage-deep" />,
        error: <XCircle className="h-[18px] w-[18px] text-danger" />,
        warning: <AlertTriangle className="h-[18px] w-[18px] text-amber-600" />,
        info: <Info className="h-[18px] w-[18px] text-ink/70" />,
        loading: <Loader2 className="h-[18px] w-[18px] animate-spin text-ink/60" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            'group/toast !items-center !gap-3 !rounded-[22px] !border !border-white/80 !bg-white/95 !py-3.5 !pl-4 !pr-12 !text-[14px] !text-ink !shadow-[0_20px_50px_-18px_rgba(30,26,20,.4),0_2px_6px_-2px_rgba(30,26,20,.08)] !backdrop-blur-xl',
          success: '[&_[data-icon]]:!bg-sage/15',
          error: '[&_[data-icon]]:!bg-danger/10',
          warning: '[&_[data-icon]]:!bg-amber-500/15',
          info: '[&_[data-icon]]:!bg-ink/[0.06]',
          loading: '[&_[data-icon]]:!bg-ink/[0.05]',
          icon: '!m-0 !flex !h-9 !w-9 !shrink-0 !items-center !justify-center !rounded-xl',
          content: '!gap-0.5',
          title: '!font-semibold !leading-snug',
          description: '!text-[12px] !leading-snug !text-stone',
          actionButton: '!h-8 !shrink-0 !rounded-full !bg-ink !px-3 !text-[12px] !font-medium !text-paper transition hover:!bg-black',
          cancelButton: '!h-8 !rounded-full !bg-ink/5 !px-3 !text-[12px] !text-ink',
          closeButton: '!left-auto !right-3 !top-1/2 !h-7 !w-7 !-translate-y-1/2 !translate-x-0 !border-0 !bg-ink/5 !text-ink/60 transition hover:!bg-ink/10 hover:!text-ink',
        },
      }}
    />
  );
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
        <ConnectionAlerts />
        <Alerts />
      </LocaleProvider>
    </MotionConfig>
  );
}
