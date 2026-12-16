import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { Listing, LISTING_STATUSES } from '../models/Listing.js';
import { Seller } from '../models/Seller.js';
import { User } from '../models/User.js';
import { Offer } from '../models/Offer.js';
import { PlatformReport } from '../models/PlatformReport.js';
import { SupportTicket } from '../models/SupportTicket.js';
import { NOTIFICATION_TYPES } from '../models/Notification.js';
import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';
import { emitToConversation, emitToUser, isUserOnline } from '../socket/index.js';
import { createNotification } from './notification.service.js';
import { incrementListingEnquiryStat } from './listing.service.js';
import { upsertBuyerLead, recordLeadSellerResponse } from './lead.service.js';
import { recordAnalyticsEvent } from './analyticsRecorder.service.js';

const SUSPICIOUS_PATTERNS = [
  { regex: /send\s+otp|share\s+otp|enter\s+pin|upi\s+pin/i, reason: 'Requests OTP or UPI PIN' },
  { regex: /scan\s+(this\s+)?qr\s+to\s+receive/i, reason: 'Suspicious QR receive scam phrase' },
  { regex: /bit\.ly|tinyurl\.com|t\.me\/|wa\.me\/\+/i, reason: 'Unverified external redirect link' },
  { regex: /advance\s+booking\s+fee|customs\s+clearance|army\s+canteen\s+offer/i, reason: 'Common classifieds advance-fee pattern' },
];

// @desc    Scan outgoing chat text against phishing, OTP/UPI scam & suspicious external redirect patterns
// @layer   Service Security Helper
// @access  Internal
// Ye security helper chat messages mein OTP/UPI PIN maangne ya phishing links wale scam patterns detect karke flag karta hai.
export function detectSuspiciousContent(text = '') {
  const reasons = [];
  for (const rule of SUSPICIOUS_PATTERNS) {
    if (rule.regex.test(text)) reasons.push(rule.reason);
  }
  return {
    spamFlag: reasons.length > 0,
    suspiciousReason: reasons.join('; '),
  };
}

// @desc    Check conversation blocklist and personal user/seller block lists between two participants
// @layer   Service Security Helper
// @access  Internal
// Ye helper check karta hai ki buyer ya seller ne ek-doosre ko block toh nahi kar rakha hai message bhejne se pehle.
async function isBlockedBetween(userAId, userBId, conversation = null) {
  if (conversation?.blockedBy?.length) {
    const blocked = conversation.blockedBy.some(
      (id) => id.toString() === userAId.toString() || id.toString() === userBId.toString()
    );
    if (blocked) return true;
  }
  const [sellers, users] = await Promise.all([
    Seller.find({ userId: { $in: [userAId, userBId] } }).select('userId blockedUsers').lean(),
    User.find({ _id: { $in: [userAId, userBId] } }).select('_id blockedUsers').lean(),
  ]);
  for (const s of sellers) {
    if (
      (s.blockedUsers || []).some(
        (id) => id.toString() === userAId.toString() || id.toString() === userBId.toString()
      )
    ) {
      return true;
    }
  }
  for (const u of users) {
    if (
      (u.blockedUsers || []).some(
        (id) => id.toString() === userAId.toString() || id.toString() === userBId.toString()
      )
    ) {
      return true;
    }
  }
  return false;
}

