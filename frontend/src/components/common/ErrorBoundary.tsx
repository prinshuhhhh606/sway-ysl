import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { clearChunkReloadCooldown, isChunkLoadError } from '../../utils/chunkRecovery';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, isChunkError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const chunkError = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkError,
      errorMessage: chunkError
        ? 'A newer version of SWAYYSL was deployed or a page script could not be loaded. Reload to load the latest version.'
        : error?.message || 'Unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('SWAYYSL UI ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--color-bg)] px-4 text-[var(--color-text)]">
          <div className="market-card w-full max-w-md space-y-4 p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-serif-display text-lg font-bold">
                {this.state.isChunkError ? 'App update available' : 'Something went wrong'}
              </h1>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                {this.state.errorMessage}
              </p>
            </div>
            <div className="flex justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  clearChunkReloadCooldown();
                  window.location.assign('/');
                }}
                className="btn-soft rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Marketplace Home
              </button>
              <button
                type="button"
                onClick={() => {
                  clearChunkReloadCooldown();
                  window.location.reload();
                }}
                className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
