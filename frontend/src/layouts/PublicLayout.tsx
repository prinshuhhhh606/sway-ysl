import { Link, Outlet } from 'react-router-dom';
import { Home, MessageSquare, Plus, Search, User } from 'lucide-react';
import { Navbar } from '../components/common/Navbar';
import { Footer } from '../components/common/Footer';

export function PublicLayout() {
  return (
    <div className="relative min-h-screen pb-16 text-[var(--color-text)] transition-colors duration-200 md:pb-0">
      {/* Site-Wide Ambient Pink Silk Backdrop (GPU-composited static poster layer for 60fps scrolling) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[var(--color-bg)] bg-cover bg-center will-change-transform [transform:translateZ(0)] [contain:strict]"
        style={{ backgroundImage: "url('/images/hero-bg-poster.jpg')" }}
      >
        <div
          className="absolute inset-0 opacity-85"
          style={{
            background:
              'linear-gradient(125deg, color-mix(in srgb, var(--color-hero-from) 76%, transparent) 0%, color-mix(in srgb, var(--color-hero-via) 60%, transparent) 52%, color-mix(in srgb, var(--color-hero-to) 74%, transparent) 100%)',
          }}
        />
      </div>

      <div className="relative z-10 flex min-h-screen flex-col">
        <Navbar />
        <main className="flex-1">
          <Outlet />
        </main>

        <Footer />
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--color-border)] bg-[color-mix(in_srgb,var(--color-bg)_98%,transparent)] py-1.5 text-[10px] font-semibold text-[var(--color-text-muted)] md:hidden"
      >
        <Link to="/" className="flex flex-col items-center gap-0.5 py-1 hover:text-[var(--color-primary)]">
          <Home className="h-4 w-4" />
          <span>Home</span>
        </Link>
        <Link to="/saved-searches" className="flex flex-col items-center gap-0.5 py-1 hover:text-[var(--color-primary)]">
          <Search className="h-4 w-4" />
          <span>Alerts</span>
        </Link>
        <Link to="/seller" aria-label="Open Seller Hub" className="flex flex-col items-center justify-center">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white shadow-md">
            <Plus className="h-5 w-5" />
          </span>
        </Link>
        <Link to="/buyer?tab=chats" className="flex flex-col items-center gap-0.5 py-1 hover:text-[var(--color-primary)]">
          <MessageSquare className="h-4 w-4" />
          <span>Chats</span>
        </Link>
        <Link to="/buyer" className="flex flex-col items-center gap-0.5 py-1 hover:text-[var(--color-primary)]">
          <User className="h-4 w-4" />
          <span>Account</span>
        </Link>
      </nav>
    </div>
  );
}