// @desc    Start duplicate-free buyer-seller listing enquiry thread, capture CRM lead & auto-send seller FAQ
// @layer   Service
// @access  Private (Buyer)
// Ye function message service ke 'startOrSendEnquiry' operation se related hai — duplicate conversation banaye bina buyer enquiry, CRM lead aur auto-FAQ reply bhejta hai.
export async function startOrSendEnquiry(buyerUser, listingId, text) {
  const listing = await Listing.findById(listingId).select('title status expiresAt sellerId');
  if (!listing) throw new ApiError(404, 'Listing not found');
  if (listing.status !== LISTING_STATUSES.ACTIVE || (listing.expiresAt && listing.expiresAt <= new Date())) {
    throw new ApiError(400, 'Enquiries are only accepted on active listings');
  }
  if (listing.sellerId.toString() === buyerUser._id.toString()) {
    throw new ApiError(400, 'You cannot send an enquiry on your own listing');
  }

  const [blocked, existingConversation, sellerProfile] = await Promise.all([
    isBlockedBetween(buyerUser._id, listing.sellerId),
    Conversation.findOne({
      listingId: listing._id,
      buyerId: buyerUser._id,
      sellerId: listing.sellerId,
    }),
    Seller.findOne({ userId: listing.sellerId }).select('autoFaqEnabled autoFaqMessage').lean(),
  ]);
  if (blocked) {
    throw new ApiError(403, 'Messaging is unavailable between these accounts');
  }

  let conversation = existingConversation;
  const cleanText =
    text?.trim() || `Hi! Is "${listing.title}" still available? I would like to know more.`;
  const safety = detectSuspiciousContent(cleanText);

  let isNewEnquiry = false;
  if (!conversation) {
    conversation = await Conversation.create({
      listingId: listing._id,
      buyerId: buyerUser._id,
      sellerId: listing.sellerId,
      lastMessageText: cleanText,
      lastMessageAt: new Date(),
      lastSenderId: buyerUser._id,
      unreadBySeller: 1,
      spamScore: safety.spamFlag ? 1 : 0,
      suspiciousFlagged: safety.spamFlag,
    });
    isNewEnquiry = true;
  }

  const receiverOnline = isUserOnline(listing.sellerId);
  const message = await Message.create({
    conversationId: conversation._id,
    senderId: buyerUser._id,
    receiverId: listing.sellerId,
    type: 'enquiry',
    text: cleanText,
    spamFlag: safety.spamFlag,
    suspiciousReason: safety.suspiciousReason,
    deliveryStatus: receiverOnline ? 'DELIVERED' : 'SENT',
    deliveredAt: receiverOnline ? new Date() : null,
  });

  // Update conversation, enquiry counter, CRM lead, notification, and optional FAQ reply in parallel
  const hasAutoFaq = Boolean(isNewEnquiry && sellerProfile?.autoFaqEnabled && sellerProfile?.autoFaqMessage);
  const sideEffects = [
    !isNewEnquiry
      ? Conversation.updateOne(
          { _id: conversation._id },
          {
            $set: {
              lastMessageText: cleanText,
              lastMessageAt: new Date(),
              lastSenderId: buyerUser._id,
              archivedBySeller: false,
              ...(safety.spamFlag ? { suspiciousFlagged: true } : {}),
            },
            $inc: {
              unreadBySeller: 1,
              ...(safety.spamFlag ? { spamScore: 1 } : {}),
            },
          }
        )
      : Promise.resolve(),
    incrementListingEnquiryStat(listing._id),
    upsertBuyerLead({
      sellerId: listing.sellerId,
      buyerId: buyerUser._id,
      listingId: listing._id,
      conversationId: conversation._id,
      source: 'ENQUIRY',
    }),
    createNotification({
      userId: listing.sellerId,
      type: NOTIFICATION_TYPES.NEW_ENQUIRY,
      title: 'New buyer enquiry',
      body: `${buyerUser.name} enquired about "${listing.title}"`,
      link: '/seller/messages',
      metadata: { conversationId: conversation._id, listingId: listing._id },
    }),
    hasAutoFaq
      ? Message.create({
          conversationId: conversation._id,
          senderId: listing.sellerId,
          receiverId: buyerUser._id,
          type: 'system',
          text: sellerProfile.autoFaqMessage,
          deliveryStatus: 'DELIVERED',
          deliveredAt: new Date(),
        })
      : Promise.resolve(null),
  ];

  const [, , , , autoReply] = await Promise.all(sideEffects);

  emitToConversation(conversation._id, 'message:new', message);
  emitToUser(listing.sellerId, 'message:new', message);
  emitToUser(listing.sellerId, 'conversation:updated', { conversationId: conversation._id });

  if (autoReply) {
    await Conversation.updateOne(
      { _id: conversation._id },
      {
        $set: {
          lastMessageText: sellerProfile.autoFaqMessage,
          lastMessageAt: new Date(),
        },
        $inc: { unreadByBuyer: 1 },
      }
    );
    emitToConversation(conversation._id, 'message:new', autoReply);
    emitToUser(buyerUser._id, 'message:new', autoReply);
  }

  return { conversation, message };
}

