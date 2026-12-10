import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Mic, MicOff, Send, Sparkles, X } from 'lucide-react';
import { marketplaceApi } from '../../api/marketplace.api';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import type { ListingItem } from '../../types/seller.types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface ChatTurn {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  navTo?: { label: string; path: string };
  results?: ListingItem[];
}

const HUB_SHORTCUTS: Array<{ keywords: RegExp; label: string; path: string; reply: string }> = [
  { keywords: /\b(wishlist|favourite|favorite|saved items)\b/i, label: 'Open Wishlist', path: '/buyer/wishlist', reply: 'Taking you to your Wishlist so you can view saved items and price drops.' },
  { keywords: /\b(order|track|delivery|shipped)\b/i, label: 'Open My Orders', path: '/buyer/orders', reply: 'Opening My Orders where you can track deliveries, download invoices, or request returns.' },
  { keywords: /\b(invoice|bill|receipt)\b/i, label: 'Open Invoices', path: '/buyer/invoices', reply: 'Opening Invoices with downloadable order summaries.' },
  { keywords: /\b(offer|negotiat|counter|bargain)\b/i, label: 'Open Price Offers', path: '/buyer/offers', reply: 'Taking you to Price Offers to review pending, accepted, or counter offers.' },
  { keywords: /\b(chat|message|seller chat|inbox)\b/i, label: 'Open Messages', path: '/buyer/messages', reply: 'Opening Messages to continue your real-time seller conversations.' },
  { keywords: /\b(price alert|drop alert|target price)\b/i, label: 'Open Price Alerts', path: '/buyer/price-alerts', reply: 'Opening Price Alerts so you can manage target prices for products.' },
  { keywords: /\b(saved search|search alert)\b/i, label: 'Open Saved Searches', path: '/buyer/saved-searches', reply: 'Taking you to Saved Searches & Alerts.' },
  { keywords: /\b(dispute|ticket|support|complaint|refund help)\b/i, label: 'Open Disputes & Tickets', path: '/buyer/disputes', reply: 'Opening Disputes & Support Tickets so you can raise or track cases.' },
  { keywords: /\b(address|delivery address)\b/i, label: 'Open Saved Addresses', path: '/buyer/addresses', reply: 'Taking you to Saved Addresses.' },
  { keywords: /\b(review|rating)\b/i, label: 'Open My Reviews', path: '/buyer/reviews', reply: 'Taking you to My Reviews.' },
  { keywords: /\b(seller studio|sell|post ad)\b/i, label: 'Open Seller Studio', path: '/seller', reply: 'You can switch to Seller Studio to manage your seller listings and KYC onboarding.' },
];

let turnIdCounter = 1;

