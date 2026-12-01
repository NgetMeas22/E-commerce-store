'use client';

import { MotionConfig } from 'motion/react';
import { Toaster } from 'sonner';
import { AuthProvider } from './AuthProvider';
import { BagProvider } from './BagProvider';
import { WishlistProvider } from './WishlistProvider';
import { SmoothScroll } from './SmoothScroll';
import { UIProvider } from './UIProvider';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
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
      <Toaster
        position="bottom-center"
        offset={96}
        mobileOffset={96}
        toastOptions={{
          className: '!rounded-full !border-white/70 !bg-white/80 !backdrop-blur-xl !shadow-[0_10px_40px_-12px_rgba(30,26,20,.3)] !text-ink !text-[13px] !py-3 !px-5',
        }}
      />
    </MotionConfig>
  );
}
