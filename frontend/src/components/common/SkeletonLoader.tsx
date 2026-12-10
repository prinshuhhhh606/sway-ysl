interface SkeletonBlockProps {
  className?: string;
  theme?: 'market' | 'seller' | 'customer';
}

export function SkeletonBlock({ className = '', theme = 'market' }: SkeletonBlockProps) {
  const cls = theme === 'seller' ? 'skeleton-seller' : 'skeleton-market';
  return <div aria-hidden="true" className={`rounded-xl ${cls} ${className}`} />;
}

export function PageRouteSkeleton({ theme = 'market' }: { theme?: 'market' | 'seller' | 'customer' }) {
  const cardCls = theme === 'customer' ? 'customer-card' : theme === 'seller' ? 'seller-card' : 'market-card';
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6" role="status" aria-label="Loading workspace">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonBlock theme={theme} className="h-8 w-56 rounded-2xl" />
          <SkeletonBlock theme={theme} className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock theme={theme} className="h-10 w-28 rounded-full" />
          <SkeletonBlock theme={theme} className="h-10 w-32 rounded-full" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className={`${cardCls} space-y-3 p-5`}>
            <SkeletonBlock theme={theme} className="h-4 w-24" />
            <SkeletonBlock theme={theme} className="h-8 w-20" />
            <SkeletonBlock theme={theme} className="h-3 w-32" />
          </div>
        ))}
      </div>
      <ListingGridSkeleton count={4} theme={theme} />
    </div>
  );
}

export function ListingGridSkeleton({
  count = 8,
  theme = 'market',
}: {
  count?: number;
  theme?: 'market' | 'seller' | 'customer';
}) {
  const cardCls = theme === 'customer' ? 'customer-card' : theme === 'seller' ? 'seller-card' : 'market-card';
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label="Loading listings">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={`${cardCls} overflow-hidden p-3`}>
          <SkeletonBlock theme={theme} className="aspect-[4/3] w-full rounded-xl" />
          <div className="mt-3 space-y-2.5 p-1">
            <div className="flex items-center justify-between gap-2">
              <SkeletonBlock theme={theme} className="h-5 w-24 rounded-full" />
              <SkeletonBlock theme={theme} className="h-4 w-16" />
            </div>
            <SkeletonBlock theme={theme} className="h-5 w-11/12" />
            <SkeletonBlock theme={theme} className="h-4 w-2/3" />
            <div className="flex items-center justify-between pt-2">
              <SkeletonBlock theme={theme} className="h-6 w-24" />
              <SkeletonBlock theme={theme} className="h-7 w-20 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ListingDetailSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6" role="status" aria-label="Loading listing details">
      <SkeletonBlock className="h-4 w-64" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="market-card overflow-hidden p-4">
            <SkeletonBlock className="aspect-[4/3] w-full rounded-2xl" />
            <div className="mt-3 flex gap-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-16 w-20 rounded-xl" />
              ))}
            </div>
          </div>
          <div className="market-card space-y-3 p-6">
            <SkeletonBlock className="h-6 w-48" />
            <SkeletonBlock className="h-4 w-full" />
            <SkeletonBlock className="h-4 w-5/6" />
            <SkeletonBlock className="h-4 w-2/3" />
          </div>
        </div>
        <div className="space-y-4 lg:col-span-5">
          <div className="market-card space-y-4 p-6">
            <SkeletonBlock className="h-6 w-32 rounded-full" />
            <SkeletonBlock className="h-8 w-4/5" />
            <SkeletonBlock className="h-10 w-44" />
            <div className="grid grid-cols-2 gap-3 pt-2">
              <SkeletonBlock className="h-11 w-full rounded-full" />
              <SkeletonBlock className="h-11 w-full rounded-full" />
            </div>
            <SkeletonBlock className="h-24 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function StoreFrontSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6" role="status" aria-label="Loading storefront">
      <div className="market-card overflow-hidden">
        <SkeletonBlock className="h-44 w-full rounded-none sm:h-56" />
        <div className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="flex items-center gap-4">
            <SkeletonBlock className="h-20 w-20 rounded-2xl" />
            <div className="space-y-2">
              <SkeletonBlock className="h-7 w-52" />
              <SkeletonBlock className="h-4 w-72 max-w-full" />
            </div>
          </div>
          <div className="flex gap-2">
            <SkeletonBlock className="h-10 w-28 rounded-full" />
            <SkeletonBlock className="h-10 w-28 rounded-full" />
          </div>
        </div>
      </div>
      <ListingGridSkeleton count={8} />
    </div>
  );
}

