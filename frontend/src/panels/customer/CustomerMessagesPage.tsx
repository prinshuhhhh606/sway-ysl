import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  Ban,
  Check,
  CheckCheck,
  FileText,
  Flag,
  Handshake,
  ImagePlus,
  Languages,
  MessageSquare,
  Mic,
  Package,
  Pin,
  Search,
  Send,
  ShoppingBag,
  Square,
  Store,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { usePageMeta } from '../../utils/usePageMeta';
import { compressImageFile } from '../../utils/imageCompressor';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import { DealConversationPanel } from '../../components/common/DealConversationPanel';
import {
  ConfirmModal,
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { ConversationItem, DealItem, MessageItem, OfferItem } from '../../types/seller.types';

function formatMessageTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function mergeUniqueMessages(current: MessageItem[], incoming: MessageItem[]): MessageItem[] {
  const seen = new Set<string>();
  return [...current, ...incoming].filter((message) => {
    if (seen.has(message._id)) return false;
    seen.add(message._id);
    return true;
  });
}

export function CustomerMessagesPage({ mode = 'all' }: { mode?: 'all' | 'seller-chats' }) {
  usePageMeta({
    title: mode === 'seller-chats' ? 'My Seller Chats · SWAYYSL' : 'Messages · SWAYYSL',
    description: 'Real-time buyer-to-seller messaging, attachments, price offers, and chat controls.',
  });

  const { user } = useAuth();
  const navigate = useNavigate();
  const { pushToast } = useCustomerToast();
  const {
    socket,
    onlineUserIds,
    lastSeenByUser,
    typingByConversation,
    soundEnabled,
    setSoundEnabled,
    refreshBadges,
    onIncomingMessage,
    onDeliveryUpdated,
    onPinUpdated,
    onOfferUpdated,
    onDealUpdated,
  } = useSellerSocket();
  const [searchParams, setSearchParams] = useSearchParams();

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState(searchParams.get('conversation') || '');
  const [activeConv, setActiveConv] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [deals, setDeals] = useState<DealItem[]>([]);
  const [proceedingBuy, setProceedingBuy] = useState(false);
  const proceedingBuyLock = useRef(false);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const activeConvIdRef = useRef(activeConvId);
  activeConvIdRef.current = activeConvId;
  const msgSearchRef = useRef(msgSearch);
  msgSearchRef.current = msgSearch;
  const socketRef = useRef(socket);
  socketRef.current = socket;

  // Quick Offer Modal inside conversation
  const [offerModalOpen, setOfferModalOpen] = useState(false);
  const [offerPrice, setOfferPrice] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [submittingOffer, setSubmittingOffer] = useState(false);

  // Confirm block & Report modal
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reporting, setReporting] = useState(false);

  const loadConversations = useCallback(async () => {
    setError('');
    try {
      const res = await sellerApi.getConversations({
        role: 'buyer',
        archived: showArchived ? 'true' : 'false',
        unreadOnly: unreadOnly ? 'true' : undefined,
        q: searchQuery.trim() || undefined,
      });
      const list = res.data.data.conversations || [];
      setConversations(list);
      if (!activeConvIdRef.current && list.length > 0) {
        setActiveConvId(list[0]._id);
      }
    } catch (err) {
      setError(extractApiError(err, 'Unable to load conversations.'));
    } finally {
      setLoadingList(false);
    }
  }, [showArchived, unreadOnly, searchQuery]);

  const loadMessages = useCallback(
    async (convId: string) => {
      if (!convId) return;
      setLoadingThread(true);
      try {
        const res = await sellerApi.getConversationMessages(convId, {
          search: msgSearchRef.current.trim() || undefined,
        });
        setActiveConv(res.data.data.conversation);
        setMessages(mergeUniqueMessages([], res.data.data.messages || []));
        setOffers(res.data.data.offers || []);
        socketRef.current?.emit('conversation:join', convId);
        refreshBadges();
      } catch (err) {
        pushToast(extractApiError(err, 'Could not load conversation messages.'), 'error');
      } finally {
        setLoadingThread(false);
      }
    },
    [refreshBadges, pushToast]
  );

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    const paramConv = searchParams.get('conversation');
    if (paramConv && paramConv !== activeConvId) {
      setActiveConvId(paramConv);
    }
  }, [searchParams, activeConvId]);

  useEffect(() => {
    if (activeConvId) {
      loadMessages(activeConvId);
    } else {
      setActiveConv(null);
      setMessages([]);
      setOffers([]);
      setDeals([]);
    }
  }, [activeConvId, msgSearch, loadMessages]);

  useEffect(() => {
    if (socket && activeConvId) {
      socket.emit('conversation:join', activeConvId);
    }
  }, [socket, activeConvId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    const unsubMsg = onIncomingMessage((msg) => {
      if (msg.conversationId === activeConvIdRef.current) {
        setMessages((prev) => mergeUniqueMessages(prev, [msg]));
        if (msg.receiverId === user?.id) {
          sellerApi.markMessageRead(msg._id).catch(() => {});
        }
      }
      loadConversations();
    });

    const unsubDel = onDeliveryUpdated((u) => {
      if (u.conversationId === activeConvIdRef.current) {
        setMessages((prev) =>
          prev.map((m) => (m._id === u.messageId ? { ...m, deliveryStatus: u.deliveryStatus } : m))
        );
      }
    });

    const unsubPin = onPinUpdated((u) => {
      if (u.conversationId === activeConvIdRef.current) {
        setMessages((prev) =>
          prev.map((m) => (m._id === u.messageId ? { ...m, pinned: u.pinned } : m))
        );
      }
    });

    const unsubOffer = onOfferUpdated(() => {
      const currentConv = activeConvIdRef.current;
      if (currentConv) {
        sellerApi
          .getConversationMessages(currentConv, {
            search: msgSearchRef.current.trim() || undefined,
          })
          .then((res) => {
            setActiveConv(res.data.data.conversation);
            setOffers(res.data.data.offers || []);
            setMessages(mergeUniqueMessages([], res.data.data.messages || []));
          })
          .catch(() => {});
      }
    });

    const unsubDeal = onDealUpdated((u) => {
      const currentConv = activeConvIdRef.current;
      if (currentConv && (!u.conversationId || u.conversationId === currentConv)) {
        sellerApi
          .getConversationMessages(currentConv, {
            search: msgSearchRef.current.trim() || undefined,
          })
          .then((res) => {
            setActiveConv(res.data.data.conversation);
            setOffers(res.data.data.offers || []);
          })
          .catch(() => {});
      }
    });

    return () => {
      unsubMsg();
      unsubDel();
      unsubPin();
      unsubOffer();
      unsubDeal();
    };
  }, [
    onIncomingMessage,
    onDeliveryUpdated,
    onPinUpdated,
    onOfferUpdated,
    onDealUpdated,
    user?.id,
    loadConversations,
  ]);

  const sellerDirectory = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; city: string; online: boolean; count: number; lastConvId: string }
    >();
    conversations.forEach((c) => {
      const sid = c.otherUser?.id;
      if (!sid) return;
      const existing = map.get(sid);
      if (!existing) {
        map.set(sid, {
          id: sid,
          name: c.otherUser.name || 'Seller',
          city: c.otherUser.city || '',
          online: Boolean(c.otherUser.online || onlineUserIds.has(sid)),
          count: 1,
          lastConvId: c._id,
        });
      } else {
        existing.count += 1;
      }
    });
    return Array.from(map.values());
  }, [conversations, onlineUserIds]);

  const handleSelectConv = (convId: string) => {
    setActiveConvId(convId);
    setSearchParams({ conversation: convId });
  };

  const handleTextChange = (val: string) => {
    setText(val);
    if (activeConvId && socket) {
      socket.emit('typing', {
        conversationId: activeConvId,
        isTyping: Boolean(val.trim()),
      });
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !text.trim() || sending) return;
    setSending(true);
    try {
      const res = await sellerApi.sendMessage({
        conversationId: activeConvId,
        text: text.trim(),
      });
      setMessages((prev) => mergeUniqueMessages(prev, [res.data.data.message]));
      setText('');
      socket?.emit('typing', { conversationId: activeConvId, isTyping: false });
      loadConversations();
    } catch (err) {
      pushToast(extractApiError(err, 'Could not send message.'), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleUploadImage = async (file: File | undefined) => {
    if (!file || !activeConvId) return;
    try {
      const compressed = await compressImageFile(file);
      const up = await sellerApi.uploadChatImage(compressed);
      const sent = await sellerApi.sendMessage({
        conversationId: activeConvId,
        imageUrl: up.data.data.url,
        text: text.trim(),
      });
      setMessages((prev) => mergeUniqueMessages(prev, [sent.data.data.message]));
      setText('');
      loadConversations();
    } catch (err) {
      pushToast(extractApiError(err, 'Failed to upload image.'), 'error');
    }
  };

  const handleUploadDocument = async (file: File | undefined) => {
    if (!file || !activeConvId) return;
    try {
      const up = await sellerApi.uploadChatDocument(file);
      const sent = await sellerApi.sendMessage({
        conversationId: activeConvId,
        documentUrl: up.data.data.url,
        attachmentName: up.data.data.originalName || file.name,
      });
      setMessages((prev) => mergeUniqueMessages(prev, [sent.data.data.message]));
      loadConversations();
    } catch (err) {
      pushToast(extractApiError(err, 'Failed to upload document.'), 'error');
    }
  };

  const handleToggleVoiceRecord = async () => {
    if (!activeConvId) return;
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const voiceFile = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
        try {
          const up = await sellerApi.uploadChatVoice(voiceFile);
          const sent = await sellerApi.sendMessage({
            conversationId: activeConvId,
            voiceUrl: up.data.data.url,
          });
          setMessages((prev) => mergeUniqueMessages(prev, [sent.data.data.message]));
          loadConversations();
        } catch (err) {
          pushToast(extractApiError(err, 'Failed to send voice note.'), 'error');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      pushToast('Microphone permission is required to record voice notes.', 'error');
    }
  };

  const handleTranslateMessage = async (messageId: string) => {
    try {
      const res = await sellerApi.translateMessage(messageId, 'en');
      const translatedText = res.data.data.translatedText;
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, translatedText } : m))
      );
    } catch (err) {
      pushToast(extractApiError(err, 'Translation unavailable right now.'), 'error');
    }
  };

  const handleTogglePin = async (messageId: string) => {
    try {
      const res = await sellerApi.togglePinMessage(messageId);
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, pinned: res.data.data.pinned } : m))
      );
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update pin.'), 'error');
    }
  };

  const handleSubmitOfferFromChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv?.listing?._id) return;
    const price = Number(offerPrice);
    if (!price || price < 1) {
      pushToast('Enter a valid offer price.', 'error');
      return;
    }
    setSubmittingOffer(true);
    try {
      await sellerApi.submitOffer({
        listingId: activeConv.listing._id,
        offeredPrice: price,
        note: offerNote.trim() || undefined,
      });
      pushToast(`Offer of ₹${price.toLocaleString('en-IN')} sent to seller.`);
      setOfferModalOpen(false);
      setOfferPrice('');
      setOfferNote('');
      await loadMessages(activeConv._id);
    } catch (err) {
      pushToast(extractApiError(err, 'Could not send price offer.'), 'error');
    } finally {
      setSubmittingOffer(false);
    }
  };

  const handleArchiveToggle = async () => {
    if (!activeConv) return;
    try {
      await sellerApi.archiveConversation(activeConv._id, !activeConv.isArchived);
      pushToast(!activeConv.isArchived ? 'Conversation archived.' : 'Conversation restored.');
      await loadConversations();
      await loadMessages(activeConv._id);
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update archive status.'), 'error');
    }
  };

  const handleConfirmBlock = async () => {
    if (!activeConv) return;
    setBlocking(true);
    try {
      await sellerApi.blockConversation(activeConv._id, !activeConv.blockedByMe);
      pushToast(!activeConv.blockedByMe ? 'Seller blocked.' : 'Seller unblocked.');
      setBlockModalOpen(false);
      await loadConversations();
      await loadMessages(activeConv._id);
    } catch (err) {
      pushToast(extractApiError(err, 'Could not update block setting.'), 'error');
    } finally {
      setBlocking(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || reportReason.trim().length < 5) {
      pushToast('Please provide at least 5 characters describing the issue.', 'error');
      return;
    }
    setReporting(true);
    try {
      await sellerApi.reportConversation(activeConv._id, reportReason.trim());
      pushToast('Conversation reported to Trust & Safety.');
      setReportModalOpen(false);
      setReportReason('');
    } catch (err) {
      pushToast(extractApiError(err, 'Failed to report conversation.'), 'error');
    } finally {
      setReporting(false);
    }
  };

  const isOtherOnline = activeConv?.otherUser?.id
    ? activeConv.otherUser.online || onlineUserIds.has(activeConv.otherUser.id)
    : false;
  const lastSeenStr = activeConv?.otherUser?.id
    ? lastSeenByUser[activeConv.otherUser.id] || activeConv.otherUser.lastSeenAt
    : null;
  const isTyping = activeConvId ? Boolean(typingByConversation[activeConvId]) : false;

  return (
    <div className="space-y-4">
      <div className="customer-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            {mode === 'seller-chats' ? 'My Seller Chats' : 'Messages & Negotiations'}
          </h1>
          <p className="text-xs text-slate-500">
            Real-time buyer-seller messaging with attachments, price offers, and read receipts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              unreadOnly
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            Unread only
          </button>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              showArchived
                ? 'border-slate-800 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {showArchived ? 'Showing Archived' : 'Archived'}
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            title={soundEnabled ? 'Mute chat sound' : 'Enable chat sound'}
            className="customer-btn-secondary rounded-xl p-2"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4 text-rose-600" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mode === 'seller-chats' && sellerDirectory.length > 0 && (
        <div className="customer-card flex items-center gap-3 overflow-x-auto p-3.5">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Store className="h-3.5 w-3.5 text-rose-600" /> Sellers:
          </span>
          {sellerDirectory.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSelectConv(s.lastConvId)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                activeConv?.otherUser?.id === s.id
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${s.online ? 'bg-emerald-500' : 'bg-slate-300'}`}
              />
              <span>{s.name}</span>
              <span className="text-[10px] text-slate-400">({s.count})</span>
            </button>
          ))}
        </div>
      )}

      {error && <ErrorRetryBanner message={error} onRetry={loadConversations} />}

      {loadingList ? (
        <div className="customer-card p-6">
          <SkeletonBlock theme="customer" className="h-72 w-full" />
        </div>
      ) : conversations.length === 0 ? (
        <EmptyStateCard
          icon={MessageSquare}
          title="No conversations yet."
          subtitle="Contact sellers to start your first conversation."
          actionLabel="Explore Marketplace"
          actionTo="/"
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Conversation Sidebar */}
          <div className="customer-card flex h-[620px] flex-col overflow-hidden lg:col-span-4">
            <div className="border-b border-slate-100 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search sellers or listings..."
                  className="customer-input w-full rounded-xl py-2 pr-3 pl-8 text-xs"
                />
              </div>
            </div>

            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
              {conversations.map((conv) => {
                const selected = conv._id === activeConvId;
                const thumb = conv.listing?.images?.[0]?.url;
                const online = Boolean(conv.otherUser?.online || onlineUserIds.has(conv.otherUser?.id));
                return (
                  <button
                    key={conv._id}
                    type="button"
                    onClick={() => handleSelectConv(conv._id)}
                    className={`flex w-full items-start gap-3 p-3.5 text-left transition ${
                      selected ? 'bg-[var(--color-surface-soft)]/80' : 'hover:bg-[var(--color-surface-soft)]/40'
                    }`}
                  >
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                      {thumb ? (
                        <img
                          src={resolveMediaUrl(thumb)}
                          alt={conv.listing?.title || 'Product'}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-slate-400">
                          <Package className="h-4 w-4" />
                        </div>
                      )}
                      {online && (
                        <span className="absolute right-0.5 bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-bold text-slate-900">
                          {conv.otherUser?.name || 'Seller'}
                        </p>
                        <span className="shrink-0 text-[10px] text-slate-400">
                          {formatMessageTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-rose-600">
                        {conv.listing?.title || 'Listing'}
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="truncate text-[11px] text-slate-500">
                          {conv.lastMessageText || 'Conversation opened'}
                        </p>
                        {conv.unreadCount > 0 && (
                          <span className="shrink-0 rounded-full bg-[var(--color-primary)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--color-primary-text)]">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Chat Pane */}
          <div className="customer-card flex h-[620px] flex-col overflow-hidden lg:col-span-8">
            {!activeConv ? (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-slate-500">
                Select a conversation on the left to view messages.
              </div>
            ) : (
              <>
                {/* Top Seller & Product Context Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {activeConv.listing?.images?.[0]?.url && (
                      <img
                        src={resolveMediaUrl(activeConv.listing.images[0].url)}
                        alt={activeConv.listing.title}
                        className="h-10 w-10 rounded-xl object-cover"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {activeConv.otherUser?.name || 'Seller'}
                        </p>
                        <StatusBadge
                          label={isOtherOnline ? 'Online' : 'Offline'}
                          tone={isOtherOnline ? 'success' : 'neutral'}
                        />
                        {activeConv.isBlocked && <StatusBadge label="Blocked" tone="danger" />}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        {activeConv.listing?._id ? (
                          <Link
                            to={`/listings/${activeConv.listing._id}`}
                            className="truncate font-semibold text-rose-600 hover:underline"
                          >
                            {activeConv.listing.title} · ₹
                            {Number(activeConv.listing.price || 0).toLocaleString('en-IN')}
                          </Link>
                        ) : null}
                        {!isOtherOnline && lastSeenStr && (
                          <span>· Last seen {formatMessageTime(lastSeenStr)}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeConv.listing?._id && activeConv.listing.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => {
                          setOfferPrice(String(Math.round((activeConv.listing.price || 100) * 0.9)));
                          setOfferModalOpen(true);
                        }}
                        className="customer-btn-primary inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-semibold"
                      >
                        <Handshake className="h-3.5 w-3.5" /> Make Offer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleArchiveToggle}
                      title={activeConv.isArchived ? 'Unarchive conversation' : 'Archive conversation'}
                      className="customer-btn-secondary rounded-xl p-2"
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setBlockModalOpen(true)}
                      title={activeConv.blockedByMe ? 'Unblock seller' : 'Block seller'}
                      className="customer-btn-secondary rounded-xl p-2"
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportModalOpen(true)}
                      title="Report conversation"
                      className="customer-btn-secondary rounded-xl p-2 text-amber-600"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {activeConv.listing?._id && (
                  <DealConversationPanel
                    conversation={activeConv}
                    currentUser={user}
                    offers={offers}
                    onDealsChange={setDeals}
                  />
                )}

                {/* Search inside thread + active offers strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2 text-xs">
                  <div className="relative flex-1 max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-slate-400" />
                    <input
                      value={msgSearch}
                      onChange={(e) => setMsgSearch(e.target.value)}
                      placeholder="Find in chat..."
                      className="customer-input w-full rounded-lg py-1 pr-2.5 pl-7 text-[11px]"
                    />
                  </div>
                  {offers.length > 0 && (
                    <Link
                      to="/buyer/offers"
                      className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700"
                    >
                      <Handshake className="h-3 w-3" /> {offers.length} offer(s) in this listing
                    </Link>
                  )}
                </div>

                {/* Messages Feed */}
                <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/50 p-4">
                  {loadingThread ? (
                    <div className="space-y-3">
                      <SkeletonBlock theme="customer" className="h-12 w-2/3" />
                      <SkeletonBlock theme="customer" className="ml-auto h-12 w-1/2" />
                      <SkeletonBlock theme="customer" className="h-12 w-2/3" />
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const mine = msg.senderId === user?.id;
                      return (
                        <div
                          key={msg._id}
                          className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`group max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs shadow-xs ${
                              mine
                                ? 'bg-[var(--color-primary)] text-[var(--color-primary-text)]'
                                : 'border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]'
                            }`}
                          >
                            {msg.pinned && (
                              <span className="mb-1 inline-flex items-center gap-1 text-[10px] font-semibold opacity-80">
                                <Pin className="h-2.5 w-2.5" /> Pinned
                              </span>
                            )}

                            {msg.imageUrl && (
                              <a
                                href={resolveMediaUrl(msg.imageUrl)}
                                target="_blank"
                                rel="noreferrer"
                                className="mb-2 block overflow-hidden rounded-xl"
                              >
                                <img
                                  src={resolveMediaUrl(msg.imageUrl)}
                                  alt="Attachment"
                                  className="max-h-52 rounded-xl object-cover"
                                />
                              </a>
                            )}

                            {msg.voiceUrl && (
                              <audio controls src={resolveMediaUrl(msg.voiceUrl)} className="mb-1 max-w-full" />
                            )}

                            {msg.documentUrl && (
                              <a
                                href={resolveMediaUrl(msg.documentUrl)}
                                target="_blank"
                                rel="noreferrer"
                                className={`mb-1 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold underline ${
                                  mine ? 'bg-rose-700/60 text-white' : 'bg-slate-100 text-slate-800'
                                }`}
                              >
                                <FileText className="h-3.5 w-3.5" />
                                {msg.attachmentName || 'Download Document'}
                              </a>
                            )}

                            {msg.text && <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>}

                            {(() => {
                              const confirmedDeal = deals.find((d) =>
                                [
                                  'SELLER_CONFIRMED',
                                  'CUSTOMER_PROCEEDING',
                                  'ORDER_CREATED',
                                  'PAYMENT_PENDING',
                                  'PAYMENT_CONFIRMED',
                                  'CONFIRMED',
                                ].includes(
                                  d.status ||
                                    (d.completionStatus === 'COMPLETED'
                                      ? 'COMPLETED'
                                      : d.completionStatus === 'CANCELLED'
                                        ? 'CANCELLED'
                                        : d.completionStatus === 'SELLER_CONFIRMED'
                                          ? 'SELLER_CONFIRMED'
                                          : 'CONFIRMED')
                                )
                              );
                              const acceptedOffer = offers.find((o) => o.status === 'ACCEPTED');
                              const lowerText = msg.text.toLowerCase();
                              const isConfirmedDealBubble =
                                msg.type === 'system' &&
                                (msg.text.includes('Deal Confirmed!') ||
                                  lowerText.includes('seller confirmed the deal')) &&
                                Boolean(confirmedDeal);
                              const msgOfferId =
                                typeof msg.offerId === 'string' ? msg.offerId : msg.offerId?._id;
                              const isAcceptedOfferBubble =
                                msg.type === 'offer' &&
                                Boolean(acceptedOffer) &&
                                (msgOfferId === acceptedOffer?._id ||
                                  msg.text.toLowerCase().includes('offer accepted'));

                              if (!isConfirmedDealBubble && !isAcceptedOfferBubble) return null;

                              const handleBubbleProceedToBuy = async () => {
                                if (proceedingBuyLock.current) return;
                                proceedingBuyLock.current = true;
                                setProceedingBuy(true);
                                try {
                                  const res = confirmedDeal
                                    ? await sellerApi.createOrderFromDeal(confirmedDeal._id)
                                    : await sellerApi.createOrderFromOffer(acceptedOffer!._id);
                                  const orderId = res.data.data.order?._id;
                                  navigate(
                                    orderId ? `/buyer/delivery?orderId=${orderId}` : '/buyer/delivery'
                                  );
                                } catch (err) {
                                  pushToast(
                                    extractApiError(err, 'Could not proceed to buy.'),
                                    'error'
                                  );
                                } finally {
                                  proceedingBuyLock.current = false;
                                  setProceedingBuy(false);
                                }
                              };

                              return (
                                <button
                                  type="button"
                                  disabled={proceedingBuy}
                                  onClick={() => void handleBubbleProceedToBuy()}
                                  className={`mt-2 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold shadow-xs transition disabled:opacity-60 ${
                                    mine
                                      ? 'bg-slate-900 text-white hover:bg-slate-800'
                                      : 'bg-orange-600 text-white hover:bg-orange-700'
                                  }`}
                                >
                                  <ShoppingBag className="h-3.5 w-3.5" />
                                  {proceedingBuy ? 'Creating Order...' : 'Proceed to Buy'}
                                </button>
                              );
                            })()}

                            {msg.translatedText && (
                              <p
                                className={`mt-1.5 border-t pt-1 text-[11px] italic ${
                                  mine ? 'border-rose-400/50 text-rose-50' : 'border-slate-200 text-slate-600'
                                }`}
                              >
                                {msg.translatedText}
                              </p>
                            )}

                            <div
                              className={`mt-1 flex items-center justify-between gap-2 text-[10px] ${
                                mine ? 'text-rose-100' : 'text-slate-400'
                              }`}
                            >
                              <span>{formatMessageTime(msg.createdAt)}</span>
                              <div className="flex items-center gap-1.5">
                                {!mine && msg.text && (
                                  <button
                                    type="button"
                                    onClick={() => handleTranslateMessage(msg._id)}
                                    title="Translate"
                                    className="opacity-70 hover:opacity-100"
                                  >
                                    <Languages className="h-3 w-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleTogglePin(msg._id)}
                                  title={msg.pinned ? 'Unpin' : 'Pin message'}
                                  className="opacity-70 hover:opacity-100"
                                >
                                  <Pin className="h-3 w-3" />
                                </button>
                                {mine && (
                                  <span>
                                    {msg.isRead || msg.deliveryStatus === 'READ' ? (
                                      <CheckCheck className="h-3 w-3" />
                                    ) : (
                                      <Check className="h-3 w-3" />
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  {isTyping && (
                    <div className="text-[11px] font-medium text-slate-500">
                      {activeConv.otherUser?.name || 'Seller'} is typing...
                    </div>
                  )}
                  <div ref={bottomRef} />
                </div>

                {/* Composer Bar */}
                <form
                  onSubmit={handleSendText}
                  className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-white p-3"
                >
                  <label
                    title="Attach image"
                    className="cursor-pointer rounded-xl border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-50"
                  >
                    <ImagePlus className="h-4 w-4" />
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => handleUploadImage(e.target.files?.[0])}
                    />
                  </label>
                  <label
                    title="Attach PDF or document"
                    className="cursor-pointer rounded-xl border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-50"
                  >
                    <FileText className="h-4 w-4" />
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.txt,image/*"
                      className="hidden"
                      onChange={(e) => handleUploadDocument(e.target.files?.[0])}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleToggleVoiceRecord}
                    title={recording ? 'Stop recording' : 'Record voice message'}
                    className={`rounded-xl border p-2 transition ${
                      recording
                        ? 'border-red-300 bg-red-50 text-red-600'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>

                  <input
                    value={text}
                    onChange={(e) => handleTextChange(e.target.value)}
                    disabled={activeConv.isBlocked}
                    placeholder={
                      activeConv.isBlocked
                        ? 'Conversation is blocked.'
                        : 'Write a message to the seller...'
                    }
                    className="customer-input min-w-[180px] flex-1 rounded-xl px-3.5 py-2 text-xs"
                  />

                  <button
                    type="submit"
                    disabled={sending || !text.trim() || activeConv.isBlocked}
                    className="customer-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" /> Send
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* Make Offer Modal */}
      {offerModalOpen && activeConv?.listing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form onSubmit={handleSubmitOfferFromChat} className="customer-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Submit Price Offer</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {activeConv.listing.title} · Listed at ₹
                  {Number(activeConv.listing.price || 0).toLocaleString('en-IN')}
                </p>
              </div>
              <button type="button" onClick={() => setOfferModalOpen(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Your Offer Price (₹)</label>
              <input
                type="number"
                min={1}
                required
                value={offerPrice}
                onChange={(e) => setOfferPrice(e.target.value)}
                className="customer-input w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Message Note (optional)</label>
              <textarea
                rows={2}
                value={offerNote}
                onChange={(e) => setOfferNote(e.target.value)}
                placeholder="Pickup today if accepted..."
                className="customer-input w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOfferModalOpen(false)}
                className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingOffer}
                className="customer-btn-primary rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {submittingOffer ? 'Sending...' : 'Send Offer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Modal */}
      {reportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
        >
          <form onSubmit={handleSubmitReport} className="customer-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Report Conversation</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Flag spam, harassment, or suspicious activity to our moderation team.
                </p>
              </div>
              <button type="button" onClick={() => setReportModalOpen(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={3}
              required
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Describe what happened..."
              className="customer-input w-full rounded-xl px-3.5 py-2.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="customer-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reporting}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {reporting ? 'Submitting...' : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={blockModalOpen}
        title={activeConv?.blockedByMe ? 'Unblock Seller' : 'Block Seller'}
        description={
          activeConv?.blockedByMe
            ? `Allow ${activeConv?.otherUser?.name || 'this seller'} to message you again?`
            : `Block ${activeConv?.otherUser?.name || 'this seller'}? They will no longer be able to send messages in this conversation.`
        }
        confirmLabel={activeConv?.blockedByMe ? 'Unblock' : 'Block Seller'}
        danger={!activeConv?.blockedByMe}
        loading={blocking}
        onConfirm={handleConfirmBlock}
        onCancel={() => setBlockModalOpen(false)}
      />
    </div>
  );
}
