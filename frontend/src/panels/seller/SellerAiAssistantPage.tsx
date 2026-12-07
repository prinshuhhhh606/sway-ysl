import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Image as ImageIcon,
  IndianRupee,
  MessageSquare,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import type { CategoryItem, ConversationItem, ListingItem } from '../../types/seller.types';

export function SellerAiAssistantPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<'creator' | 'price' | 'image' | 'performance' | 'reply'>('creator');
  const [status, setStatus] = useState<{
    aiConfigured: boolean;
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    usage: { usedToday: number; dailyLimit: number; remaining: number };
  } | null>(null);

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [myListings, setMyListings] = useState<ListingItem[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Listing creator inputs
  const [rawNotes, setRawNotes] = useState('');
  const [brand, setBrand] = useState('');
  const [condition, setCondition] = useState('Like New');
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [creatorResult, setCreatorResult] = useState<Record<string, unknown> | null>(null);

  // Price advisor
  const [priceCategory, setPriceCategory] = useState('Mobiles & Tablets');
  const [priceBrand, setPriceBrand] = useState('');
  const [priceCondition, setPriceCondition] = useState('Like New');
  const [priceAge, setPriceAge] = useState('');
  const [askingPrice, setAskingPrice] = useState('');
  const [priceResult, setPriceResult] = useState<Record<string, unknown> | null>(null);

  // Image assistant
  const [imgListingId, setImgListingId] = useState('');
  const [imgResult, setImgResult] = useState<Record<string, unknown> | null>(null);

  // Performance advisor
  const [perfResult, setPerfResult] = useState<Record<string, unknown> | null>(null);

  // Buyer reply assistant
  const [replyConvId, setReplyConvId] = useState('');
  const [replyTone, setReplyTone] = useState('professional');
  const [replyResult, setReplyResult] = useState<{
    conversationSummary?: string;
    suggestedReplies?: string[];
    negotiationTip?: string;
  } | null>(null);

  const refreshStatus = async () => {
    const res = await sellerApi.getAiStatus().catch(() => null);
    if (res?.data?.data) setStatus(res.data.data);
  };

  useEffect(() => {
    refreshStatus();
    Promise.all([
      sellerApi.getCategories().catch(() => null),
      sellerApi.getMyListings({ limit: 40 }).catch(() => null),
      sellerApi.getConversations({ role: 'seller' }).catch(() => null),
    ]).then(([catR, lstR, convR]) => {
      if (catR?.data?.data?.categories) {
        setCategories(catR.data.data.categories);
        if (catR.data.data.categories[0]) setPriceCategory(catR.data.data.categories[0].name);
      }
      if (lstR?.data?.data?.items) {
        setMyListings(lstR.data.data.items);
        if (lstR.data.data.items[0]) setImgListingId(lstR.data.data.items[0]._id);
      }
      if (convR?.data?.data?.conversations) {
        setConversations(convR.data.data.conversations);
        if (convR.data.data.conversations[0]) setReplyConvId(convR.data.data.conversations[0]._id);
      }
    });
  }, []);

  const runAction = async (fn: () => Promise<void>) => {
    setLoading(true);
    setError('');
    setFeedback('');
    try {
      await fn();
      await refreshStatus();
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'AI request could not be completed.'
      );
    } finally {
      setLoading(false);
    }
  };

  const confirmAndSaveAiDraft = async () => {
    if (!creatorResult) return;
    await sellerApi.saveAutoDraft(null, {
      title: String(creatorResult.title || 'AI Draft Listing'),
      description: String(creatorResult.description || ''),
      category: String(creatorResult.suggestedCategory || categories[0]?.name || 'Electronics'),
      subcategory: String(creatorResult.suggestedSubcategory || ''),
      brand,
      condition,
      tags: Array.isArray(creatorResult.tags) ? creatorResult.tags : [],
    });
    setFeedback('Saved AI draft! Redirecting to My Listings...');
    setTimeout(() => navigate('/seller/listings'), 900);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">AI Seller Assistant</h2>
          <p className="text-sm text-slate-500">
            Generate EN/HI copy, inspect listing quality, analyze pricing stats, and draft buyer
            replies with seller confirmation before saving.
          </p>
        </div>

        {status && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs">
            <span
              className={`font-bold ${
                status.aiConfigured ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {status.aiConfigured ? 'AI Provider Connected' : 'No LLM Key Configured'}
            </span>{' '}
            · Quota Today: {status.usage.usedToday}/{status.usage.dailyLimit}
          </div>
        )}
      </div>

      {status && !status.aiConfigured && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <code>GEMINI_API_KEY</code> or <code>OPENAI_API_KEY</code> is not configured in{' '}
            <code>backend/.env</code>. Statistical Price Advisor, Duplicate Image Checks, and
            Underperforming Diagnostics remain active using live MongoDB listing metrics; generative
            LLM features require a valid backend API key.
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}
      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4" /> {feedback}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['creator', 'Listing Creator (EN/HI)', Sparkles],
            ['price', 'Price Advisor', IndianRupee],
            ['image', 'Image Assistant', ImageIcon],
            ['performance', 'Performance Coach', TrendingUp],
            ['reply', 'Buyer Reply Assistant', MessageSquare],
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold ${
              tab === k
                ? 'border-orange-500 bg-orange-500 text-white'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* 1. Listing Creator */}
      {tab === 'creator' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="seller-card space-y-4 p-6 lg:col-span-5">
            <h3 className="font-bold text-gray-900">Generate Listing Title, Copy &amp; Tags</h3>
            <textarea
              rows={4}
              value={rawNotes}
              onChange={(e) => setRawNotes(e.target.value)}
              placeholder="Enter verified product facts only (e.g. Sony WH-1000XM5 black, 6 months old, bill & carry case included)..."
              className="seller-input w-full rounded-xl p-3 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Brand"
                className="seller-input rounded-xl px-3 py-2 text-xs"
              />
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                className="seller-input rounded-xl px-3 py-2 text-xs"
              >
                <option>New</option>
                <option>Like New</option>
                <option>Good</option>
                <option>Fair</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`flex-1 rounded-xl border py-2 text-xs font-bold ${
                  language === 'en' ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-slate-200'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLanguage('hi')}
                className={`flex-1 rounded-xl border py-2 text-xs font-bold ${
                  language === 'hi' ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-slate-200'
                }`}
              >
                हिंदी (Hindi)
              </button>
            </div>
            <button
              type="button"
              disabled={loading || !rawNotes.trim()}
              onClick={() =>
                runAction(async () => {
                  const res = await sellerApi.aiCreateListing({
                    rawNotes,
                    brand,
                    condition,
                    language,
                  });
                  setCreatorResult(res.data.data.suggestion);
                })
              }
              className="seller-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold disabled:opacity-50"
            >
              <Bot className="h-4 w-4" />
              <span>{loading ? 'Generating...' : 'Generate AI Suggestion'}</span>
            </button>
          </div>

          <div className="seller-card space-y-4 p-6 lg:col-span-7">
            <h3 className="font-bold text-gray-900">AI Suggestion Preview (Seller Confirmation Required)</h3>
            {!creatorResult ? (
              <p className="text-xs text-slate-500">
                Generated title, grammar-cleaned description, category recommendation, and tags will
                appear here for review before saving.
              </p>
            ) : (
              <div className="space-y-3 text-sm">
                <p className="text-base font-bold text-gray-900">{String(creatorResult.title || '')}</p>
                <p className="whitespace-pre-line text-xs text-slate-600">
                  {String(creatorResult.description || '')}
                </p>
                <p className="text-xs font-semibold text-orange-700">
                  Category: {String(creatorResult.suggestedCategory || '')}
                </p>
                <button
                  type="button"
                  onClick={confirmAndSaveAiDraft}
                  className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
                >
                  Confirm &amp; Save as Draft Listing
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Price Advisor */}
      {tab === 'price' && (
        <div className="seller-card space-y-4 p-6">
          <h3 className="font-bold text-gray-900">AI &amp; Market Price Advisor</h3>
          <div className="grid gap-3 sm:grid-cols-5">
            <select
              value={priceCategory}
              onChange={(e) => setPriceCategory(e.target.value)}
              className="seller-input rounded-xl px-3 py-2 text-xs"
            >
              {categories.map((c) => (
                <option key={c._id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={priceCondition}
              onChange={(e) => setPriceCondition(e.target.value)}
              className="seller-input rounded-xl px-3 py-2 text-xs"
            >
              <option>New</option>
              <option>Like New</option>
              <option>Good</option>
              <option>Fair</option>
            </select>
            <input
              type="text"
              value={priceBrand}
              onChange={(e) => setPriceBrand(e.target.value)}
              placeholder="Brand (optional)"
              className="seller-input rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="text"
              value={priceAge}
              onChange={(e) => setPriceAge(e.target.value)}
              placeholder="Age (e.g. 1 year)"
              className="seller-input rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="number"
              value={askingPrice}
              onChange={(e) => setAskingPrice(e.target.value)}
              placeholder="Target ₹"
              className="seller-input rounded-xl px-3 py-2 text-xs"
            />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() =>
              runAction(async () => {
                const res = await sellerApi.aiPriceAdvice({
                  category: priceCategory,
                  brand: priceBrand,
                  condition: priceCondition,
                  ageOfProduct: priceAge,
                  askingPrice: askingPrice ? Number(askingPrice) : undefined,
                });
                setPriceResult(res.data.data);
              })
            }
            className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
          >
            Analyze Price Range
          </button>

          {priceResult && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <pre className="whitespace-pre-wrap font-sans text-slate-700">
                {JSON.stringify(priceResult, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* 3. Image Assistant */}
      {tab === 'image' && (
        <div className="seller-card space-y-4 p-6">
          <h3 className="font-bold text-gray-900">Photo Quality &amp; Duplicate Image Inspector</h3>
          <div className="flex flex-wrap gap-3">
            <select
              value={imgListingId}
              onChange={(e) => setImgListingId(e.target.value)}
              className="seller-input flex-1 rounded-xl px-3.5 py-2 text-xs"
            >
              {myListings.map((l) => (
                <option key={l._id} value={l._id}>
                  {l.title} ({l.images.length} images)
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={loading || !imgListingId}
              onClick={() =>
                runAction(async () => {
                  const res = await sellerApi.aiAnalyzeImage({ listingId: imgListingId });
                  setImgResult(res.data.data);
                })
              }
              className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
            >
              Analyze Listing Photos
            </button>
          </div>
          {imgResult && (
            <pre className="rounded-xl bg-slate-50 p-4 text-xs text-slate-700 whitespace-pre-wrap">
              {JSON.stringify(imgResult, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* 4. Performance Advisor */}
      {tab === 'performance' && (
        <div className="seller-card space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-gray-900">Listing Performance Diagnostics</h3>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                runAction(async () => {
                  const res = await sellerApi.aiPerformanceAdvice();
                  setPerfResult(res.data.data);
                })
              }
              className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
            >
              Scan Underperforming Listings
            </button>
          </div>
          {perfResult && (
            <pre className="rounded-xl bg-slate-50 p-4 text-xs text-slate-700 whitespace-pre-wrap">
              {JSON.stringify(perfResult, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* 5. Buyer Reply Assistant */}
      {tab === 'reply' && (
        <div className="seller-card space-y-4 p-6">
          <h3 className="font-bold text-gray-900">Buyer Conversation Summary &amp; Suggested Replies</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={replyConvId}
              onChange={(e) => setReplyConvId(e.target.value)}
              className="seller-input rounded-xl px-3 py-2 text-xs sm:col-span-2"
            >
              {conversations.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.otherUser.name} · {c.listing?.title}
                </option>
              ))}
            </select>
            <select
              value={replyTone}
              onChange={(e) => setReplyTone(e.target.value)}
              className="seller-input rounded-xl px-3 py-2 text-xs"
            >
              <option value="professional">Professional Tone</option>
              <option value="friendly">Warm &amp; Friendly</option>
              <option value="firm">Firm on Price</option>
            </select>
          </div>
          <button
            type="button"
            disabled={loading || !replyConvId}
            onClick={() =>
              runAction(async () => {
                const res = await sellerApi.aiChatReply({
                  conversationId: replyConvId,
                  tone: replyTone,
                  language: 'en',
                });
                setReplyResult(res.data.data);
              })
            }
            className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
          >
            Summarize &amp; Draft Replies
          </button>

          {replyResult && (
            <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-xs">
              <p>
                <strong>Summary:</strong> {replyResult.conversationSummary}
              </p>
              <div className="space-y-2">
                {(replyResult.suggestedReplies || []).map((r, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 bg-white p-2.5">
                    {r}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
