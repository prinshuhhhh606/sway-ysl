import { Flame } from 'lucide-react';

interface SwayyslLogoProps {
  variant?: 'seller' | 'marketplace' | 'customer';
  compact?: boolean;
}

export function SwayyslLogo({ variant = 'seller', compact = false }: SwayyslLogoProps) {
  const isSeller = variant === 'seller';
  const isCustomer = variant === 'customer';

  return (
    <div className="flex items-center gap-2.5 select-none">
      {isCustomer ? (
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
          <span
            aria-hidden="true"
            className="absolute -top-0.5 h-3 w-4.5 rounded-t-full border-2 border-[var(--color-text)]/80 border-b-0"
          />
          <div className="relative mt-1 flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff4d8d] via-[#e91e63] to-[#b0104a] text-white shadow-md shadow-[#e91e63]/25">
            <span className="font-serif-display text-base font-extrabold leading-none">S</span>
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 flex h-3 w-3 items-center justify-center rounded-full bg-white text-[7px] text-[#e91e63] shadow-xs"
            >
              ✦
            </span>
          </div>
        </div>
      ) : (
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-sm ${
            isSeller ? 'bg-gradient-to-br from-orange-500 to-orange-600 text-white' : 'btn-primary text-white'
          }`}
        >
          <Flame className="h-5 w-5" />
        </div>
      )}

      {!compact && (
        <div className="leading-tight">
          <div className="flex items-center gap-1.5">
            <span
              className={`text-lg font-extrabold tracking-tight ${
                isSeller ? 'text-slate-900' : 'font-serif-display text-[var(--color-text)]'
              }`}
            >
              SWAYYSL
            </span>
            {isSeller && (
              <span className="rounded-md bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-orange-700">
                Seller
              </span>
            )}
          </div>
          <p
            className={`text-[11px] font-medium ${
              isSeller ? 'text-slate-500' : 'text-[var(--color-text-muted)]'
            }`}
          >
            {isSeller
              ? 'Seller Studio & Pro Hub'
              : 'Curated Local Marketplace'}
          </p>
        </div>
      )}
    </div>
  );
}
