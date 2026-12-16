import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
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
  ImagePlus,
  Languages,
  Loader2,
  MessageSquare,
  Mic,
  Pin,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Smile,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { sellerApi } from '../../api/seller.api';
import { useAuth } from '../../context/AuthContext';
import { useSellerSocket } from '../../context/SellerSocketContext';
import { compressImageFile } from '../../utils/imageCompressor';
import { resolveMediaUrl } from '../../utils/mediaUrl';
import { DealConversationPanel } from '../../components/common/DealConversationPanel';
import { ChatEmojiPicker } from '../../components/chat/ChatEmojiPicker';
import {
  formatChatDateSeparator,
  formatMessageTime,
  getMessageDayKey,
  mergeUniqueMessages,
  useSmartChatScroll,
} from '../../components/chat/useSmartChat';
import type { ConversationItem, MessageItem, OfferItem } from '../../types/seller.types';

const PAGE_SIZE = 40;

export function SellerMessagesPage() {
  const { user } = useAuth();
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
  const [hasMore, setHasMore] = useState(false);
  const [oldestCursor, setOldestCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);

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

  // Quick Replies & Auto-FAQ
  const [quickReplies, setQuickReplies] = useState<Array<{ label: string; text: string }>>([]);
  const [autoFaqEnabled, setAutoFaqEnabled] = useState(false);
  const [autoFaqMessage, setAutoFaqMessage] = useState('');
  const [faqModalOpen, setFaqModalOpen] = useState(false);

  // Report modal
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [feedback, setFeedback] = useState('');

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
      setFeedback('Could not load earlier messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder]);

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
    try {
      const res = await sellerApi.getConversations({
        role: 'seller',
        archived: showArchived ? 'true' : 'false',
        unreadOnly: unreadOnly ? 'true' : undefined,
        q: searchQuery.trim() || undefined,
      });
      const list = res.data.data.conversations || [];
      setConversations(list);
      if (!activeConvIdRef.current && list.length > 0) {
        setActiveConvId(list[0]._id);
      }
    } catch {
      // Ignore transient error
    }
  }, [showArchived, unreadOnly, searchQuery]);

  const loadMessages = useCallback(
    async (convId: string, resetScroll = true) => {
      if (!convId) {
        setActiveConv(null);
        setMessages([]);
        setOffers([]);
        setHasMore(false);
        setOldestCursor(null);
        return;
      }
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
      } catch {
        setMessages([]);
      } finally {
        setLoadingThread(false);
      }
    },
    [prepareInitialScroll, refreshBadges]
  );

  useEffect(() => {
    sellerApi
      .getQuickReplies()
      .then((res) => {
        setQuickReplies(res.data.data.quickReplies || []);
        setAutoFaqEnabled(Boolean(res.data.data.autoFaqEnabled));
        setAutoFaqMessage(res.data.data.autoFaqMessage || '');
      })
      .catch(() => null);
  }, []);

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
          sellerApi.markMessageRead(msg._id).catch(() => null);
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
          prev.map((m) =>
            m._id === u.messageId ? { ...m, deliveryStatus: u.deliveryStatus } : m
          )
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
      if (currentConv) loadMessages(currentConv, false);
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

  const handleSelectConv = (convId: string) => {
    setActiveConvId(convId);
    setMobileShowThread(true);
    setSearchParams({ conversation: convId });
  };

  const handleTypingChange = (val: string) => {
    setText(val);
    if (composerRef.current) {
      composerRef.current.style.height = 'auto';
      composerRef.current.style.height = `${Math.min(composerRef.current.scrollHeight, 112)}px`;
    }
    if (activeConvId) {
      socket?.emit('typing', { conversationId: activeConvId, isTyping: val.trim().length > 0 });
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
        const cleaned = prev.filter((m) => m._id !== tempId);
        return mergeUniqueMessages(cleaned, [confirmed]);
      });
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Failed to send message';
      setMessages((prev) =>
        prev.map((m) => (m._id === tempId ? { ...m, localStatus: 'failed', localError: msg } : m))
      );
      setFeedback(msg);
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

  const handleSendImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId) return;
    setSending(true);
    try {
      const compressed = await compressImageFile(file);
      const up = await sellerApi.uploadChatImage(compressed);
      prepareSendScroll();
      const res = await sellerApi.sendMessage({
        conversationId: activeConvId,
        imageUrl: up.data.data.url,
      });
      setMessages((prev) => mergeUniqueMessages(prev, [res.data.data.message]));
      loadConversations();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setSending(false);
      e.target.value = '';
    }
  };

  const handleSendDocument = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId) return;
    setSending(true);
    try {
      const up = await sellerApi.uploadChatDocument(file);
      prepareSendScroll();
      const res = await sellerApi.sendMessage({
        conversationId: activeConvId,
        documentUrl: up.data.data.url,
        attachmentName: up.data.data.originalName || file.name,
      });
      setMessages((prev) => mergeUniqueMessages(prev, [res.data.data.message]));
      loadConversations();
    } catch {
      setFeedback('Document upload failed (PDF/JPG/PNG/WebP max 8 MB).');
    } finally {
      setSending(false);
      e.target.value = '';
    }
  };

  const toggleVoiceRecord = async () => {
    if (!activeConvId) return;
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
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
          const res = await sellerApi.sendMessage({
            conversationId: activeConvId,
            voiceUrl: up.data.data.url,
          });
          setMessages((prev) => mergeUniqueMessages(prev, [res.data.data.message]));
          loadConversations();
        } catch {
          setFeedback('Voice upload failed.');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setFeedback('Microphone access denied or unavailable in this browser.');
    }
  };

  const handlePinToggle = async (msgId: string) => {
    try {
      const res = await sellerApi.togglePinMessage(msgId);
      setMessages((prev) =>
        prev.map((m) => (m._id === msgId ? { ...m, pinned: res.data.data.pinned } : m))
      );
    } catch {
      setFeedback('Could not update pinned state.');
    }
  };

  const handleTranslate = async (msgId: string) => {
    try {
      const res = await sellerApi.translateMessage(msgId, 'hi');
      setMessages((prev) =>
        prev.map((m) =>
          m._id === msgId ? { ...m, translatedText: res.data.data.translatedText } : m
        )
      );
      if (res.data.data.note) setFeedback(res.data.data.note);
    } catch {
      setFeedback('Could not translate message.');
    }
  };

  const handleSaveFaqSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await sellerApi.updateQuickReplies({ quickReplies, autoFaqEnabled, autoFaqMessage });
      setFaqModalOpen(false);
      setFeedback('Quick replies & Auto-FAQ preferences saved!');
    } catch {
      setFeedback('Could not save quick reply preferences.');
    }
  };

  const handleArchiveToggle = async () => {
    if (!activeConvId) return;
    try {
      await sellerApi.archiveConversation(activeConvId, !showArchived);
      setActiveConvId('');
      setActiveConv(null);
      setMobileShowThread(false);
      loadConversations();
    } catch {
      setFeedback('Could not update archive status.');
    }
  };

  const handleBlockToggle = async () => {
    if (!activeConv) return;
    await sellerApi.blockConversation(activeConv._id, !activeConv.blockedByMe);
    loadMessages(activeConv._id, false);
    loadConversations();
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv) return;
    await sellerApi.reportConversation(activeConv._id, reportReason);
    setReportReason('');
    setReportModalOpen(false);
    setFeedback('User report submitted to moderation team.');
  };

  const pinnedMessages = messages.filter((m) => m.pinned);
  const isOtherOnline = activeConv?.otherUser?.id
    ? onlineUserIds.has(activeConv.otherUser.id) || activeConv.otherUser.online
    : false;
  const lastSeenStr = activeConv?.otherUser?.id
    ? lastSeenByUser[activeConv.otherUser.id] || activeConv.otherUser.lastSeenAt
    : null;
  const isTyping = activeConv?._id ? Boolean(typingByConversation[activeConv._id]) : false;

  return (
    <div className="space-y-3">
      {/* Compact Header Bar */}
      <div className="seller-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--color-text)] sm:text-xl">
            Buyer Messages &amp; Smart Inbox
          </h2>
          <p className="text-xs text-[var(--color-text-muted)]">
            Real-time Socket.IO chat, voice notes, attachments, quick replies &amp; deal confirmations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFaqModalOpen(true)}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            <Settings2 className="h-3.5 w-3.5 text-orange-500" /> Quick Replies &amp; FAQ
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            title={soundEnabled ? 'Mute chat sound' : 'Enable chat sound'}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-orange-500" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-[var(--color-text-subtle)]" />
            )}
            <span className="hidden sm:inline">Sound</span>
          </button>
          <button
            type="button"
            onClick={() => setUnreadOnly((u) => !u)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              unreadOnly
                ? 'border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]'
            }`}
          >
            Unread Only
          </button>
          <button
            type="button"
            onClick={() => {
              setShowArchived((a) => !a);
              setActiveConvId('');
              setMobileShowThread(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              showArchived
                ? 'border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]'
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            <span>{showArchived ? 'Archived' : 'Archive'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-orange-500/30 bg-orange-500/10 px-4 py-2 text-xs font-semibold text-orange-700 dark:text-orange-300">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback('')} aria-label="Dismiss notice">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Responsive Split Chat Container */}
      <div className="seller-card grid h-[calc(100dvh-11.5rem)] min-h-[520px] max-h-[820px] overflow-hidden lg:grid-cols-12">
        {/* Conversation List */}
        <div
          className={`${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          } min-h-0 flex-col border-b border-[var(--color-border)] bg-[var(--color-sidebar)] lg:col-span-4 lg:border-r lg:border-b-0`}
        >
          <div className="shrink-0 border-b border-[var(--color-border)] p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--color-text-subtle)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search buyer or product..."
                className="seller-input w-full rounded-xl py-2 pr-3 pl-9 text-xs"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-[var(--color-border)] overflow-y-auto overscroll-contain">
            {conversations.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
                <MessageSquare className="mx-auto h-8 w-8 text-[var(--color-text-subtle)]" />
                <p className="mt-2 font-semibold text-[var(--color-text)]">No conversations</p>
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = conv._id === activeConvId;
                const isOnline = onlineUserIds.has(conv.otherUser.id) || conv.otherUser.online;
                return (
                  <button
                    key={conv._id}
                    type="button"
                    onClick={() => handleSelectConv(conv._id)}
                    className={`flex w-full items-start gap-3 p-3.5 text-left transition ${
                      isSelected
                        ? 'bg-orange-500/12 dark:bg-orange-500/15'
                        : 'hover:bg-[var(--color-surface-soft)]/55'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-orange-500/15 text-xs font-bold text-orange-600 dark:text-orange-300">
                        {conv.otherUser.profileImage ? (
                          <img
                            src={resolveMediaUrl(conv.otherUser.profileImage)}
                            alt={conv.otherUser.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          conv.otherUser.name.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <span
                        className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--color-surface)] ${
                          isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold text-[var(--color-text)]">
                          {conv.otherUser.name}
                        </p>
                        <span className="shrink-0 text-[10px] text-[var(--color-text-subtle)]">
                          {formatMessageTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <p className="truncate text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                        {conv.listing?.title}
                      </p>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-[var(--color-text-muted)]">
                          {conv.suspiciousFlagged ? '⚠️ ' : ''}
                          {conv.lastMessageText}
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
              })
            )}
          </div>
        </div>

        {/* Active Chat Thread */}
        <div
          className={`${
            mobileShowThread ? 'flex' : 'hidden lg:flex'
          } min-h-0 flex-col bg-[var(--color-surface)] lg:col-span-8`}
        >
          {!activeConv ? (
            <div className="m-auto flex flex-col items-center gap-2 p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-500/12 text-orange-500">
                <MessageSquare className="h-6 w-6" />
              </div>
              <p className="text-sm font-bold text-[var(--color-text)]">Select a buyer enquiry</p>
              <p className="max-w-xs text-xs text-[var(--color-text-muted)]">
                Choose a conversation on the left to answer questions, accept offers, and confirm deals.
              </p>
            </div>
          ) : (
            <>
              {/* Sticky Header & Offers/Pinned Strip */}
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
                      {activeConv.otherUser.profileImage ? (
                        <img
                          src={resolveMediaUrl(activeConv.otherUser.profileImage)}
                          alt={activeConv.otherUser.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-xs font-bold text-orange-600">
                          {activeConv.otherUser.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <span
                        className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--color-surface)] ${
                          isOtherOnline ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-bold text-[var(--color-text)]">
                          {activeConv.otherUser.name}
                        </p>
                        {activeConv.listing?._id && (
                          <Link
                            to={`/listings/${activeConv.listing._id}`}
                            className="hidden truncate text-xs font-semibold text-orange-600 hover:underline dark:text-orange-400 sm:inline"
                          >
                            · {activeConv.listing.title} (₹
                            {Number(activeConv.listing.price || 0).toLocaleString('en-IN')})
                          </Link>
                        )}
                      </div>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {isTyping
                          ? 'Typing...'
                          : isOtherOnline
                            ? 'Online now'
                            : lastSeenStr
                              ? `Last seen ${formatMessageTime(lastSeenStr)}`
                              : 'Offline'}{' '}
                        {activeConv.otherUser.city ? `· ${activeConv.otherUser.city}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeConv.listing?._id && (
                      <button
                        type="button"
                        onClick={() => setShowDealDrawer((v) => !v)}
                        className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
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
                      title="Search in chat"
                      className="seller-btn-secondary inline-flex items-center rounded-lg p-1.5 text-xs font-semibold"
                    >
                      <Search className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleArchiveToggle}
                      title="Archive conversation"
                      className="seller-btn-secondary inline-flex items-center rounded-lg p-1.5 text-xs font-semibold"
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleBlockToggle}
                      className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-600 dark:text-rose-400"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      {activeConv.blockedByMe ? 'Unblock' : 'Block'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportModalOpen(true)}
                      title="Report user"
                      className="seller-btn-secondary inline-flex items-center rounded-lg p-1.5 text-xs font-semibold text-amber-600"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {showMsgSearch && (
                  <div className="mt-2 border-t border-[var(--color-border)] pt-2">
                    <input
                      type="text"
                      value={msgSearch}
                      onChange={(e) => setMsgSearch(e.target.value)}
                      placeholder="Search in chat..."
                      className="seller-input w-full max-w-xs rounded-lg px-2.5 py-1 text-xs"
                    />
                  </div>
                )}

                {pinnedMessages.length > 0 && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-500/15 dark:text-amber-300">
                    <Pin className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span className="truncate font-semibold">
                      Pinned: {pinnedMessages[pinnedMessages.length - 1].text || 'Attachment'}
                    </span>
                  </div>
                )}

                {offers.filter((o) => o.status === 'PENDING').length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {offers
                      .filter((o) => o.status === 'PENDING')
                      .slice(0, 2)
                      .map((o) => (
                        <div
                          key={o._id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-500/30 bg-orange-50 px-3 py-2 text-xs dark:bg-orange-500/15"
                        >
                          <span className="font-bold text-orange-900 dark:text-orange-200">
                            Pending Offer: ₹{o.offeredPrice.toLocaleString('en-IN')}
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                sellerApi
                                  .acceptOffer(o._id, { reserveListing: true })
                                  .then(() => loadMessages(activeConv._id, false))
                                  .catch(() => setFeedback('Could not accept offer right now.'))
                              }
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 font-bold text-white"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                sellerApi
                                  .rejectOffer(o._id)
                                  .then(() => loadMessages(activeConv._id, false))
                                  .catch(() => setFeedback('Could not decline offer.'))
                              }
                              className="rounded-lg bg-red-600 px-2.5 py-1 font-bold text-white"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {activeConv.listing?._id && showDealDrawer && (
                <div className="max-h-52 shrink-0 overflow-y-auto border-b border-[var(--color-border)]">
                  <DealConversationPanel
                    conversation={activeConv}
                    currentUser={user}
                    offers={offers}
                  />
                </div>
              )}

              {/* Dedicated Scrollable Messages Viewport */}
              <div className="relative flex min-h-0 flex-1 flex-col">
                <div
                  ref={containerRef}
                  onScroll={handleContainerScroll}
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-[var(--color-bg)]/45 p-4 dark:bg-[var(--color-surface-input)]"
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
                    <div className="space-y-2.5 py-6 text-center text-xs text-[var(--color-text-muted)]">
                      Loading conversation...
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
                          <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                            <div
                              className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm shadow-2xs sm:max-w-[74%] ${
                                mine
                                  ? 'rounded-br-sm bg-gradient-to-br from-orange-500 to-orange-600 text-white'
                                  : 'rounded-bl-sm border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]'
                              }`}
                            >
                              {msg.spamFlag && (
                                <div className="mb-1.5 flex items-center gap-1 rounded-lg bg-red-600/90 px-2 py-1 text-[10px] font-bold text-white">
                                  <AlertTriangle className="h-3 w-3" /> Caution: {msg.suspiciousReason}
                                </div>
                              )}
                              {msg.imageUrl && (
                                <img
                                  src={resolveMediaUrl(msg.imageUrl)}
                                  alt="Attachment"
                                  onLoad={handleMediaLoad}
                                  className="mb-2 max-h-56 rounded-xl object-cover"
                                />
                              )}
                              {msg.voiceUrl && (
                                <audio
                                  controls
                                  src={resolveMediaUrl(msg.voiceUrl)}
                                  className="mb-2 max-w-full"
                                />
                              )}
                              {msg.documentUrl && (
                                <a
                                  href={resolveMediaUrl(msg.documentUrl)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={`mb-2 flex items-center gap-1.5 rounded-lg p-2 text-xs underline ${
                                    mine
                                      ? 'bg-orange-700/70 text-white'
                                      : 'bg-[var(--color-surface-soft)] text-[var(--color-text)]'
                                  }`}
                                >
                                  <FileText className="h-4 w-4 shrink-0" />
                                  <span className="truncate">
                                    {msg.attachmentName || 'Document Attachment'}
                                  </span>
                                </a>
                              )}
                              {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                              {msg.translatedText && (
                                <p className="mt-1 border-t border-white/20 pt-1 text-xs opacity-90">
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
                                className={`mt-1.5 flex items-center justify-end gap-2 text-[10px] ${
                                  mine ? 'text-orange-100' : 'text-[var(--color-text-subtle)]'
                                }`}
                              >
                                {!msg._id.startsWith('temp-') && (
                                  <button
                                    type="button"
                                    onClick={() => handlePinToggle(msg._id)}
                                    title={msg.pinned ? 'Unpin' : 'Pin message'}
                                    className="opacity-80 hover:opacity-100"
                                  >
                                    <Pin className={`h-3 w-3 ${msg.pinned ? 'fill-current' : ''}`} />
                                  </button>
                                )}
                                {msg.text && !msg._id.startsWith('temp-') && (
                                  <button
                                    type="button"
                                    onClick={() => handleTranslate(msg._id)}
                                    title="Translate"
                                    className="opacity-80 hover:opacity-100"
                                  >
                                    <Languages className="h-3 w-3" />
                                  </button>
                                )}
                                <span>{formatMessageTime(msg.createdAt)}</span>
                                {mine &&
                                  (msg.localStatus === 'sending' ? (
                                    <Clock className="h-3 w-3 opacity-80" />
                                  ) : msg.isRead || msg.deliveryStatus === 'READ' ? (
                                    <CheckCheck className="h-3.5 w-3.5 text-emerald-200" />
                                  ) : msg.deliveryStatus === 'DELIVERED' ? (
                                    <CheckCheck className="h-3.5 w-3.5 opacity-70" />
                                  ) : (
                                    <Check className="h-3.5 w-3.5" />
                                  ))}
                              </div>
                            </div>
                          </div>
                        </Fragment>
                      );
                    })
                  )}
                  {isTyping && (
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1 text-xs font-medium text-[var(--color-text-muted)]">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" />
                      {activeConv.otherUser.name} is typing...
                    </div>
                  )}
                  <div ref={bottomAnchorRef} />
                </div>

                {/* Floating Smart-Scroll / New Messages Pill */}
                {(showScrollBottomButton || newMessagesBelow > 0) && (
                  <button
                    type="button"
                    onClick={() => scrollToBottom('smooth')}
                    className="absolute right-4 bottom-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-orange-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg transition hover:bg-orange-600"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                    {newMessagesBelow > 0
                      ? `${newMessagesBelow} New Message${newMessagesBelow > 1 ? 's' : ''}`
                      : 'Latest messages'}
                  </button>
                )}
              </div>

              {/* Quick Reply Chips */}
              {!activeConv.isBlocked && quickReplies.length > 0 && (
                <div className="flex shrink-0 gap-1.5 overflow-x-auto border-t border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2">
                  {quickReplies.map((qr, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleTypingChange(qr.text)}
                      className="shrink-0 rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-500/20 dark:text-orange-300"
                    >
                      {qr.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Fixed Bottom Composer */}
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
                    onSelect={(emoji) => handleTypingChange(`${text}${emoji}`)}
                  />
                  <button
                    type="button"
                    onClick={() => setEmojiOpen((v) => !v)}
                    title="Emoji picker"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-orange-400 hover:text-orange-500"
                  >
                    <Smile className="h-4 w-4" />
                  </button>
                  <label
                    title="Upload image"
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-orange-400 hover:text-orange-500"
                  >
                    <ImagePlus className="h-4 w-4" />
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleSendImage}
                      className="hidden"
                    />
                  </label>
                  <label
                    title="Attach PDF or document"
                    className="hidden h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-orange-400 hover:text-orange-500 sm:flex"
                  >
                    <FileText className="h-4 w-4" />
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={handleSendDocument}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={toggleVoiceRecord}
                    title={recording ? 'Stop & send voice note' : 'Record voice note'}
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                      recording
                        ? 'animate-pulse border-red-500 bg-red-500 text-white'
                        : 'border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-orange-400 hover:text-orange-500'
                    }`}
                  >
                    {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                  <textarea
                    ref={composerRef}
                    rows={1}
                    value={text}
                    onChange={(e) => handleTypingChange(e.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder="Type a reply (Enter to send, Shift+Enter for newline)..."
                    className="seller-input min-h-[40px] max-h-28 flex-1 resize-none rounded-xl px-4 py-2 text-sm leading-5"
                  />
                  <button
                    type="submit"
                    disabled={sending || !text.trim()}
                    className="seller-btn-primary inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>

      {/* Quick Replies & Auto-FAQ Settings Modal */}
      {faqModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleSaveFaqSettings} className="seller-card w-full max-w-lg space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[var(--color-text)]">Quick Replies &amp; Auto-FAQ</h3>
              <button type="button" onClick={() => setFaqModalOpen(false)}>
                <X className="h-5 w-5 text-[var(--color-text-muted)]" />
              </button>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--color-border)] p-3 text-xs font-semibold text-[var(--color-text)]">
              <input
                type="checkbox"
                checked={autoFaqEnabled}
                onChange={(e) => setAutoFaqEnabled(e.target.checked)}
                className="h-4 w-4 accent-orange-600"
              />
              <span>Automatically reply to new buyer enquiries with my FAQ greeting</span>
            </label>
            <textarea
              rows={3}
              value={autoFaqMessage}
              onChange={(e) => setAutoFaqMessage(e.target.value)}
              placeholder="Automatic FAQ greeting..."
              className="seller-input w-full rounded-xl p-3 text-xs"
            />
            <button type="submit" className="seller-btn-primary w-full rounded-xl py-2.5 text-xs font-bold">
              Save Chat Automation
            </button>
          </form>
        </div>
      )}

      {reportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleSubmitReport} className="seller-card w-full max-w-md space-y-4 p-6">
            <h3 className="text-lg font-bold text-[var(--color-text)]">Report User</h3>
            <textarea
              required
              minLength={5}
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Describe spam, phishing links, or abusive behavior..."
              className="seller-input w-full rounded-xl p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="seller-btn-secondary rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button type="submit" className="seller-btn-primary rounded-xl px-4 py-2 text-xs font-bold">
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