export function FloatingVoiceAssistant() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: turnIdCounter++,
      role: 'assistant',
      text: 'Hi! Ask me in English or Hinglish to search products (e.g., "iPhone under 25000 in Indore") or jump to Orders, Wishlist, Messages, or Disputes.',
    },
  ]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const bodyEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    if (!win.SpeechRecognition && !win.webkitSpeechRecognition) {
      setSpeechSupported(false);
    }
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (open) {
      bodyEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [turns, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const runAssistantQuery = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || busy) return;

    setTurns((prev) => [...prev, { id: turnIdCounter++, role: 'user', text: clean }]);
    setInput('');

    // Check Customer Hub navigation intent cleanly first
    const navMatch = HUB_SHORTCUTS.find((s) => s.keywords.test(clean));
    if (navMatch) {
      setTurns((prev) => [
        ...prev,
        {
          id: turnIdCounter++,
          role: 'assistant',
          text: navMatch.reply,
          navTo: { label: navMatch.label, path: navMatch.path },
        },
      ]);
      navigate(navMatch.path);
      return;
    }

    // Otherwise run real backend voice-parse marketplace search
    setBusy(true);
    try {
      const res = await marketplaceApi.voiceParseAndSearch(clean);
      const data = res.data.data;
      const results = data.results || [];
      const f = data.filters;
      const filterParts = [
        f.q ? `"${f.q}"` : '',
        f.category,
        f.city,
        f.maxPrice ? `under ₹${Number(f.maxPrice).toLocaleString('en-IN')}` : '',
        f.condition,
      ].filter(Boolean);

      setTurns((prev) => [
        ...prev,
        {
          id: turnIdCounter++,
          role: 'assistant',
          text:
            results.length > 0
              ? `Found ${results.length} active listing${results.length === 1 ? '' : 's'} (${filterParts.join(' · ') || 'all active inventory'}):`
              : `No active listings matched "${clean}" (${filterParts.join(' · ') || 'broad query'}). Try adjusting city or budget.`,
          results: results.slice(0, 3),
        },
      ]);
    } catch {
      setTurns((prev) => [
        ...prev,
        {
          id: turnIdCounter++,
          role: 'assistant',
          text: 'Could not reach search API right now. Please try again or use the full marketplace search bar.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const toggleMic = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setSpeechSupported(false);
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (evt) => {
      const spoken = evt.results?.[0]?.[0]?.transcript || '';
      setListening(false);
      if (spoken.trim()) {
        setInput(spoken);
        runAssistantQuery(spoken);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Open Customer Voice Assistant"
        className="btn-primary fixed right-5 bottom-5 z-50 inline-flex items-center gap-2 rounded-full px-4 py-3 text-xs font-bold shadow-[0_12px_28px_-8px_rgba(233,30,99,0.45)] transition hover:-translate-y-0.5"
      >
        <Mic className="h-4 w-4" />
        <span className="hidden sm:inline">Voice Assistant</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="SWAYYSL Customer Voice Assistant"
          className="fixed right-4 bottom-20 z-50 flex h-[470px] w-[min(92vw,390px)] flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-[var(--color-border)] bg-gradient-to-r from-[#5c0d31] via-[#880e4f] to-[#b0104a] px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/15 text-white">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <p className="font-serif-display text-xs font-bold">SWAYYSL Voice Assistant</p>
                <p className="text-[10px] text-pink-100/85">Search deals or navigate your hub</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close voice assistant"
              className="rounded-lg p-1 text-pink-100 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-[var(--color-bg)] p-3.5 text-xs">
            {turns.map((turn) => (
              <div key={turn.id} className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 leading-relaxed ${
                    turn.role === 'user'
                      ? 'bg-[var(--color-primary)] text-[var(--color-primary-text)]'
                      : 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] shadow-2xs'
                  }`}
                >
                  {turn.text}
                </div>

                {turn.navTo && (
                  <button
                    type="button"
                    onClick={() => {
                      navigate(turn.navTo!.path);
                      setOpen(false);
                    }}
                    className="btn-soft mt-1.5 inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-[var(--color-primary)]"
                  >
                    {turn.navTo.label} <ArrowRight className="h-3 w-3" />
                  </button>
                )}

                {turn.results && turn.results.length > 0 && (
                  <div className="mt-2 w-full space-y-1.5">
                    {turn.results.map((item) => (
                      <Link
                        key={item._id}
                        to={`/listings/${item._id}`}
                        onClick={() => setOpen(false)}
                        className="flex items-center gap-2.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2 transition hover:border-[var(--color-primary)]"
                      >
                        <img
                          src={resolveMediaUrl(item.images?.[0]?.url)}
                          alt={item.title}
                          className="h-10 w-10 shrink-0 rounded-lg bg-[var(--color-surface-soft)] object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-[var(--color-text)]">{item.title}</p>
                          <p className="text-[11px] font-bold text-[var(--color-primary)]">
                            ₹{item.price.toLocaleString('en-IN')} · {item.location?.city}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="inline-block rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-[11px] text-[var(--color-text-muted)]">
                Searching marketplace...
              </div>
            )}
            <div ref={bodyEndRef} />
          </div>

          <div className="border-t border-[var(--color-border)] bg-[var(--color-surface)] p-2.5">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {['Show my orders', 'Open wishlist', 'Mobiles under 20k in Indore'].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => runAssistantQuery(q)}
                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-input)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--color-text-muted)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
                >
                  {q}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAssistantQuery(input);
              }}
              className="flex items-center gap-1.5"
            >
              <button
                type="button"
                onClick={toggleMic}
                disabled={!speechSupported}
                title={speechSupported ? 'Speak query' : 'Voice recognition unsupported in this browser'}
                aria-label="Toggle microphone"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition ${
                  listening
                    ? 'border-red-500 bg-[var(--color-danger-bg)] text-[var(--color-danger-text)] animate-pulse'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-input)] text-[var(--color-text-muted)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] disabled:opacity-40'
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask or search products..."
                className="market-input flex-1 rounded-full px-3.5 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label="Send query"
                className="btn-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