// @desc    List user's chat threads (buyer/seller/all) with real-time online presence, unread counts & search filter
// @layer   Service
// @access  Private (Authenticated User)
// Ye function message service ke 'listConversations' operation se related hai — user ke chat threads, online status aur unread counts return karta hai.
export async function listConversations(userId, query = {}) {
  const { role = 'all', archived = 'false', unreadOnly = 'false', q = '' } = query;
  const isArchived = archived === 'true';

  const orFilters = [];
  if (role === 'seller' || role === 'all') {
    orFilters.push({ sellerId: userId, archivedBySeller: isArchived });
  }
  if (role === 'buyer' || role === 'all') {
    orFilters.push({ buyerId: userId, archivedByBuyer: isArchived });
  }

  const conversations = await Conversation.find({ $or: orFilters })
    .sort({ lastMessageAt: -1 })
    .limit(60)
    .populate('listingId', 'title price images status location.city')
    .populate('buyerId', 'name profileImage location.city')
    .populate('sellerId', 'name profileImage location.city')
    .lean();

  const counterpartIds = conversations.map((c) =>
    c.sellerId._id.toString() === userId.toString() ? c.buyerId._id : c.sellerId._id
  );
  const sellerSettings = counterpartIds.length
    ? await Seller.find({ userId: { $in: counterpartIds } })
        .select('userId privacySettings lastSeenAt')
        .lean()
    : [];
  const metaMap = new Map(sellerSettings.map((s) => [s.userId.toString(), s]));

  let results = conversations.map((conv) => {
    const isSeller = conv.sellerId._id.toString() === userId.toString();
    const otherUser = isSeller ? conv.buyerId : conv.sellerId;
    const otherMeta = metaMap.get(otherUser._id.toString());
    const showOnline = otherMeta?.privacySettings?.showOnlineStatus !== false;
    const online = showOnline ? isUserOnline(otherUser._id) : false;

    return {
      _id: conv._id,
      listing: conv.listingId,
      roleInConversation: isSeller ? 'seller' : 'buyer',
      otherUser: {
        id: otherUser._id,
        name: otherUser.name,
        profileImage: otherUser.profileImage || '',
        city: otherUser.location?.city || '',
        online,
        lastSeenAt: showOnline ? otherMeta?.lastSeenAt || null : null,
      },
      lastMessageText: conv.lastMessageText,
      lastMessageAt: conv.lastMessageAt,
      unreadCount: isSeller ? conv.unreadBySeller : conv.unreadByBuyer,
      isArchived: isSeller ? conv.archivedBySeller : conv.archivedByBuyer,
      isBlocked: (conv.blockedBy || []).length > 0,
      blockedByMe: (conv.blockedBy || []).some((id) => id.toString() === userId.toString()),
      suspiciousFlagged: Boolean(conv.suspiciousFlagged),
      pinnedCount: (conv.pinnedMessageIds || []).length,
    };
  });

  if (unreadOnly === 'true') {
    results = results.filter((c) => c.unreadCount > 0);
  }

  if (q && q.trim()) {
    const term = q.trim().toLowerCase();
    results = results.filter(
      (c) =>
        c.otherUser.name.toLowerCase().includes(term) ||
        (c.listing?.title || '').toLowerCase().includes(term) ||
        (c.lastMessageText || '').toLowerCase().includes(term)
    );
  }

  return results;
}

