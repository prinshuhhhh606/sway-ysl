import { env, getProviderConfigStatus } from '../config/env.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { AuditLog } from '../models/AuditLog.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { ApiError } from '../utils/ApiError.js';

// @desc    Enforce per-seller daily AI quota using PlatformConfig + AuditLog AI_USAGE counter
// @layer   Service Helper
// @access  Internal
// Ye function ai service ke 'checkAndTrackAiUsage' operation se related hai — daily AI quota limit check karke naya AI_USAGE audit log record karta hai.
async function checkAndTrackAiUsage(sellerTenantId, actorUserId, feature) {
  const config = await PlatformConfig.findOne({ key: 'GLOBAL' }).select('aiDailyLimitPerSeller');
  const dailyLimit = config?.aiDailyLimitPerSeller || env.aiDailyLimit || 50;

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  const usedToday = await AuditLog.countDocuments({
    actorId: sellerTenantId,
    action: 'AI_USAGE',
    createdAt: { $gte: startOfDay },
  });

  if (usedToday >= dailyLimit) {
    throw new ApiError(
      429,
      `Daily AI usage limit (${dailyLimit} requests) reached. Resets at midnight UTC.`
    );
  }

  await AuditLog.create({
    actorId: sellerTenantId,
    actorRole: 'USER',
    action: 'AI_USAGE',
    entityType: 'AI',
    entityId: feature,
    metadata: { requestedBy: actorUserId, feature },
  });

  return { usedToday: usedToday + 1, dailyLimit, remaining: dailyLimit - (usedToday + 1) };
}

// @desc    Dispatch structured JSON prompt to configured Gemini 2.0 Flash or OpenAI GPT-4o-mini API
// @layer   Service Helper
// @access  Internal
// Ye helper configured Gemini ya OpenAI JSON endpoint call karke structured AI suggestion parse karta hai.
async function callConfiguredLlm({ systemPrompt, userPrompt }) {
  if (env.geminiApiKey) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
      env.geminiApiKey
    )}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new ApiError(502, `Gemini API error (${response.status}): ${errText.slice(0, 180)}`);
    }
    const json = await response.json();
    const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    return { provider: 'gemini', data: JSON.parse(raw) };
  }

  if (env.openaiApiKey) {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.openaiApiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.4,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!response.ok) {
      const errText = await response.text();
      throw new ApiError(502, `OpenAI API error (${response.status}): ${errText.slice(0, 180)}`);
    }
    const json = await response.json();
    const raw = json?.choices?.[0]?.message?.content || '{}';
    return { provider: 'openai', data: JSON.parse(raw) };
  }

  return null;
}

// @desc    Return AI provider configuration status and seller's remaining daily AI quota
// @layer   Service
// @access  Private (Approved Seller / USE_AI Staff)
// Ye function ai service ke 'getAiServiceStatus' operation se related hai — AI readiness aur aaj ki remaining request quota return karta hai.
export async function getAiServiceStatus(sellerTenantId) {
  const providers = getProviderConfigStatus();
  const config = await PlatformConfig.findOne({ key: 'GLOBAL' }).select('aiDailyLimitPerSeller');
  const dailyLimit = config?.aiDailyLimitPerSeller || env.aiDailyLimit || 50;
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const usedToday = await AuditLog.countDocuments({
    actorId: sellerTenantId,
    action: 'AI_USAGE',
    createdAt: { $gte: startOfDay },
  });

  return {
    aiConfigured: providers.aiConfigured,
    geminiConfigured: providers.geminiConfigured,
    openaiConfigured: providers.openaiConfigured,
    usage: { usedToday, dailyLimit, remaining: Math.max(0, dailyLimit - usedToday) },
  };
}

// @desc    Generate honest En/Hi product listing copy (title, description, tags) strictly from seller notes
// @layer   Service
// @access  Private (Approved Seller / USE_AI Staff)
// Ye function ai service ke 'generateListingDraftWithAi' operation se related hai — seller ke notes se listing copy banata hai bina fake specs jode.
export async function generateListingDraftWithAi(sellerTenantId, actorUserId, payload) {
  const usage = await checkAndTrackAiUsage(sellerTenantId, actorUserId, 'listing_create');
  const {
    rawNotes = '',
    title = '',
    brand = '',
    model = '',
    condition = 'Good',
    category = '',
    language = 'en',
  } = payload;

  if (!env.geminiApiKey && !env.openaiApiKey) {
    throw new ApiError(
      503,
      'AI Listing Creator requires GEMINI_API_KEY or OPENAI_API_KEY configured on the backend.'
    );
  }

  const langInstruction = language === 'hi' ? 'Write output strings in clean natural Hindi (Devanagari).' : 'Write output strings in clear Indian marketplace English.';
  const result = await callConfiguredLlm({
    systemPrompt: `You are SWAYYSL's honest marketplace listing assistant. ${langInstruction} STRICT RULE: Never invent unverified specifications, condition, bills, or warranties not explicitly provided by the seller. Return strict JSON with keys: title, description, suggestedCategory, suggestedSubcategory, tags (string array), grammarNotes (string), confirmationRequired (boolean true).`,
    userPrompt: JSON.stringify({ rawNotes, title, brand, model, condition, category }),
  });

  return {
    provider: result.provider,
    confirmationRequired: true,
    usage,
    suggestion: result.data,
  };
}

