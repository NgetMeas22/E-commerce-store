import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import './globals.css';
import { Providers } from '@/components/providers/Providers';
import { Navbar } from '@/components/layout/Navbar';
import { MobileDock } from '@/components/layout/MobileDock';
import { MobileMenu } from '@/components/layout/MobileMenu';
import { SearchOverlay } from '@/components/layout/SearchOverlay';
import { Footer } from '@/components/layout/Footer';
import { BrandLoader } from '@/components/layout/BrandLoader';
import { RouteProgress } from '@/components/layout/RouteProgress';
import { BagDrawer } from '@/components/cart/BagDrawer';
import { KramaAssistant } from '@/components/assistant/KramaAssistant';
import { getT } from '@/lib/i18n-server';

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getT();
  return locale === 'km'
    ? {
        title: { default: 'KRAMA — ការទិញទំនិញដែលមិនគួរឱ្យធុញ', template: '%s · KRAMA' },
        description: 'សម្លៀកបំពាក់ ស្បែកជើង កាបូប នាឡិកា និងគ្រឿងតុបតែង — មើលលើធ្នើ សាកក្នុងបន្ទប់សាក។',
      }
    : {
        title: { default: 'KRAMA — Shopping that doesn’t feel like a grid', template: '%s · KRAMA' },
        description: 'Clothes, shoes, bags, watches and accessories — browsed on a rack, tried on in a fitting room.',
      };
}

export const viewport: Viewport = { themeColor: '#f5f2ec', width: 'device-width', initialScale: 1 };

// Runs before paint: skip the intro loader for returning visitors in this session.
const introScript = `try{if(sessionStorage.getItem('krama.intro'))document.documentElement.classList.add('intro-seen')}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Set by src/proxy.ts. The CSP only runs inline scripts that carry this request's nonce.
  const requestHeaders = await headers();
  const nonce = requestHeaders.get('x-nonce') ?? undefined;
  const { locale, t } = await getT();
  return (
    <html lang={locale === 'km' ? 'km' : 'en'} className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: introScript }} />
      </head>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-paper">
          {t('skipToContent')}
        </a>
        <Providers>
          {/* useSearchParams inside: its own Suspense boundary keeps the rest of the page server-rendered */}
          <Suspense fallback={null}>
            <RouteProgress />
          </Suspense>
          <BrandLoader />
          <Navbar />
          <main id="main">{children}</main>
          <Footer />
          <MobileDock />
          <MobileMenu />
          <SearchOverlay />
          <BagDrawer />
          <KramaAssistant />
        </Providers>
      </body>
    </html>
  );
}