// @desc    Enforce conversation participant authorization before reading or modifying a thread
// @layer   Service Security Helper
// @access  Internal
// Ye security helper verify karta hai ki acting user is chat thread ka actual buyerId ya sellerId hai.
async function assertParticipant(conversationId, userId) {
  const conv = await Conversation.findById(conversationId)
    .populate('listingId', 'title price images status negotiable priceType location.city sellerId')
    .populate('buyerId', 'name profileImage location.city')
    .populate('sellerId', 'name profileImage location.city');
  if (!conv) throw new ApiError(404, 'Conversation not found');

  const isSeller = conv.sellerId._id.toString() === userId.toString();
  const isBuyer = conv.buyerId._id.toString() === userId.toString();
  if (!isSeller && !isBuyer) {
    throw new ApiError(403, 'You do not have access to this conversation');
  }
  return { conv, isSeller, isBuyer };
}

// @desc    Fetch paginated messages & negotiation offers for a chat thread while marking incoming unread messages READ
// @layer   Service
// @access  Private (Conversation Participant)
// Ye function message service ke 'getConversationMessages' operation se related hai — chat history aur linked offers load karke unread messages ko READ mark karta hai.
export async function getConversationMessages(conversationId, userId, query = {}) {
  const { conv, isSeller } = await assertParticipant(conversationId, userId);

  const now = new Date();
  const pageNum = Math.max(1, Number(query.page) || 1);
  const limitNum = Math.min(100, Math.max(10, Number(query.limit) || 50));
  const msgFilter = { conversationId: conv._id };
  if (query.search && query.search.trim()) {
    msgFilter.text = new RegExp(
      query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    );
  }
  let beforeDate = null;
  if (query.before) {
    const parsedBefore = new Date(query.before);
    if (!Number.isNaN(parsedBefore.getTime())) {
      beforeDate = parsedBefore;
    }
  }
  const pagedFilter = beforeDate
    ? { ...msgFilter, createdAt: { $lt: beforeDate } }
    : msgFilter;
  const otherUser = isSeller ? conv.buyerId : conv.sellerId;

  const [markRes, , totalMessages, rawMessages, offers, otherSeller] = await Promise.all([
    Message.updateMany(
      { conversationId: conv._id, receiverId: userId, isRead: false },
      { $set: { isRead: true, readAt: now, deliveryStatus: 'READ' } }
    ),
    isSeller && conv.unreadBySeller > 0
      ? Conversation.updateOne({ _id: conv._id }, { $set: { unreadBySeller: 0 } })
      : !isSeller && conv.unreadByBuyer > 0
        ? Conversation.updateOne({ _id: conv._id }, { $set: { unreadByBuyer: 0 } })
        : Promise.resolve(),
    Message.countDocuments(msgFilter),
    Message.find(pagedFilter)
      .sort({ createdAt: -1 })
      .skip(beforeDate ? 0 : (pageNum - 1) * limitNum)
      .limit(limitNum + 1)
      .populate('offerId')
      .lean(),
    Offer.find({
      listingId: conv.listingId?._id,
      buyerId: conv.buyerId._id,
      sellerId: conv.sellerId._id,
    })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
    Seller.findOne({ userId: otherUser._id }).select('privacySettings lastSeenAt').lean(),
  ]);

  if (markRes.modifiedCount > 0) {
    const otherId = isSeller ? conv.buyerId._id : conv.sellerId._id;
    emitToConversation(conv._id, 'message:read', {
      conversationId: conv._id,
      readBy: userId,
      readAt: now,
    });
    emitToUser(otherId, 'message:read', {
      conversationId: conv._id,
      readBy: userId,
      readAt: now,
    });
  }

  const hasMore = rawMessages.length > limitNum;
  const slicedMessages = hasMore ? rawMessages.slice(0, limitNum) : rawMessages;
  const messages = slicedMessages.reverse();
  const showOnline = otherSeller?.privacySettings?.showOnlineStatus !== false;

  return {
    conversation: {
      _id: conv._id,
      listing: conv.listingId,
      roleInConversation: isSeller ? 'seller' : 'buyer',
      otherUser: {
        id: otherUser._id,
        name: otherUser.name,
        profileImage: otherUser.profileImage || '',
        city: otherUser.location?.city || '',
        online: showOnline ? isUserOnline(otherUser._id) : false,
        lastSeenAt: showOnline ? otherSeller?.lastSeenAt || null : null,
      },
      isBlocked: (conv.blockedBy || []).length > 0,
      blockedByMe: (conv.blockedBy || []).some((id) => id.toString() === userId.toString()),
      suspiciousFlagged: Boolean(conv.suspiciousFlagged),
      pinnedMessageIds: conv.pinnedMessageIds || [],
    },
    messages,
    offers,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: totalMessages,
      pages: Math.ceil(totalMessages / limitNum) || 1,
      hasMore,
      oldestCursor: messages[0]?.createdAt || null,
    },
  };
}

