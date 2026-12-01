export default function Loading() {
  return (
    <div className="mx-auto max-w-[1440px] px-5 pt-32 sm:px-8">
      <div className="skeleton h-12 w-72 rounded-full" />
      <div className="mt-10 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i}>
            <div className="skeleton aspect-[4/5] rounded-[20px]" />
            <div className="skeleton mt-3 h-4 w-2/3 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
