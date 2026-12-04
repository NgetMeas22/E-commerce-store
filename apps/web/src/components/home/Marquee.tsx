/** Scrolling strip of store promises. Khmer drops the uppercase tracking (it has no capitals and spacing breaks up its clusters). */
export function Marquee({ items }: { items: string[] }) {
  const row = [...items, ...items];
  return (
    <div className="relative overflow-hidden border-y border-ink/5 bg-paper py-4" aria-label={items.join(', ')}>
      <div className="flex w-max animate-[marquee_40s_linear_infinite] gap-10 whitespace-nowrap hover:[animation-play-state:paused]" aria-hidden>
        {row.map((t, i) => (
          <span key={i} className="flex items-center gap-10 text-[13px] font-medium uppercase tracking-[0.14em] text-ink/70 [&:lang(km)]:tracking-normal">
            {t}
            <span className="h-1.5 w-1.5 rounded-full bg-sage" />
          </span>
        ))}
      </div>
    </div>
  );
}