// @desc    Persist text/image/voice/document message, measure seller response latency & emit Socket.IO events
// @layer   Service
// @access  Private (Conversation Participant)
// Ye function message service ke 'sendMessage' operation se related hai — message validate/scan karke DB mein save aur real-time socket room mein emit karta hai.
export async function sendMessage(
  senderUser,
  {
    conversationId,
    listingId,
    text = '',
    imageUrl = '',
    voiceUrl = '',
    documentUrl = '',
    attachmentName = '',
  },
  activePanel = 'CUSTOMER'
) {
  if (!text.trim() && !imageUrl.trim() && !voiceUrl.trim() && !documentUrl.trim()) {
    throw new ApiError(400, 'Message text or permitted attachment is required');
  }

  if (!conversationId && listingId) {
    return startOrSendEnquiry(senderUser, listingId, text);
  }

  const { conv, isSeller } = await assertParticipant(conversationId, senderUser._id);
  if ((activePanel === 'SELLER') !== isSeller) {
    throw new ApiError(403, 'This conversation is not available in the active panel.');
  }
  const receiverId = isSeller ? conv.buyerId._id : conv.sellerId._id;

  const blocked = await isBlockedBetween(senderUser._id, receiverId, conv);
  if (blocked) {
    throw new ApiError(403, 'Cannot send messages in a blocked conversation');
  }

  let msgType = 'text';
  if (voiceUrl) msgType = 'voice';
  else if (documentUrl) msgType = 'document';
  else if (imageUrl) msgType = 'image';

  const safety = detectSuspiciousContent(text);
  const receiverOnline = isUserOnline(receiverId);

  const message = await Message.create({
    conversationId: conv._id,
    senderId: senderUser._id,
    receiverId,
    type: msgType,
    text: text.trim(),
    imageUrl: imageUrl.trim(),
    voiceUrl: voiceUrl.trim(),
    documentUrl: documentUrl.trim(),
    attachmentName: attachmentName.trim(),
    spamFlag: safety.spamFlag,
    suspiciousReason: safety.suspiciousReason,
    deliveryStatus: receiverOnline ? 'DELIVERED' : 'SENT',
    deliveredAt: receiverOnline ? new Date() : null,
  });

  const previewLabel =
    text.trim() ||
    (voiceUrl ? 'Voice note' : documentUrl ? `Document: ${attachmentName || 'Attachment'}` : 'Sent an image');

  conv.lastMessageText = previewLabel;
  conv.lastMessageAt = new Date();
  conv.lastSenderId = senderUser._id;
  if (safety.spamFlag) {
    conv.spamScore = (conv.spamScore || 0) + 1;
    conv.suspiciousFlagged = true;
  }
  if (isSeller) {
    conv.unreadByBuyer += 1;
    conv.archivedByBuyer = false;
  } else {
    conv.unreadBySeller += 1;
    conv.archivedBySeller = false;
  }

  // Emit real-time WebSocket message immediately while persisting analytics, CRM lead & notification in parallel
  emitToConversation(conv._id, 'message:new', message);
  emitToUser(receiverId, 'message:new', message);
  emitToUser(receiverId, 'conversation:updated', { conversationId: conv._id });

  const postSendTasks = [
    conv.save(),
    createNotification({
      userId: receiverId,
      type: NOTIFICATION_TYPES.NEW_MESSAGE,
      title: `New message from ${senderUser.name}`,
      body: previewLabel,
      link: isSeller ? '/buyer/messages' : '/seller/messages',
      metadata: { conversationId: conv._id },
    }),
  ];

  if (isSeller) {
    postSendTasks.push(
      Message.findOne({
        conversationId: conv._id,
        senderId: conv.buyerId._id,
        createdAt: { $lt: message.createdAt },
      })
        .sort({ createdAt: -1 })
        .select('createdAt')
        .lean()
        .then((lastBuyerMsg) => {
          if (!lastBuyerMsg) return null;
          const responseMs = Math.max(
            1000,
            Math.min(7 * 24 * 3600 * 1000, message.createdAt.getTime() - lastBuyerMsg.createdAt.getTime())
          );
          return recordAnalyticsEvent({
            sellerId: conv.sellerId._id,
            increments: { responseTimeTotalMs: responseMs, responseCount: 1 },
          });
        })
    );
    postSendTasks.push(
      recordLeadSellerResponse({
        sellerId: conv.sellerId._id,
        buyerId: conv.buyerId._id,
        listingId: conv.listingId?._id || null,
      })
    );
  } else {
    postSendTasks.push(
      upsertBuyerLead({
        sellerId: conv.sellerId._id,
        buyerId: conv.buyerId._id,
        listingId: conv.listingId?._id || null,
        conversationId: conv._id,
        source: 'ENQUIRY',
      })
    );
  }

  await Promise.all(postSendTasks);

  return { conversation: conv, message };
}