// @desc    Recommend advisory resale price range from SWAYYSL comparable listings + optional AI narrative
// @layer   Service
// @access  Private (Approved Seller / USE_AI Staff)
// Ye function ai service ke 'advisePriceWithAi' operation se related hai — same category/brand ke comparable prices aur AI advisory range nikalta hai.
export async function advisePriceWithAi(sellerTenantId, actorUserId, payload) {
  const usage = await checkAndTrackAiUsage(sellerTenantId, actorUserId, 'price_advice');
  const { category, brand = '', condition = 'Good', ageOfProduct = '', askingPrice } = payload;

  const filter = {
    category,
    status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.SOLD] },
  };
  if (brand.trim()) {
    filter.brand = new RegExp(brand.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }

  const comparable = await Listing.find(filter)
    .select('price originalPrice condition ageOfProduct title status')
    .limit(40);

  const prices = comparable.map((c) => c.price).filter((p) => typeof p === 'number' && p > 0).sort((a, b) => a - b);

  let marketStats = null;
  if (prices.length >= 2) {
    const mid = Math.floor(prices.length / 2);
    const median =
      prices.length % 2 === 0 ? Math.round((prices[mid - 1] + prices[mid]) / 2) : prices[mid];
    const min = prices[0];
    const max = prices[prices.length - 1];
    marketStats = {
      comparableCount: prices.length,
      minPrice: min,
      medianPrice: median,
      maxPrice: max,
      recommendedLow: Math.round(median * 0.9),
      recommendedHigh: Math.round(median * 1.1),
      disclaimer:
        'Estimated range is derived purely from observed SWAYYSL listings and is not a guaranteed market price.',
    };
  }

  let aiNarrative = null;
  if (env.geminiApiKey || env.openaiApiKey) {
    const aiResp = await callConfiguredLlm({
      systemPrompt:
        'You are SWAYYSL Pricing Advisor. Explain suggested price range transparently based ONLY on provided comparable stats, condition, and age. Never present estimates as guaranteed market value. Return JSON with keys: recommendedRangeLabel, rationale, quickSaleTip.',
      userPrompt: JSON.stringify({
        category,
        brand,
        condition,
        ageOfProduct,
        askingPrice,
        marketStats,
      }),
    });
    aiNarrative = aiResp?.data || null;
  }

  if (!marketStats && !aiNarrative) {
    throw new ApiError(
      503,
      'Insufficient comparable SWAYYSL listings and no AI provider key configured for price advisory.'
    );
  }

  return {
    confirmationRequired: true,
    usage,
    marketStats,
    aiNarrative,
    disclaimer:
      'Recommended prices are advisory estimates only — never guaranteed market values.',
  };
}

// @desc    Detect duplicate catalog photos and return photo quality checklist / AI suggestions
// @layer   Service
// @access  Private (Approved Seller / USE_AI Staff)
// Ye function ai service ke 'analyzeListingImageWithAi' operation se related hai — duplicate images check karke photo improvement suggestions deta hai.
export async function analyzeListingImageWithAi(sellerTenantId, actorUserId, payload) {
  const usage = await checkAndTrackAiUsage(sellerTenantId, actorUserId, 'image_analyze');
  const { listingId, imageUrl = '' } = payload;

  let duplicateImageMatches = [];
  if (imageUrl) {
    duplicateImageMatches = await Listing.find({
      sellerId: sellerTenantId,
      ...(listingId ? { _id: { $ne: listingId } } : {}),
      'images.url': imageUrl,
    }).select('title status');
  }

  let targetListing = null;
  if (listingId) {
    targetListing = await Listing.findOne({ _id: listingId, sellerId: sellerTenantId });
    if (!targetListing) throw new ApiError(404, 'Listing not found');
  }

  if (!env.geminiApiKey && !env.openaiApiKey) {
    const imgCount = targetListing ? targetListing.images.length : imageUrl ? 1 : 0;
    return {
      provider: 'heuristic-metadata',
      aiConfigured: false,
      usage,
      duplicateImageMatches,
      checklist: {
        imageCount: imgCount,
        hasMultipleAngles: imgCount >= 3,
        improvements: [
          ...(imgCount < 3 ? ['Upload at least 3 photos (front, back, close-up).'] : []),
          ...(duplicateImageMatches.length
            ? ['This image URL already appears in another listing in your catalog.']
            : []),
          'Configure GEMINI_API_KEY or OPENAI_API_KEY on backend for automated visual inspection.',
        ],
      },
    };
  }

  const aiResp = await callConfiguredLlm({
    systemPrompt:
      'You are SWAYYSL Image Assistant. Based on provided listing photo metadata and duplicate scan, suggest photo improvements, ordering tips, and visible quality checks without fabricating unverified product attributes. Return JSON with keys: qualityAssessment, orderingSuggestion, improvements (array of strings), visibleChecks (array of strings).',
    userPrompt: JSON.stringify({
      title: targetListing?.title || '',
      category: targetListing?.category || '',
      imageCount: targetListing?.images?.length || (imageUrl ? 1 : 0),
      images: targetListing?.images || (imageUrl ? [{ url: imageUrl, isCover: true, order: 0 }] : []),
      duplicateCount: duplicateImageMatches.length,
    }),
  });

  return {
    provider: aiResp.provider,
    aiConfigured: true,
    confirmationRequired: true,
    usage,
    duplicateImageMatches,
    analysis: aiResp.data,
  };
}

