import type { Metadata } from 'next';
import { Checkout } from '@/components/checkout/Checkout';
import { getT } from '@/lib/i18n-server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t('cart.checkout') };
}

export default function CheckoutPage() {
  return <Checkout />;
}
