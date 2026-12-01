'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { toast } from 'sonner';

export function Footer() {
  const pathname = usePathname();
  const [email, setEmail] = useState('');
  if (pathname.startsWith('/checkout') || pathname.startsWith('/admin')) return null;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast.error('Enter a valid email address');
    toast.success('You’re on the list. See you on the rail.');
    setEmail('');
  };

  return (
    <footer data-nav-theme="dark" className="relative mt-24 overflow-hidden bg-stage pb-28 pt-20 text-white md:pb-10">
      <div className="mx-auto grid max-w-[1440px] gap-12 px-5 sm:px-8 lg:grid-cols-[1.3fr_1fr_1fr_1fr]">
        <div>
          <p className="font-serif text-[34px] leading-[1.05] tracking-[-0.01em]">New drops, quietly. No spam, ever.</p>
          <form onSubmit={onSubmit} className="mt-6 flex max-w-md items-center gap-2 rounded-full bg-white/10 p-1.5 pl-5">
            <label htmlFor="newsletter" className="sr-only">
              Email address
            </label>
            <input
              id="newsletter"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-10 flex-1 bg-transparent text-[14px] outline-none placeholder:text-white/40"
            />
            <button className="flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-medium text-ink transition hover:bg-paper active:scale-95">
              Join <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
        {[
          { title: 'Shop', links: [['All products', '/shop'], ['New arrivals', '/shop?new=true'], ['Sale', '/shop?sale=true'], ['Tops', '/category/tops'], ['Shoes', '/category/shoes']] },
          { title: 'Account', links: [['Sign in', '/login'], ['Orders', '/account/orders'], ['Wishlist', '/wishlist'], ['Bag', '/bag']] },
          { title: 'Help', links: [['Free shipping over $150', '/shop'], ['30-day returns', '/shop'], ['Size guide', '/shop'], ['Contact', '/shop']] },
        ].map((col) => (
          <div key={col.title}>
            <p className="eyebrow text-white/40">{col.title}</p>
            <ul className="mt-4 space-y-2.5">
              {col.links.map(([label, href]) => (
                <li key={label}>
                  <Link href={href} className="text-[14px] text-white/75 transition hover:text-white">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <motion.p
        aria-hidden
        initial={{ y: '40%', opacity: 0 }}
        whileInView={{ y: 0, opacity: 1 }}
        viewport={{ once: true }}
        transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
        className="display pointer-events-none mt-16 select-none text-center text-[min(23vw,320px)] text-white/[0.06]"
      >
        KRAMA
      </motion.p>
      <div className="mx-auto flex max-w-[1440px] flex-col justify-between gap-2 px-5 text-[12px] text-white/40 sm:flex-row sm:px-8">
        <span>© {new Date().getFullYear()} KRAMA. A demo store — no real payments are taken.</span>
        <span>Designed for people who hate boring grids.</span>
      </div>
    </footer>
  );
}