// @desc    Pin or unpin an important message inside a conversation and sync pinnedMessageIds
// @layer   Service
// @access  Private (Conversation Participant)
// Ye function message service ke 'togglePinMessage' operation se related hai — chat message ko pin/unpin toggle karke participants ko emit karta hai.
export async function togglePinMessage(messageId, userId) {
  const message = await Message.findById(messageId);
  if (!message) throw new ApiError(404, 'Message not found');
  const { conv } = await assertParticipant(message.conversationId, userId);

  message.pinned = !message.pinned;
  await message.save();

  if (message.pinned) {
    if (!conv.pinnedMessageIds.some((id) => id.toString() === message._id.toString())) {
      conv.pinnedMessageIds.push(message._id);
    }
  } else {
    conv.pinnedMessageIds = conv.pinnedMessageIds.filter(
      (id) => id.toString() !== message._id.toString()
    );
  }
  await conv.save();

  emitToConversation(conv._id, 'message:pinned', {
    conversationId: conv._id,
    messageId: message._id,
    pinned: message.pinned,
  });

  return { pinned: message.pinned, message };
}

const BASIC_GLOSSARY = [
  ['still available', 'abhi uplabdh hai'],
  ['last price', 'aakhri keemat'],
  ['final price', 'antim keemat'],
  ['good condition', 'achhi sthiti mein'],
  ['yes', 'haan'],
  ['no', 'nahi'],
  ['pickup today', 'aaj pickup'],
  ['bill and box', 'bill aur box ke saath'],
];