// @desc    Identify low-performing seller listings and generate actionable conversion & boost advice
// @layer   Service
// @access  Private (Approved Seller / USE_AI Staff)
// Ye function ai service ke 'adviseSellerPerformance' operation se related hai — kam views/enquiries wale listings par सुधार tips aur AI coaching deta hai.
export async function adviseSellerPerformance(sellerTenantId, actorUserId) {
  const usage = await checkAndTrackAiUsage(sellerTenantId, actorUserId, 'performance_advice');
  const listings = await Listing.find({
    sellerId: sellerTenantId,
    status: { $in: [LISTING_STATUSES.ACTIVE, LISTING_STATUSES.DRAFT, LISTING_STATUSES.INACTIVE] },
  })
    .sort({ viewsCount: 1 })
    .limit(20);

  const underperforming = listings
    .filter((l) => (l.viewsCount || 0) < 5 || (l.qualityScore || 0) < 70 || (l.images || []).length < 2)
    .slice(0, 5)
    .map((l) => ({
      listingId: l._id,
      title: l.title,
      category: l.category,
      price: l.price,
      viewsCount: l.viewsCount,
      enquiriesCount: l.enquiriesCount,
      qualityScore: l.qualityScore,
      imageCount: l.images.length,
      actionableSignals: [
        ...((l.images || []).length < 3 ? ['Add more photos'] : []),
        ...((l.qualityScore || 0) < 75 ? ['Improve title/description/specs'] : []),
        ...((l.viewsCount || 0) >= 10 && (l.enquiriesCount || 0) === 0
          ? ['High views with 0 enquiries — review asking price']
          : []),
        ...(!l.activePromotion?.planKey && (l.viewsCount || 0) < 5
          ? ['Eligible for Top of Search / Featured promotion']
          : []),
      ],
    }));

  let aiSummary = null;
  if (env.geminiApiKey || env.openaiApiKey) {
    const aiResp = await callConfiguredLlm({
      systemPrompt:
        'You are SWAYYSL Seller Performance Coach. Based on real listing metrics below, output concrete JSON with keys: priorityFocus, titleSuggestions (array), pricingRecommendations (array), promotionOpportunities (array).',
      userPrompt: JSON.stringify({ underperforming }),
    });
    aiSummary = aiResp?.data || null;
  }

  return {
    confirmationRequired: true,
    usage,
    underperforming,
    aiSummary,
    aiConfigured: Boolean(env.geminiApiKey || env.openaiApiKey),
  };
}

// @desc    Draft 3 context-aware chat quick replies from recent buyer-seller conversation messages
// @layer   Service
// @access  Private (Approved Seller / USE_AI Staff)
// Ye function ai service ke 'suggestChatReplyWithAi' operation se related hai — conversation history padhkar seller ke liye 3 polite replies aur negotiation tip suggest karta hai.
export async function suggestChatReplyWithAi(sellerTenantId, actorUserId, payload) {
  const usage = await checkAndTrackAiUsage(sellerTenantId, actorUserId, 'chat_reply');
  const { conversationId, tone = 'professional', language = 'en' } = payload;

  const conv = await Conversation.findOne({
    _id: conversationId,
    sellerId: sellerTenantId,
  }).populate('listingId', 'title price negotiable condition');
  if (!conv) throw new ApiError(404, 'Conversation not found');

  const messages = await Message.find({ conversationId: conv._id })
    .sort({ createdAt: -1 })
    .limit(12);

  if (!env.geminiApiKey && !env.openaiApiKey) {
    throw new ApiError(
      503,
      'AI Buyer Assistant requires GEMINI_API_KEY or OPENAI_API_KEY configured on the backend.'
    );
  }

  const aiResp = await callConfiguredLlm({
    systemPrompt: `You are SWAYYSL AI Buyer Assistant helping a seller respond in ${
      language === 'hi' ? 'Hindi' : 'English'
    } (${tone} tone). Never make false warranty or condition promises. Return JSON with keys: conversationSummary (string), suggestedReplies (array of 3 concise reply strings), negotiationTip (string).`,
    userPrompt: JSON.stringify({
      listing: conv.listingId,
      recentMessages: messages.reverse().map((m) => ({
        senderIsSeller: m.senderId.toString() === sellerTenantId.toString(),
        text: m.text,
      })),
    }),
  });

  return {
    provider: aiResp.provider,
    confirmationRequired: true,
    usage,
    ...aiResp.data,
  };
}
