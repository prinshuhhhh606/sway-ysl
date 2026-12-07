import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Mic,
  MicOff,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { marketplaceApi } from '../../api/marketplace.api';
import { ProductCard } from '../../components/public/ProductCard';
import { ListingGridSkeleton } from '../../components/common/SkeletonLoader';
import { usePageMeta } from '../../utils/usePageMeta';
import type { ListingItem } from '../../types/seller.types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstanceLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const SAMPLE_VOICE_PROMPTS = [
  { label: 'Hinglish Mobile', text: 'Indore mein 15000 ke andar second hand iPhone dikhao' },
  { label: 'Hindi Laptop', text: 'Bhopal mein Dell laptop 35000 ke andar good condition' },
  { label: 'English Furniture', text: 'Used sofa in Indore under 12000' },
  { label: 'Bike Search', text: 'Show bikes under 60000 in Indore' },
];

export function VoiceAssistantPage() {
  usePageMeta({
    title: 'AI Voice Intelligence Search · SWAYYSL',
    description:
      'Search SWAYYSL listings using voice speech-to-text or Hinglish/Hindi/English natural language filters.',
  });

  const SpeechCtor = getSpeechRecognitionCtor();
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const [speechLang, setSpeechLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [parsedResult, setParsedResult] = useState<{
    intent: string;
    filters: { q: string; category: string; maxPrice: string; city: string; condition: string };
    parserMode: string;
    capabilities: Record<string, boolean>;
    results: ListingItem[];
  } | null>(null);

  const runVoiceSearch = async (textToSearch: string) => {
    const clean = textToSearch.trim();
    if (!clean) {
      setError('Speak into the microphone or type a query first.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await marketplaceApi.voiceParseAndSearch(clean);
      const d = res.data.data;
      setParsedResult({
        intent: d.intent,
        filters: d.filters,
        parserMode: d.parserMode,
        capabilities: d.capabilities,
        results: d.results || [],
      });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not parse query or fetch marketplace results.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleMic = () => {
    if (!SpeechCtor) {
      setError(
        'Web Speech API microphone recognition is unavailable in this browser. Type your Hinglish/Hindi/English query below.'
      );
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setError('');
    const recognition = new SpeechCtor();
    recognition.lang = speechLang;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    let latestText = '';
    recognition.onresult = (event) => {
      const pieces: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        pieces.push(event.results[i][0].transcript);
      }
      latestText = pieces.join(' ').trim();
      setTranscript(latestText);
    };

    recognition.onerror = (event) => {
      setListening(false);
      if (event.error === 'not-allowed') {
        setError('Microphone permission denied. Enable mic access in browser settings or type below.');
      } else if (event.error === 'no-speech') {
        setError('No speech detected. Try speaking again or type your search below.');
      } else {
        setError(`Speech recognition error: ${event.error}. Use text search fallback below.`);
      }
    };

    recognition.onend = () => {
      setListening(false);
      if (latestText.trim().length >= 2) {
        runVoiceSearch(latestText);
      }
    };

    try {
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setError('Could not start browser speech recognition. Use text search below.');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runVoiceSearch(transcript);
  };

  const buildMarketplaceUrl = () => {
    if (!parsedResult) return '/';
    const p = new URLSearchParams();
    if (parsedResult.filters.q) p.set('q', parsedResult.filters.q);
    if (parsedResult.filters.category) p.set('category', parsedResult.filters.category);
    if (parsedResult.filters.city) p.set('city', parsedResult.filters.city);
    if (parsedResult.filters.maxPrice) p.set('maxPrice', parsedResult.filters.maxPrice);
    return `/?${p.toString()}`;
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="market-card p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--color-border)] pb-5">
          <div className="flex items-center gap-3.5">
            <img
              src="/images/ai-voice-boy.jpg"
              alt="SWAYYSL Voice Assistant"
              className="h-14 w-14 rounded-2xl border border-[var(--color-border)] object-cover object-top"
            />
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-surface-soft)] px-3 py-0.5 text-[11px] font-bold text-[var(--color-primary)]">
                <Sparkles className="h-3 w-3" /> Multilingual Voice &amp; Filter Search
              </span>
              <h1 className="font-serif-display mt-1 text-2xl font-bold text-[var(--color-text)] sm:text-3xl">
                AI Voice Assistant
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setSpeechLang('en-IN')}
              className={`rounded-full px-3.5 py-1.5 font-semibold ${
                speechLang === 'en-IN' ? 'btn-primary' : 'btn-soft'
              }`}
            >
              English / Hinglish
            </button>
            <button
              type="button"
              onClick={() => setSpeechLang('hi-IN')}
              className={`rounded-full px-3.5 py-1.5 font-semibold ${
                speechLang === 'hi-IN' ? 'btn-primary' : 'btn-soft'
              }`}
            >
              हिन्दी (Hindi)
            </button>
          </div>
        </div>

        {/* Capability Transparency Notice */}
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-soft)]/60 px-4 py-2.5 text-xs text-[var(--color-text-muted)]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>
            <strong>Active:</strong> Browser Speech-to-Text ({SpeechCtor ? 'Supported' : 'Text fallback'}) + Multilingual Hinglish/Hindi/English Structured Filter Search connected to MongoDB.
          </span>
          {parsedResult && !parsedResult.capabilities.aiConfigured && (
            <span className="ml-auto rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
              External LLM / Python AI Service Not Configured (Using Deterministic Parser)
            </span>
          )}
        </div>

        {/* Mic + Query Bar */}
        <form onSubmit={handleManualSubmit} className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={handleToggleMic}
            aria-label={listening ? 'Stop microphone listening' : 'Start microphone listening'}
            className={`relative flex h-14 w-14 shrink-0 items-center justify-center self-center rounded-full shadow-md transition ${
              listening
                ? 'bg-red-600 text-white animate-pulse'
                : 'btn-primary hover:scale-105'
            }`}
          >
            {listening ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
          </button>

          <div className="flex flex-1 items-center gap-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-1.5 pl-4">
            <Volume2 className="h-4 w-4 shrink-0 text-[var(--color-primary)]" />
            <input
              type="text"
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder='Speak or type: e.g. "Indore mein 15000 ke andar second hand iPhone dikhao"'
              className="w-full bg-transparent text-sm text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-subtle)]"
            />
            <button
              type="submit"
              disabled={loading}
              className="btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-60"
            >
              <Search className="h-3.5 w-3.5" />
              <span>{loading ? 'Searching...' : 'Search'}</span>
            </button>
          </div>
        </form>

        {/* Quick Sample Prompts */}
        <div className="mt-4 flex flex-wrap gap-2">
          {SAMPLE_VOICE_PROMPTS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                setTranscript(sample.text);
                runVoiceSearch(sample.text);
              }}
              className="btn-soft rounded-full px-3.5 py-1.5 text-xs font-medium"
            >
              {sample.label}: “{sample.text.slice(0, 32)}...”
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3 text-xs font-semibold text-[var(--color-danger-text)]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Extracted Structured Filters */}
        {parsedResult && (
          <div className="mt-6 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-input)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-[var(--color-text)]">Extracted Intent:</span>
                <span className="rounded-full bg-[var(--color-surface-soft)] px-2.5 py-0.5 font-bold text-[var(--color-primary)]">
                  {parsedResult.intent}
                </span>
              </div>
              <Link
                to={buildMarketplaceUrl()}
                className="inline-flex items-center gap-1 text-xs font-bold text-[var(--color-primary)] hover:underline"
              >
                <span>Open Full Filter View</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-5">
              {[
                { label: 'Keyword', val: parsedResult.filters.q || 'Any' },
                { label: 'Category', val: parsedResult.filters.category || 'All' },
                {
                  label: 'Max Budget',
                  val: parsedResult.filters.maxPrice ? `₹${Number(parsedResult.filters.maxPrice).toLocaleString('en-IN')}` : 'Any',
                },
                { label: 'City', val: parsedResult.filters.city || 'All India' },
                { label: 'Condition', val: parsedResult.filters.condition || 'Any' },
              ].map((cell) => (
                <div
                  key={cell.label}
                  className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5"
                >
                  <p className="text-[10px] text-[var(--color-text-subtle)]">{cell.label}</p>
                  <p className="mt-0.5 truncate font-bold text-[var(--color-text)]">{cell.val}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Live Marketplace Matching Results */}
      {loading && (
        <div className="mt-8 space-y-4">
          <h2 className="font-serif-display text-xl font-bold text-[var(--color-text)]">
            Searching Marketplace...
          </h2>
          <ListingGridSkeleton count={4} />
        </div>
      )}

      {!loading && parsedResult && (
        <div className="mt-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-serif-display text-xl font-bold text-[var(--color-text)]">
              Matching Listings ({parsedResult.results.length})
            </h2>
          </div>

          {parsedResult.results.length === 0 ? (
            <div className="market-card p-8 text-center text-sm text-[var(--color-text-muted)]">
              No active approved listings matched those exact voice filters right now. Try broadening city or price.
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {parsedResult.results.map((item) => (
                <ProductCard key={item._id} item={item} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