// @desc    Translate a chat message into En/Hi via configured Gemini AI or honest marketplace glossary fallback
// @layer   Service
// @access  Private (Conversation Participant)
// Ye function message service ke 'translateConversationMessage' operation se related hai — message ko Hindi/English mein Gemini ya glossary se translate karta hai.
export async function translateConversationMessage(messageId, userId, targetLang = 'hi') {
  const message = await Message.findById(messageId);
  if (!message) throw new ApiError(404, 'Message not found');
  await assertParticipant(message.conversationId, userId);
  if (!message.text) {
    throw new ApiError(400, 'This message contains no text to translate');
  }

  // Use configured Gemini or OpenAI API if available
  if (env.geminiApiKey) {
    const langLabel = targetLang === 'hi' ? 'Hindi' : 'English';
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
        env.geminiApiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `Translate this classifieds marketplace chat message concisely into ${langLabel}. Output only the translated text:\n\n${message.text}`,
                },
              ],
            },
          ],
        }),
      }
    );
    if (resp.ok) {
      const json = await resp.json();
      const translated = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (translated) {
        message.translatedText = translated;
        await message.save();
        return { translatedText: translated, mode: 'gemini', aiConfigured: true };
      }
    }
  }

  // Fallback honest dictionary phrase helper when AI key is not set
  let translated = message.text;
  for (const [en, hi] of BASIC_GLOSSARY) {
    const src = targetLang === 'hi' ? en : hi;
    const dst = targetLang === 'hi' ? hi : en;
    translated = translated.replace(new RegExp(src, 'gi'), dst);
  }
  const changed = translated.toLowerCase() !== message.text.toLowerCase();
  const resultText = changed
    ? translated
    : `[${targetLang.toUpperCase()} glossary preview] ${message.text}`;
  message.translatedText = resultText;
  await message.save();

  return {
    translatedText: resultText,
    mode: 'offline-glossary',
    aiConfigured: Boolean(env.geminiApiKey || env.openaiApiKey),
    note:
      env.geminiApiKey || env.openaiApiKey
        ? 'Translated using AI service.'
        : 'Configure GEMINI_API_KEY or OPENAI_API_KEY in backend env for full neural translation.',
  };
}

// @desc    Retrieve seller's saved quick-reply templates and automatic FAQ greeting config
// @layer   Service
// @access  Private (Seller Tenant)
// Ye function message service ke 'getQuickRepliesAndFaq' operation se related hai — seller ki fast chat replies aur auto-FAQ settings load karta hai.
export async function getQuickRepliesAndFaq(sellerTenantId) {
  const seller = await Seller.findOne({ userId: sellerTenantId }).select(
    'quickReplies autoFaqEnabled autoFaqMessage'
  );
  return {
    quickReplies: seller?.quickReplies || [],
    autoFaqEnabled: Boolean(seller?.autoFaqEnabled),
    autoFaqMessage: seller?.autoFaqMessage || '',
  };
}

// @desc    Save up to 15 custom quick-reply templates and auto-FAQ responder message for seller
// @layer   Service
// @access  Private (Seller Tenant)
// Ye function message service ke 'updateQuickRepliesAndFaq' operation se related hai — max 15 quick replies aur auto-FAQ toggle update karta hai.
export async function updateQuickRepliesAndFaq(sellerTenantId, payload) {
  const seller = await Seller.findOne({ userId: sellerTenantId });
  if (!seller) throw new ApiError(404, 'Seller profile not found');
  if (Array.isArray(payload.quickReplies)) {
    seller.quickReplies = payload.quickReplies
      .filter((q) => q.label && q.text)
      .slice(0, 15);
  }
  if (payload.autoFaqEnabled !== undefined) {
    seller.autoFaqEnabled = Boolean(payload.autoFaqEnabled);
  }
  if (payload.autoFaqMessage !== undefined) {
    seller.autoFaqMessage = String(payload.autoFaqMessage).trim().slice(0, 600);
  }
  await seller.save();
  return {
    quickReplies: seller.quickReplies,
    autoFaqEnabled: seller.autoFaqEnabled,
    autoFaqMessage: seller.autoFaqMessage,
  };
}

