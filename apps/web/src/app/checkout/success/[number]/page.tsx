import Link from 'next/link';
import { OrderSuccess } from '@/components/checkout/OrderSuccess';

export const metadata = { title: 'Order confirmed' };

type Props = { params: Promise<{ number: string }>; searchParams: Promise<{ token?: string }> };

export default async function SuccessPage({ params, searchParams }: Props) {
  const [{ number }, { token }] = await Promise.all([params, searchParams]);
  return (
    <div className="min-h-[100dvh] pb-24">
      <header className="flex justify-center py-6">
        <Link href="/" className="text-[22px] font-extrabold tracking-[-0.06em]">
          KRAMA<span className="text-sage">.</span>
        </Link>
      </header>
      <div className="pt-6">
        <OrderSuccess number={number} token={token} />
      </div>
    </div>
  );
}
