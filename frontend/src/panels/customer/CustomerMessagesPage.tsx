import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  ChevronUp,
  Clock,
  FileText,
  Flag,
  Handshake,
  ImagePlus,
  Languages,
  Loader2,
  MessageSquare,
  Mic,
  Package,
  Pin,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Smile,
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
import { ChatEmojiPicker } from '../../components/chat/ChatEmojiPicker';
import {
  formatChatDateSeparator,
  formatMessageTime,
  getMessageDayKey,
  mergeUniqueMessages,
  useSmartChatScroll,
} from '../../components/chat/useSmartChat';
import {
  ConfirmModal,
  EmptyStateCard,
  ErrorRetryBanner,
  StatusBadge,
  extractApiError,
  useCustomerToast,
} from '../../components/customer/CustomerUi';
import type { ConversationItem, DealItem, MessageItem, OfferItem } from '../../types/seller.types';

const PAGE_SIZE = 40;

export function CustomerMessagesPage({ mode = 'all' }: { mode?: 'all' | 'seller-chats' }) {
  usePageMeta({
    title: mode === 'seller-chats' ? 'My Seller Chats · SWAYYSL' : 'Messages · SWAYYSL',
    description: 'Real-time buyer-to-seller messaging, attachments, price offers, and smart auto-scrolling.',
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
  const [mobileShowThread, setMobileShowThread] = useState(Boolean(searchParams.get('conversation')));
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);
  const [deals, setDeals] = useState<DealItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [oldestCursor, setOldestCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [proceedingBuy, setProceedingBuy] = useState(false);
  const proceedingBuyLock = useRef(false);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [showMsgSearch, setShowMsgSearch] = useState(false);
  const [showDealDrawer, setShowDealDrawer] = useState(true);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const activeConvIdRef = useRef(activeConvId);
  activeConvIdRef.current = activeConvId;
  const msgSearchRef = useRef(msgSearch);
  msgSearchRef.current = msgSearch;
  const oldestCursorRef = useRef(oldestCursor);
  oldestCursorRef.current = oldestCursor;
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;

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

  const loadOlderMessages = useCallback(async () => {
    const convId = activeConvIdRef.current;
    const cursor = oldestCursorRef.current;
    if (!convId || !cursor || loadingOlder) return;

    setLoadingOlder(true);
    try {
      const res = await sellerApi.getConversationMessages(convId, {
        before: cursor,
        limit: PAGE_SIZE,
        search: msgSearchRef.current.trim() || undefined,
      });
      if (convId !== activeConvIdRef.current) return;
      const older = res.data.data.messages || [];
      const pag = res.data.data.pagination;
      setHasMore(Boolean(pag?.hasMore));
      setOldestCursor(pag?.oldestCursor || older[0]?.createdAt || null);
      if (older.length > 0) {
        preparePrependScroll();
        setMessages((prev) => mergeUniqueMessages(prev, older, true));
      }
    } catch {
      pushToast('Could not load earlier messages.', 'error');
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, pushToast]);

  const {
    containerRef,
    bottomAnchorRef,
    newMessagesBelow,
    showScrollBottomButton,
    prepareInitialScroll,
    prepareSendScroll,
    preparePrependScroll,
    notifyIncomingMessage,
    scrollToBottom,
    handleMediaLoad,
    handleContainerScroll,
  } = useSmartChatScroll({
    messagesLength: messages.length,
    activeConvId,
    hasMore,
    loadingOlder,
    loadingThread,
    onLoadOlder: loadOlderMessages,
  });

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
    async (convId: string, resetScroll = true) => {
      if (!convId) return;
      setLoadingThread(true);
      try {
        const res = await sellerApi.getConversationMessages(convId, {
          search: msgSearchRef.current.trim() || undefined,
          limit: PAGE_SIZE,
        });
        if (convId !== activeConvIdRef.current) return;
        const fetched = res.data.data.messages || [];
        const pag = res.data.data.pagination;
        if (resetScroll) prepareInitialScroll();
        setActiveConv(res.data.data.conversation);
        setMessages(mergeUniqueMessages([], fetched));
        setOffers(res.data.data.offers || []);
        setHasMore(Boolean(pag?.hasMore));
        setOldestCursor(pag?.oldestCursor || fetched[0]?.createdAt || null);
        setConversations((prev) =>
          prev.map((c) => (c._id === convId ? { ...c, unreadCount: 0 } : c))
        );
        socketRef.current?.emit('conversation:join', convId);
        refreshBadges();
      } catch (err) {
        pushToast(extractApiError(err, 'Could not load conversation messages.'), 'error');
      } finally {
        setLoadingThread(false);
      }
    },
    [prepareInitialScroll, refreshBadges, pushToast]
  );

  useEffect(() => {
    const t = setTimeout(loadConversations, 120);
    return () => clearTimeout(t);
  }, [loadConversations]);

  useEffect(() => {
    const paramConv = searchParams.get('conversation');
    if (paramConv && paramConv !== activeConvIdRef.current) {
      setActiveConvId(paramConv);
      setMobileShowThread(true);
    }
  }, [searchParams]);

  useEffect(() => {
    if (activeConvId) {
      loadMessages(activeConvId, true);
      socketRef.current?.emit('conversation:join', activeConvId);
      return () => {
        socketRef.current?.emit('conversation:leave', activeConvId);
      };
    } else {
      setActiveConv(null);
      setMessages([]);
      setOffers([]);
      setDeals([]);
      setHasMore(false);
      setOldestCursor(null);
    }
  }, [activeConvId, msgSearch, loadMessages]);

  useEffect(() => {
    if (socket && activeConvId) {
      socket.emit('conversation:join', activeConvId);
    }
  }, [socket, activeConvId]);

  useEffect(() => {
    const unsubMsg = onIncomingMessage((msg) => {
      if (msg.conversationId === activeConvIdRef.current) {
        const isMine = msg.senderId === userIdRef.current;
        notifyIncomingMessage(isMine);
        setMessages((prev) => mergeUniqueMessages(prev, [msg]));
        if (!isMine) {
          sellerApi.markMessageRead(msg._id).catch(() => {});
        }
      }
      setConversations((prev) => {
        const idx = prev.findIndex((c) => c._id === msg.conversationId);
        if (idx === -1) {
          loadConversations();
          return prev;
        }
        const target = prev[idx];
        const updated = {
          ...target,
          lastMessageText: msg.text || target.lastMessageText,
          lastMessageAt: msg.createdAt,
          unreadCount:
            msg.conversationId !== activeConvIdRef.current && msg.receiverId === userIdRef.current
              ? (target.unreadCount || 0) + 1
              : target.unreadCount,
        };
        return [updated, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
      });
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
        loadMessages(currentConv, false);
      }
    });

    const unsubDeal = onDealUpdated((u) => {
      const currentConv = activeConvIdRef.current;
      if (currentConv && (!u.conversationId || u.conversationId === currentConv)) {
        loadMessages(currentConv, false);
      }
    });

    const handleRead = (payload: { conversationId: string; readAt: string }) => {
      if (payload.conversationId === activeConvIdRef.current) {
        setMessages((prev) =>
          prev.map((m) =>
            m.senderId === userIdRef.current
              ? { ...m, isRead: true, deliveryStatus: 'READ', readAt: payload.readAt }
              : m
          )
        );
      }
    };

    socket?.on('message:read', handleRead);
    return () => {
      unsubMsg();
      unsubDel();
      unsubPin();
      unsubOffer();
      unsubDeal();
      socket?.off('message:read', handleRead);
    };
  }, [
    socket,
    onIncomingMessage,
    onDeliveryUpdated,
    onPinUpdated,
    onOfferUpdated,
    onDealUpdated,
    notifyIncomingMessage,
    loadConversations,
    loadMessages,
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
    setMobileShowThread(true);
    setSearchParams({ conversation: convId });
  };

  const handleTextChange = (val: string) => {
    setText(val);
    if (composerRef.current) {
      composerRef.current.style.height = 'auto';
      composerRef.current.style.height = `${Math.min(composerRef.current.scrollHeight, 112)}px`;
    }
    if (activeConvId && socket) {
      socket.emit('typing', {
        conversationId: activeConvId,
        isTyping: Boolean(val.trim()),
      });
    }
  };

  const dispatchTextMessage = async (draftText: string, existingFailedId?: string) => {
    if (!activeConvId || !draftText) return;
    const tempId = existingFailedId || `temp-${Date.now()}`;
    const optimisticMsg: MessageItem = {
      _id: tempId,
      conversationId: activeConvId,
      senderId: user?.id || '',
      receiverId: activeConv?.otherUser?.id || '',
      type: 'text',
      text: draftText,
      deliveryStatus: 'SENT',
      localStatus: 'sending',
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    prepareSendScroll();
    setMessages((prev) => {
      if (existingFailedId) {
        return prev.map((m) =>
          m._id === existingFailedId ? { ...m, localStatus: 'sending', localError: undefined } : m
        );
      }
      return [...prev, optimisticMsg];
    });
    if (!existingFailedId) {
      setText('');
      if (composerRef.current) composerRef.current.style.height = 'auto';
    }
    setConversations((prev) => {
      const idx = prev.findIndex((c) => c._id === activeConvId);
      if (idx === -1) return prev;
      const updated = {
        ...prev[idx],
        lastMessageText: draftText,
        lastMessageAt: optimisticMsg.createdAt,
      };
      return [updated, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
    });
    socket?.emit('typing', { conversationId: activeConvId, isTyping: false });
    setSending(true);
    try {
      const res = await sellerApi.sendMessage({
        conversationId: activeConvId,
        text: draftText,
      });
      const confirmed = { ...res.data.data.message, localStatus: 'sent' as const };
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m._id !== tempId);
        return mergeUniqueMessages(withoutTemp, [confirmed]);
      });
    } catch (err) {
      const errMsg = extractApiError(err, 'Could not send message.');
      setMessages((prev) =>
        prev.map((m) =>
          m._id === tempId ? { ...m, localStatus: 'failed', localError: errMsg } : m
        )
      );
      pushToast(errMsg, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const draft = text.trim();
    if (!activeConvId || !draft || sending) return;
    await dispatchTextMessage(draft);
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendText();
    }
  };

  const handleUploadImage = async (file: File | undefined) => {
    if (!file || !activeConvId) return;
    try {
      const compressed = await compressImageFile(file);
      const up = await sellerApi.uploadChatImage(compressed);
      prepareSendScroll();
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
      prepareSendScroll();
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
          prepareSendScroll();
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
      await loadMessages(activeConv._id, false);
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
      await loadMessages(activeConv._id, false);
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
      await loadMessages(activeConv._id, false);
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
    <div className="space-y-3">
      {/* Compact Top Control Bar */}
      <div className="customer-card flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
        <div>
          <h1 className="text-base font-bold text-[var(--color-text)] sm:text-lg">
            {mode === 'seller-chats' ? 'My Seller Chats' : 'Messages & Negotiations'}
          </h1>
          <p className="text-[11px] text-[var(--color-text-muted)]">
            Real-time buyer-seller chat, attachments, price offers &amp; read receipts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              unreadOnly
                ? 'border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)]'
            }`}
          >
            Unread only
          </button>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              showArchived
                ? 'border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)]'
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
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-orange-500" />
            ) : (
              <VolumeX className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {mode === 'seller-chats' && sellerDirectory.length > 0 && (
        <div className="customer-card flex items-center gap-3 overflow-x-auto p-3">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--color-text-muted)]">
            <Store className="h-3.5 w-3.5 text-orange-500" /> Sellers:
          </span>
          {sellerDirectory.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSelectConv(s.lastConvId)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                activeConv?.otherUser?.id === s.id
                  ? 'border-orange-400 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-soft)]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${s.online ? 'bg-emerald-500' : 'bg-slate-400'}`}
              />
              <span>{s.name}</span>
              <span className="text-[10px] text-[var(--color-text-subtle)]">({s.count})</span>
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
        <div className="customer-card grid h-[calc(100dvh-11.5rem)] min-h-[500px] max-h-[820px] overflow-hidden lg:grid-cols-12">
          {/* Left Conversation List Sidebar */}
          <div
            className={`${
              mobileShowThread ? 'hidden lg:flex' : 'flex'
            } min-h-0 flex-col border-b border-[var(--color-border)] bg-[var(--color-sidebar)] lg:col-span-4 lg:border-r lg:border-b-0`}
          >
            <div className="shrink-0 border-b border-[var(--color-border)] p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-text-subtle)]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search sellers or listings..."
                  className="customer-input w-full rounded-xl py-2 pr-3 pl-8 text-xs"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 divide-y divide-[var(--color-border)] overflow-y-auto overscroll-contain">
              {conversations.map((conv) => {
                const selected = conv._id === activeConvId;
                const thumb = conv.listing?.images?.[0]?.url || conv.otherUser?.profileImage;
                const online = Boolean(conv.otherUser?.online || onlineUserIds.has(conv.otherUser?.id));
                return (
                  <button
                    key={conv._id}
                    type="button"
                    onClick={() => handleSelectConv(conv._id)}
                    className={`flex w-full items-start gap-3 p-3.5 text-left transition ${
                      selected
                        ? 'bg-orange-500/10 dark:bg-orange-500/15'
                        : 'hover:bg-[var(--color-surface-soft)]/55'
                    }`}
                  >
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--color-surface-soft)]">
                      {thumb ? (
                        <img
                          src={resolveMediaUrl(thumb)}
                          alt={conv.listing?.title || conv.otherUser?.name || 'Product'}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[var(--color-text-subtle)]">
                          <Package className="h-4 w-4" />
                        </div>
                      )}
                      <span
                        className={`absolute right-0.5 bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--color-surface)] ${
                          online ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-bold text-[var(--color-text)]">
                          {conv.otherUser?.name || 'Seller'}
                        </p>
                        <span className="shrink-0 text-[10px] text-[var(--color-text-subtle)]">
                          {formatMessageTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                        {conv.listing?.title || 'Listing'}
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="truncate text-[11px] text-[var(--color-text-muted)]">
                          {conv.lastMessageText || 'Conversation opened'}
                        </p>
                        {conv.unreadCount > 0 && (
                          <span className="shrink-0 rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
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

          {/* Right Active Conversation Pane */}
          <div
            className={`${
              mobileShowThread ? 'flex' : 'hidden lg:flex'
            } min-h-0 flex-col bg-[var(--color-surface)] lg:col-span-8`}
          >
            {!activeConv ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--color-surface-soft)] text-orange-500">
                  <MessageSquare className="h-6 w-6" />
                </div>
                <p className="text-sm font-bold text-[var(--color-text)]">Select a conversation</p>
                <p className="max-w-xs text-xs text-[var(--color-text-muted)]">
                  Pick a seller chat on the left to negotiate offers, confirm deals, and message in real time.
                </p>
              </div>
            ) : (
              <>
                {/* Sticky Conversation Header */}
                <div className="shrink-0 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-3 sm:px-4">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setMobileShowThread(false)}
                        aria-label="Back to conversations"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-surface-soft)] lg:hidden"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border border-[var(--color-border)] bg-orange-500/15">
                        {activeConv.otherUser?.profileImage || activeConv.listing?.images?.[0]?.url ? (
                          <img
                            src={resolveMediaUrl(
                              activeConv.otherUser?.profileImage || activeConv.listing.images[0].url
                            )}
                            alt={activeConv.otherUser?.name || 'Seller'}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-xs font-bold text-orange-600">
                            {(activeConv.otherUser?.name || 'S').slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        <span
                          className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-[var(--color-surface)] ${
                            isOtherOnline ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-[var(--color-text)]">
                            {activeConv.otherUser?.name || 'Seller'}
                          </p>
                          <StatusBadge
                            label={isTyping ? 'Typing...' : isOtherOnline ? 'Online' : 'Offline'}
                            tone={isTyping || isOtherOnline ? 'success' : 'neutral'}
                          />
                          {activeConv.isBlocked && <StatusBadge label="Blocked" tone="danger" />}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--color-text-muted)]">
                          {activeConv.listing?._id && (
                            <Link
                              to={`/listings/${activeConv.listing._id}`}
                              className="truncate font-semibold text-orange-600 hover:underline dark:text-orange-400"
                            >
                              {activeConv.listing.title} · ₹
                              {Number(activeConv.listing.price || 0).toLocaleString('en-IN')}
                            </Link>
                          )}
                          {!isOtherOnline && !isTyping && lastSeenStr && (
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
                          className="inline-flex items-center gap-1 rounded-xl bg-orange-500 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-orange-600"
                        >
                          <Handshake className="h-3.5 w-3.5" /> Make Offer
                        </button>
                      )}
                      {activeConv.listing?._id && (
                        <button
                          type="button"
                          onClick={() => setShowDealDrawer((v) => !v)}
                          title="Toggle deal confirmation panel"
                          className="customer-btn-secondary inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold"
                        >
                          <span>Deals</span>
                          <ChevronUp
                            className={`h-3 w-3 transition-transform ${showDealDrawer ? '' : 'rotate-180'}`}
                          />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowMsgSearch((v) => !v)}
                        title="Find inside chat"
                        className="customer-btn-secondary rounded-xl p-2"
                      >
                        <Search className="h-3.5 w-3.5" />
                      </button>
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

                  {showMsgSearch && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--color-border)] pt-2.5 text-xs">
                      <div className="relative flex-1 max-w-xs">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--color-text-subtle)]" />
                        <input
                          value={msgSearch}
                          onChange={(e) => setMsgSearch(e.target.value)}
                          placeholder="Search messages in this chat..."
                          className="customer-input w-full rounded-lg py-1 pr-2.5 pl-7 text-[11px]"
                        />
                      </div>
                      {offers.length > 0 && (
                        <Link
                          to="/buyer/offers"
                          className="inline-flex items-center gap-1 rounded-full bg-orange-500/12 px-2.5 py-1 text-[11px] font-semibold text-orange-700 dark:text-orange-300"
                        >
                          <Handshake className="h-3 w-3" /> {offers.length} offer(s)
                        </Link>
                      )}
                    </div>
                  )}
                </div>

                {activeConv.listing?._id && showDealDrawer && (
                  <div className="max-h-52 shrink-0 overflow-y-auto border-b border-[var(--color-border)]">
                    <DealConversationPanel
                      conversation={activeConv}
                      currentUser={user}
                      offers={offers}
                      onDealsChange={setDeals}
                    />
                  </div>
                )}

                {/* Dedicated Scrollable Messages Area */}
                <div className="relative flex min-h-0 flex-1 flex-col">
                  <div
                    ref={containerRef}
                    onScroll={handleContainerScroll}
                    className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-[var(--color-bg)]/55 p-4 dark:bg-[var(--color-surface-input)]"
                  >
                    {hasMore && !loadingThread && (
                      <div className="flex justify-center pb-1">
                        <button
                          type="button"
                          disabled={loadingOlder}
                          onClick={() => void loadOlderMessages()}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--color-text-muted)] shadow-2xs transition hover:border-orange-400 hover:text-[var(--color-text)] disabled:opacity-60"
                        >
                          {loadingOlder ? (
                            <>
                              <Loader2 className="h-3 w-3 animate-spin" /> Loading older messages...
                            </>
                          ) : (
                            'Load older messages'
                          )}
                        </button>
                      </div>
                    )}

                    {loadingThread ? (
                      <div className="space-y-3">
                        <SkeletonBlock theme="customer" className="h-12 w-2/3" />
                        <SkeletonBlock theme="customer" className="ml-auto h-12 w-1/2" />
                        <SkeletonBlock theme="customer" className="h-12 w-2/3" />
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                        <p className="text-xs font-semibold text-[var(--color-text-muted)]">
                          No messages found in this thread yet. Say hello to start negotiating!
                        </p>
                      </div>
                    ) : (
                      messages.map((msg, idx) => {
                        const mine = msg.senderId === user?.id;
                        const prevMsg = idx > 0 ? messages[idx - 1] : null;
                        const dayKey = getMessageDayKey(msg.createdAt);
                        const prevDayKey = prevMsg ? getMessageDayKey(prevMsg.createdAt) : '';
                        const showDateHeader = Boolean(dayKey && dayKey !== prevDayKey);

                        return (
                          <Fragment key={msg._id}>
                            {showDateHeader && (
                              <div className="flex justify-center py-1">
                                <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-0.5 text-[10px] font-semibold text-[var(--color-text-muted)] shadow-2xs">
                                  {formatChatDateSeparator(msg.createdAt)}
                                </span>
                              </div>
                            )}
                            <div className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                              <div
                                className={`group max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs shadow-xs sm:max-w-[74%] ${
                                  mine
                                    ? 'rounded-br-sm bg-gradient-to-br from-orange-500 to-orange-600 text-white'
                                    : 'rounded-bl-sm border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]'
                                }`}
                              >
                                {msg.pinned && (
                                  <span className="mb-1 inline-flex items-center gap-1 text-[10px] font-semibold opacity-85">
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
                                      onLoad={handleMediaLoad}
                                      className="max-h-56 rounded-xl object-cover"
                                    />
                                  </a>
                                )}

                                {msg.voiceUrl && (
                                  <audio
                                    controls
                                    src={resolveMediaUrl(msg.voiceUrl)}
                                    className="mb-1.5 max-w-full"
                                  />
                                )}

                                {msg.documentUrl && (
                                  <a
                                    href={resolveMediaUrl(msg.documentUrl)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className={`mb-1.5 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold underline ${
                                      mine
                                        ? 'bg-orange-700/70 text-white'
                                        : 'bg-[var(--color-surface-soft)] text-[var(--color-text)]'
                                    }`}
                                  >
                                    <FileText className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate">
                                      {msg.attachmentName || 'Download Document'}
                                    </span>
                                  </a>
                                )}

                                {msg.text && (
                                  <p className="whitespace-pre-wrap break-words leading-relaxed">
                                    {msg.text}
                                  </p>
                                )}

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
                                  const lowerText = (msg.text || '').toLowerCase();
                                  const isConfirmedDealBubble =
                                    msg.type === 'system' &&
                                    (msg.text.includes('Deal Confirmed!') ||
                                      lowerText.includes('seller confirmed the deal')) &&
                                    Boolean(confirmedDeal);
                                  const msgOfferId =
                                    typeof msg.offerId === 'string'
                                      ? msg.offerId
                                      : msg.offerId?._id;
                                  const isAcceptedOfferBubble =
                                    msg.type === 'offer' &&
                                    Boolean(acceptedOffer) &&
                                    (msgOfferId === acceptedOffer?._id ||
                                      lowerText.includes('offer accepted'));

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
                                      mine
                                        ? 'border-white/25 text-orange-50'
                                        : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                                    }`}
                                  >
                                    {msg.translatedText}
                                  </p>
                                )}

                                {msg.localStatus === 'failed' && (
                                  <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-red-900/40 px-2 py-1 text-[10px] font-semibold text-red-100">
                                    <AlertCircle className="h-3 w-3 shrink-0" />
                                    <span>Failed to send</span>
                                    <button
                                      type="button"
                                      onClick={() => void dispatchTextMessage(msg.text, msg._id)}
                                      className="inline-flex items-center gap-1 underline hover:text-white"
                                    >
                                      <RotateCcw className="h-2.5 w-2.5" /> Retry
                                    </button>
                                  </div>
                                )}

                                <div
                                  className={`mt-1 flex items-center justify-between gap-2 text-[10px] ${
                                    mine ? 'text-orange-100' : 'text-[var(--color-text-subtle)]'
                                  }`}
                                >
                                  <span>{formatMessageTime(msg.createdAt)}</span>
                                  <div className="flex items-center gap-1.5">
                                    {!mine && msg.text && !msg._id.startsWith('temp-') && (
                                      <button
                                        type="button"
                                        onClick={() => handleTranslateMessage(msg._id)}
                                        title="Translate"
                                        className="opacity-75 hover:opacity-100"
                                      >
                                        <Languages className="h-3 w-3" />
                                      </button>
                                    )}
                                    {!msg._id.startsWith('temp-') && (
                                      <button
                                        type="button"
                                        onClick={() => handleTogglePin(msg._id)}
                                        title={msg.pinned ? 'Unpin' : 'Pin message'}
                                        className="opacity-75 hover:opacity-100"
                                      >
                                        <Pin className={`h-3 w-3 ${msg.pinned ? 'fill-current' : ''}`} />
                                      </button>
                                    )}
                                    {mine &&
                                      (msg.localStatus === 'sending' ? (
                                        <Clock className="h-3 w-3 opacity-80" />
                                      ) : msg.isRead || msg.deliveryStatus === 'READ' ? (
                                        <CheckCheck className="h-3.5 w-3.5 text-emerald-200" />
                                      ) : msg.deliveryStatus === 'DELIVERED' ? (
                                        <CheckCheck className="h-3.5 w-3.5 opacity-75" />
                                      ) : (
                                        <Check className="h-3 w-3" />
                                      ))}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </Fragment>
                        );
                      })
                    )}

                    {isTyping && (
                      <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1 text-[11px] font-medium text-[var(--color-text-muted)]">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" />
                        {activeConv.otherUser?.name || 'Seller'} is typing...
                      </div>
                    )}
                    <div ref={bottomAnchorRef} />
                  </div>

                  {/* Floating Smart-Scroll / New Messages Pill */}
                  {(showScrollBottomButton || newMessagesBelow > 0) && (
                    <button
                      type="button"
                      onClick={() => scrollToBottom('smooth')}
                      className="absolute right-4 bottom-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-orange-500/40 bg-orange-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg transition hover:bg-orange-600"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                      {newMessagesBelow > 0
                        ? `${newMessagesBelow} New Message${newMessagesBelow > 1 ? 's' : ''}`
                        : 'Latest messages'}
                    </button>
                  )}
                </div>

                {/* Fixed Composer Bar */}
                {activeConv.isBlocked ? (
                  <div className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-danger-bg)] p-3 text-center text-xs font-semibold text-[var(--color-danger-text)]">
                    Messaging is disabled in this blocked conversation.
                  </div>
                ) : (
                  <form
                    onSubmit={handleSendText}
                    className="relative flex shrink-0 items-end gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] p-3"
                  >
                    <ChatEmojiPicker
                      open={emojiOpen}
                      onClose={() => setEmojiOpen(false)}
                      onSelect={(emoji) => handleTextChange(`${text}${emoji}`)}
                    />
                    <button
                      type="button"
                      onClick={() => setEmojiOpen((v) => !v)}
                      title="Emoji picker"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--color-border)] text-[var(--color-text-muted)] transition hover:bg-[var(--color-surface-soft)] hover:text-orange-500"
                    >
                      <Smile className="h-4 w-4" />
                    </button>
                    <label
                      title="Attach image"
                      className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--color-border)] text-[var(--color-text-muted)] transition hover:bg-[var(--color-surface-soft)] hover:text-orange-500"
                    >
                      <ImagePlus className="h-4 w-4" />
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadImage(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <label
                      title="Attach PDF or document"
                      className="hidden h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--color-border)] text-[var(--color-text-muted)] transition hover:bg-[var(--color-surface-soft)] hover:text-orange-500 sm:flex"
                    >
                      <FileText className="h-4 w-4" />
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.txt,image/*"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadDocument(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleToggleVoiceRecord}
                      title={recording ? 'Stop recording' : 'Record voice message'}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                        recording
                          ? 'animate-pulse border-red-500 bg-red-500 text-white'
                          : 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-soft)] hover:text-orange-500'
                      }`}
                    >
                      {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                    </button>

                    <textarea
                      ref={composerRef}
                      rows={1}
                      value={text}
                      onChange={(e) => handleTextChange(e.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      placeholder="Type a message (Enter to send, Shift+Enter for newline)..."
                      className="customer-input min-h-[38px] max-h-28 flex-1 resize-none rounded-xl px-3.5 py-2 text-xs leading-5"
                    />

                    <button
                      type="submit"
                      disabled={sending || !text.trim()}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 text-xs font-bold text-white transition hover:bg-orange-600 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Send</span>
                    </button>
                  </form>
                )}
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
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <form onSubmit={handleSubmitOfferFromChat} className="customer-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--color-text)]">Submit Price Offer</h3>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  {activeConv.listing.title} · Listed at ₹
                  {Number(activeConv.listing.price || 0).toLocaleString('en-IN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOfferModalOpen(false)}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text)]">
                Your Offer Price (₹)
              </label>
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
              <label className="mb-1 block text-xs font-semibold text-[var(--color-text)]">
                Message Note (optional)
              </label>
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
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <form onSubmit={handleSubmitReport} className="customer-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--color-text)]">Report Conversation</h3>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  Flag spam, harassment, or suspicious activity to our moderation team.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
              >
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