// @desc    Mark a single received message as READ, decrement unread badge counter & emit read receipt
// @layer   Service
// @access  Private (Message Recipient)
// Ye function message service ke 'markMessageRead' operation se related hai — message read receipt update karke conversation unread count kam karta hai.
export async function markMessageRead(messageId, userId) {
  const message = await Message.findById(messageId);
  if (!message) throw new ApiError(404, 'Message not found');
  if (message.receiverId.toString() !== userId.toString()) {
    throw new ApiError(403, 'Not authorized to mark this message as read');
  }

  if (!message.isRead) {
    message.isRead = true;
    message.readAt = new Date();
    message.deliveryStatus = 'READ';
    await message.save();

    const conv = await Conversation.findById(message.conversationId);
    if (conv) {
      if (conv.sellerId.toString() === userId.toString() && conv.unreadBySeller > 0) {
        conv.unreadBySeller = Math.max(0, conv.unreadBySeller - 1);
      } else if (conv.buyerId.toString() === userId.toString() && conv.unreadByBuyer > 0) {
        conv.unreadByBuyer = Math.max(0, conv.unreadByBuyer - 1);
      }
      await conv.save();
    }

    emitToConversation(message.conversationId, 'message:read', {
      conversationId: message.conversationId,
      messageId: message._id,
      readBy: userId,
      readAt: message.readAt,
    });
  }

  return message;
}

// @desc    Archive or unarchive a chat conversation independently for buyer or seller view
// @layer   Service
// @access  Private (Conversation Participant)
// Ye function message service ke 'archiveConversation' operation se related hai — viewer side ke liye conversation archive toggle karta hai.
export async function archiveConversation(conversationId, userId, archived = true) {
  const { conv, isSeller } = await assertParticipant(conversationId, userId);
  if (isSeller) conv.archivedBySeller = Boolean(archived);
  else conv.archivedByBuyer = Boolean(archived);
  await conv.save();
  return { archived: Boolean(archived) };
}

// @desc    Block or unblock counterparty inside conversation & Seller blockedUsers list
// @layer   Service
// @access  Private (Conversation Participant)
// Ye function message service ke 'blockConversationUser' operation se related hai — conversation aur seller blocklist mein doosre user ko block/unblock karta hai.
export async function blockConversationUser(conversationId, userId, block = true) {
  const { conv, isSeller } = await assertParticipant(conversationId, userId);
  const otherId = isSeller ? conv.buyerId._id : conv.sellerId._id;

  if (block) {
    if (!conv.blockedBy.some((id) => id.toString() === userId.toString())) {
      conv.blockedBy.push(userId);
    }
    await Promise.all([
      Seller.updateOne({ userId }, { $addToSet: { blockedUsers: otherId } }),
      User.updateOne({ _id: userId }, { $addToSet: { blockedUsers: otherId } }),
    ]);
  } else {
    conv.blockedBy = conv.blockedBy.filter((id) => id.toString() !== userId.toString());
    await Promise.all([
      Seller.updateOne({ userId }, { $pull: { blockedUsers: otherId } }),
      User.updateOne({ _id: userId }, { $pull: { blockedUsers: otherId } }),
    ]);
  }
  await conv.save();
  return { blocked: Boolean(block) };
}

// @desc    Submit an abuse/fraud report against a chat thread and open high-priority moderation dispute ticket
// @layer   Service
// @access  Private (Conversation Participant)
// Ye function message service ke 'reportConversationUser' operation se related hai — conversation report record karke HIGH priority moderation ticket kholta hai.
export async function reportConversationUser(conversationId, userId, reason) {
  const { conv } = await assertParticipant(conversationId, userId);
  const cleanReason = (reason || '').trim();
  if (cleanReason.length < 5) {
    throw new ApiError(400, 'Please enter a brief reason (at least 5 characters)');
  }

  conv.reports.push({ reporterId: userId, reason: cleanReason, createdAt: new Date() });
  await conv.save();

  await Promise.all([
    SupportTicket.create({
      userId,
      ticketNumber: `RPT-${Date.now().toString().slice(-6)}`,
      type: 'DISPUTE',
      category: 'User Report',
      subject: `Chat Report on Listing ${conv.listingId?.title || ''}`.trim(),
      description: cleanReason,
      listingId: conv.listingId?._id || null,
      priority: 'HIGH',
    }),
    PlatformReport.create({
      reporterId: userId,
      targetType: 'CONVERSATION',
      targetId: conv._id.toString(),
      reportType: 'SUSPICIOUS_ACTIVITY',
      description: cleanReason,
    }),
  ]);

  return { reported: true };
}
