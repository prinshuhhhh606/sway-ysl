import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Info, RefreshCw, X, type LucideIcon } from 'lucide-react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface CustomerToastContextValue {
  pushToast: (message: string, tone?: ToastTone) => void;
}

const CustomerToastContext = createContext<CustomerToastContextValue | undefined>(undefined);

let nextToastId = 1;

export function CustomerToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = nextToastId++;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      window.setTimeout(() => dismiss(id), 4200);
    },
    [dismiss]
  );

  return (
    <CustomerToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-20 right-4 z-[60] flex w-full max-w-sm flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs font-medium shadow-lg backdrop-blur-md transition-all ${
              t.tone === 'error'
                ? 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]'
                : t.tone === 'info'
                  ? 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]'
            }`}
          >
            {t.tone === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-danger-text)]" />
            ) : t.tone === 'info' ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]" />
            )}
            <span className="flex-1 leading-relaxed">{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </CustomerToastContext.Provider>
  );
}

export function useCustomerToast() {
  const ctx = useContext(CustomerToastContext);
  if (!ctx) {
    return { pushToast: () => {} };
  }
  return ctx;
}

export function extractApiError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  return (
    (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback
  );
}

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = true,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="customer-card w-full max-w-md space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="confirm-dialog-title" className="font-serif-display text-base font-bold text-[var(--color-text)]">
              {title}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-muted)]">{description}</p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Close dialog"
            className="rounded-lg p-1 text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`rounded-xl px-4 py-2 text-xs font-semibold text-white transition ${
              danger
                ? 'bg-red-600 hover:bg-red-700 disabled:opacity-60'
                : 'customer-btn-primary disabled:opacity-60'
            }`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

interface EmptyStateCardProps {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
}

export function EmptyStateCard({
  icon: Icon,
  title,
  subtitle,
  actionLabel,
  actionTo,
  onAction,
}: EmptyStateCardProps) {
  return (
    <div className="customer-card flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-surface-soft)] text-[var(--color-primary)]">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="font-serif-display mt-3.5 text-sm font-bold text-[var(--color-text)]">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--color-text-muted)]">{subtitle}</p>
      {actionLabel && actionTo && (
        <Link
          to={actionTo}
          className="customer-btn-primary mt-4 inline-flex items-center rounded-full px-4 py-2 text-xs font-semibold"
        >
          {actionLabel}
        </Link>
      )}
      {actionLabel && !actionTo && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="customer-btn-primary mt-4 inline-flex items-center rounded-full px-4 py-2 text-xs font-semibold"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorRetryBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3 text-xs text-[var(--color-danger-text)]">
      <span className="flex items-center gap-2 font-medium">
        <AlertCircle className="h-4 w-4 shrink-0" />
        {message}
      </span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--color-danger-border)] bg-[var(--color-surface)] px-3 py-1 font-semibold hover:opacity-90"
        >
          <RefreshCw className="h-3 w-3" /> Retry
        </button>
      )}
    </div>
  );
}

export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'rose' }) {
  const tones = {
    neutral: 'border-[var(--color-border)] bg-[var(--color-surface-soft)]/70 text-[var(--color-text-muted)]',
    success: 'border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]',
    warning: 'border-amber-300/60 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    danger: 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]',
    rose: 'border-[var(--color-border)] bg-[var(--color-surface-soft)] text-[var(--color-primary)]',
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tones[tone]}`}>
      {label}
    </span>
  );
}
