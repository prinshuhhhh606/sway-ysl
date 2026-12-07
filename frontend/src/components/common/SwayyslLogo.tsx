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
          <svg
            viewBox="0 0 40 40"
            className="h-10 w-10 drop-shadow-sm"
            aria-hidden="true"
          >
            <path
              d="M14 12V10a6 6 0 0 1 12 0v2"
              fill="none"
              stroke="#0c6b47"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <rect
              x="6"
              y="11"
              width="28"
              height="25"
              rx="6"
              fill="url(#custBagGrad)"
            />
            <defs>
              <linearGradient id="custBagGrad" x1="6" y1="11" x2="34" y2="36" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#14b87a" />
                <stop offset="100%" stopColor="#097d52" />
              </linearGradient>
            </defs>
            <text
              x="20"
              y="29"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="16"
              fontWeight="800"
              fontFamily="Inter, system-ui, sans-serif"
            >
              S
            </text>
          </svg>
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
                isSeller || isCustomer ? 'text-slate-900' : 'font-serif-display text-[var(--color-text)]'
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
              isSeller || isCustomer ? 'text-slate-500' : 'text-[var(--color-text-muted)]'
            }`}
          >
            {isSeller
              ? 'Seller Studio & Pro Hub'
              : isCustomer
                ? 'Buy · Sell · Connect'
                : 'Curated Local Marketplace'}
          </p>
        </div>
      )}
    </div>
  );
}