export function DashboardSkeleton({ theme = 'market' }: { theme?: 'market' | 'seller' | 'customer' }) {
  const cardCls = theme === 'customer' ? 'customer-card' : theme === 'seller' ? 'seller-card' : 'market-card';
  return (
    <div className="space-y-6" role="status" aria-label="Loading dashboard">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className={`${cardCls} space-y-3 p-5`}>
            <div className="flex items-center justify-between">
              <SkeletonBlock theme={theme} className="h-4 w-24" />
              <SkeletonBlock theme={theme} className="h-9 w-9 rounded-xl" />
            </div>
            <SkeletonBlock theme={theme} className="h-8 w-20" />
            <SkeletonBlock theme={theme} className="h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className={`${cardCls} space-y-3 p-6`}>
          <SkeletonBlock theme={theme} className="h-5 w-44" />
          <SkeletonBlock theme={theme} className="h-52 w-full rounded-2xl" />
        </div>
        <div className={`${cardCls} space-y-3 p-6`}>
          <SkeletonBlock theme={theme} className="h-5 w-40" />
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBlock key={i} theme={theme} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function CardListSkeleton({
  rows = 4,
  theme = 'market',
}: {
  rows?: number;
  theme?: 'market' | 'seller' | 'customer';
}) {
  const cardCls = theme === 'customer' ? 'customer-card' : theme === 'seller' ? 'seller-card' : 'market-card';
  return (
    <div className="space-y-3" role="status" aria-label="Loading items">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={`${cardCls} flex flex-wrap items-center justify-between gap-4 p-4`}>
          <div className="flex items-center gap-3">
            <SkeletonBlock theme={theme} className="h-14 w-14 rounded-xl" />
            <div className="space-y-2">
              <SkeletonBlock theme={theme} className="h-4 w-48" />
              <SkeletonBlock theme={theme} className="h-3 w-64 max-w-full" />
            </div>
          </div>
          <div className="flex gap-2">
            <SkeletonBlock theme={theme} className="h-8 w-24 rounded-full" />
            <SkeletonBlock theme={theme} className="h-8 w-20 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableRowsSkeleton({
  rows = 5,
  cols = 6,
  theme = 'seller',
}: {
  rows?: number;
  cols?: number;
  theme?: 'market' | 'seller' | 'customer';
}) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <tr key={rIdx} className="border-b border-slate-100">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <td key={cIdx} className="py-3.5 pr-4">
              <SkeletonBlock theme={theme} className={`h-4 ${cIdx === 0 ? 'w-28' : 'w-20'} rounded-md`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function CompareSkeleton() {
  return (
    <div className="market-card space-y-4 p-6" role="status" aria-label="Loading comparison matrix">
      <div className="grid grid-cols-4 gap-4">
        <SkeletonBlock className="h-32 w-full" />
        <SkeletonBlock className="h-32 w-full" />
        <SkeletonBlock className="h-32 w-full" />
        <SkeletonBlock className="h-32 w-full" />
      </div>
      {Array.from({ length: 5 }).map((_, i) => (
        <SkeletonBlock key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function WizardSkeleton({ theme = 'seller' }: { theme?: 'market' | 'seller' }) {
  const cardCls = theme === 'seller' ? 'seller-card' : 'market-card';
  return (
    <div className="space-y-6" role="status" aria-label="Loading editor">
      <div className={`${cardCls} space-y-4 p-6`}>
        <SkeletonBlock theme={theme} className="h-7 w-60" />
        <SkeletonBlock theme={theme} className="h-4 w-96 max-w-full" />
        <div className="grid gap-4 sm:grid-cols-2">
          <SkeletonBlock theme={theme} className="h-11 w-full" />
          <SkeletonBlock theme={theme} className="h-11 w-full" />
          <SkeletonBlock theme={theme} className="h-11 w-full" />
          <SkeletonBlock theme={theme} className="h-11 w-full" />
        </div>
        <SkeletonBlock theme={theme} className="h-32 w-full" />
      </div>
    </div>
  );
}
