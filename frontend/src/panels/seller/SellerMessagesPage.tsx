import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  Ban,
  Check,
  CheckCheck,
  FileText,
  Flag,
  ImagePlus,
  Languages,
  MessageSquare,
  Mic,
  Pin,
  Search,
  Send,
  Settings2,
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
import type { ConversationItem, MessageItem, OfferItem } from '../../types/seller.types';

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
  } = useSellerSocket();
  const [searchParams] = useSearchParams();

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState(searchParams.get('conversation') || '');
  const [activeConv, setActiveConv] = useState<ConversationItem | null>(null);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [offers, setOffers] = useState<OfferItem[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Quick Replies & Auto-FAQ
  const [quickReplies, setQuickReplies] = useState<Array<{ label: string; text: string }>>([]);
  const [autoFaqEnabled, setAutoFaqEnabled] = useState(false);
  const [autoFaqMessage, setAutoFaqMessage] = useState('');
  const [faqModalOpen, setFaqModalOpen] = useState(false);

  // Report modal
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [feedback, setFeedback] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const activeConvIdRef = useRef(activeConvId);
  activeConvIdRef.current = activeConvId;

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
    async (convId: string) => {
      if (!convId) {
        setActiveConv(null);
        setMessages([]);
        setOffers([]);
        return;
      }
      try {
        const res = await sellerApi.getConversationMessages(convId, {
          search: msgSearch.trim() || undefined,
          limit: 60,
        });
        setActiveConv(res.data.data.conversation);
        setMessages(res.data.data.messages || []);
        setOffers(res.data.data.offers || []);
        refreshBadges();
      } catch {
        setMessages([]);
      }
    },
    [msgSearch, refreshBadges]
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
    const t = setTimeout(loadConversations, 150);
    return () => clearTimeout(t);
  }, [loadConversations]);

  useEffect(() => {
    if (activeConvId) {
      loadMessages(activeConvId);
      socket?.emit('conversation:join', activeConvId);
      return () => {
        socket?.emit('conversation:leave', activeConvId);
      };
    }
  }, [activeConvId, loadMessages, socket]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    const unsubMsg = onIncomingMessage((msg) => {
      if (msg.conversationId === activeConvId) {
        setMessages((prev) =>
          prev.some((m) => m._id === msg._id) ? prev : [...prev, msg]
        );
        if (msg.receiverId === user?.id) {
          sellerApi.markMessageRead(msg._id).catch(() => null);
        }
      }
      loadConversations();
    });

    const unsubDel = onDeliveryUpdated((u) => {
      if (u.conversationId === activeConvId) {
        setMessages((prev) =>
          prev.map((m) =>
            m._id === u.messageId ? { ...m, deliveryStatus: u.deliveryStatus } : m
          )
        );
      }
    });

    const unsubPin = onPinUpdated((u) => {
      if (u.conversationId === activeConvId) {
        setMessages((prev) =>
          prev.map((m) => (m._id === u.messageId ? { ...m, pinned: u.pinned } : m))
        );
      }
    });

    const handleRead = (payload: { conversationId: string; readAt: string }) => {
      if (payload.conversationId === activeConvId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.senderId === user?.id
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
      socket?.off('message:read', handleRead);
    };
  }, [
    activeConvId,
    onIncomingMessage,
    onDeliveryUpdated,
    onPinUpdated,
    loadConversations,
    socket,
    user?.id,
  ]);

  const handleTypingChange = (val: string) => {
    setText(val);
    if (activeConvId) {
      socket?.emit('typing', { conversationId: activeConvId, isTyping: val.trim().length > 0 });
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConvId || !text.trim() || sending) return;
    setSending(true);
    try {
      socket?.emit('typing', { conversationId: activeConvId, isTyping: false });
      const res = await sellerApi.sendMessage({
        conversationId: activeConvId,
        text: text.trim(),
      });
      setMessages((prev) =>
        prev.some((m) => m._id === res.data.data.message._id)
          ? prev
          : [...prev, res.data.data.message]
      );
      setText('');
      loadConversations();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Failed to send message';
      setFeedback(msg);
    } finally {
      setSending(false);
    }
  };

  const handleSendImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConvId) return;
    setSending(true);
    try {
      const compressed = await compressImageFile(file);
      const up = await sellerApi.uploadChatImage(compressed);
      const res = await sellerApi.sendMessage({
        conversationId: activeConvId,
        imageUrl: up.data.data.url,
      });
      setMessages((prev) => [...prev, res.data.data.message]);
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
      const res = await sellerApi.sendMessage({
        conversationId: activeConvId,
        documentUrl: up.data.data.url,
        attachmentName: up.data.data.originalName || file.name,
      });
      setMessages((prev) => [...prev, res.data.data.message]);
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
          const res = await sellerApi.sendMessage({
            conversationId: activeConvId,
            voiceUrl: up.data.data.url,
          });
          setMessages((prev) => [...prev, res.data.data.message]);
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
      loadConversations();
    } catch {
      setFeedback('Could not update archive status.');
    }
  };

  const handleBlockToggle = async () => {
    if (!activeConv) return;
    await sellerApi.blockConversation(activeConv._id, !activeConv.blockedByMe);
    loadMessages(activeConv._id);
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Buyer Messages &amp; Smart Inbox</h2>
          <p className="text-sm text-slate-500">
            Real-time Socket.IO chat, voice notes, document sharing, pinned messages, offers &amp;
            anti-spam safety.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFaqModalOpen(true)}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
          >
            <Settings2 className="h-4 w-4 text-orange-600" /> Quick Replies &amp; Auto-FAQ
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="seller-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-orange-600" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
            <span>Sound</span>
          </button>
          <button
            type="button"
            onClick={() => setUnreadOnly((u) => !u)}
            className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
              unreadOnly
                ? 'border-orange-500 bg-orange-50 text-orange-700'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            Unread Only
          </button>
          <button
            type="button"
            onClick={() => {
              setShowArchived((a) => !a);
              setActiveConvId('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              showArchived
                ? 'border-orange-500 bg-orange-50 text-orange-700'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            <Archive className="h-4 w-4" />
            <span>{showArchived ? 'Archived' : 'Archive'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-xs font-semibold text-orange-800">
          {feedback}
        </div>
      )}

      <div className="seller-card grid h-[690px] overflow-hidden lg:grid-cols-12">
        {/* Conversation List */}
        <div className="flex flex-col border-b border-slate-200 lg:col-span-4 lg:border-r lg:border-b-0">
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search buyer or product..."
                className="seller-input w-full rounded-xl py-2 pr-3 pl-9 text-xs"
              />
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {conversations.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <MessageSquare className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 font-semibold text-gray-800">No conversations</p>
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = conv._id === activeConvId;
                const isOnline = onlineUserIds.has(conv.otherUser.id) || conv.otherUser.online;
                return (
                  <button
                    key={conv._id}
                    type="button"
                    onClick={() => setActiveConvId(conv._id)}
                    className={`flex w-full items-start gap-3 p-3.5 text-left transition ${
                      isSelected ? 'bg-orange-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-orange-700">
                        {conv.otherUser.name.slice(0, 2).toUpperCase()}
                      </div>
                      <span
                        className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                          isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-bold text-gray-900">
                          {conv.otherUser.name}
                        </p>
                        {conv.unreadCount > 0 && (
                          <span className="rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11px] font-semibold text-orange-600">
                        {conv.listing?.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {conv.suspiciousFlagged ? '⚠️ ' : ''}
                        {conv.lastMessageText}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Chat Thread */}
        <div className="flex flex-col bg-slate-50/60 lg:col-span-8">
          {!activeConv ? (
            <div className="m-auto p-8 text-center text-sm text-slate-500">
              Select a conversation to view buyer enquiries and reply live.
            </div>
          ) : (
            <>
              {/* Header & Listing Strip */}
              <div className="border-b border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-gray-900">{activeConv.otherUser.name}</p>
                    <p className="text-xs text-slate-500">
                      {typingByConversation[activeConv._id]
                        ? 'Typing...'
                        : onlineUserIds.has(activeConv.otherUser.id) || activeConv.otherUser.online
                          ? 'Online now'
                          : lastSeenByUser[activeConv.otherUser.id] || activeConv.otherUser.lastSeenAt
                            ? `Last seen ${new Date(
                                lastSeenByUser[activeConv.otherUser.id] ||
                                  activeConv.otherUser.lastSeenAt ||
                                  ''
                              ).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
                            : 'Offline'}{' '}
                      {activeConv.otherUser.city ? `· ${activeConv.otherUser.city}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={msgSearch}
                      onChange={(e) => setMsgSearch(e.target.value)}
                      placeholder="Search in chat..."
                      className="seller-input rounded-lg px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleArchiveToggle}
                      className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <Archive className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleBlockToggle}
                      className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-600"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      {activeConv.blockedByMe ? 'Unblock' : 'Block'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportModalOpen(true)}
                      className="seller-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {pinnedMessages.length > 0 && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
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
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs"
                        >
                          <span className="font-bold text-orange-900">
                            Pending Offer: ₹{o.offeredPrice.toLocaleString('en-IN')}
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                sellerApi
                                  .acceptOffer(o._id, { reserveListing: true })
                                  .then(() => loadMessages(activeConv._id))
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
                                  .then(() => loadMessages(activeConv._id))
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

              {activeConv.listing?._id && (
                <DealConversationPanel
                  conversation={activeConv}
                  currentUser={user}
                  offers={offers}
                />
              )}

              {/* Messages List */}
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {messages.map((msg) => {
                  const mine = msg.senderId === user?.id;
                  return (
                    <div key={msg._id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-2xs ${
                          mine
                            ? 'bg-orange-500 text-white'
                            : 'border border-slate-200 bg-white text-gray-900'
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
                              mine ? 'bg-orange-600 text-white' : 'bg-slate-100 text-gray-800'
                            }`}
                          >
                            <FileText className="h-4 w-4" />
                            <span>{msg.attachmentName || 'Document Attachment'}</span>
                          </a>
                        )}
                        {msg.text && <p className="whitespace-pre-wrap">{msg.text}</p>}
                        {msg.translatedText && (
                          <p className="mt-1 border-t border-black/10 pt-1 text-xs opacity-90">
                            {msg.translatedText}
                          </p>
                        )}
                        <div
                          className={`mt-1.5 flex items-center justify-end gap-2 text-[10px] ${
                            mine ? 'text-orange-100' : 'text-slate-400'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handlePinToggle(msg._id)}
                            title={msg.pinned ? 'Unpin' : 'Pin message'}
                            className="hover:opacity-100"
                          >
                            <Pin className={`h-3 w-3 ${msg.pinned ? 'fill-current' : ''}`} />
                          </button>
                          {msg.text && (
                            <button
                              type="button"
                              onClick={() => handleTranslate(msg._id)}
                              title="Translate"
                              className="hover:opacity-100"
                            >
                              <Languages className="h-3 w-3" />
                            </button>
                          )}
                          <span>
                            {new Date(msg.createdAt).toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {mine &&
                            (msg.isRead || msg.deliveryStatus === 'READ' ? (
                              <CheckCheck className="h-3.5 w-3.5" />
                            ) : msg.deliveryStatus === 'DELIVERED' ? (
                              <CheckCheck className="h-3.5 w-3.5 opacity-60" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {/* Quick Reply Chips */}
              {!activeConv.isBlocked && quickReplies.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto border-t border-slate-200 bg-white px-3 py-2">
                  {quickReplies.map((qr, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setText(qr.text)}
                      className="shrink-0 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100"
                    >
                      {qr.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Composer */}
              {activeConv.isBlocked ? (
                <div className="border-t border-slate-200 bg-red-50 p-3 text-center text-xs font-semibold text-red-700">
                  Messaging is disabled in this blocked conversation.
                </div>
              ) : (
                <form
                  onSubmit={handleSendText}
                  className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
                >
                  <label
                    title="Upload image"
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:border-orange-400 hover:text-orange-600"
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
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:border-orange-400 hover:text-orange-600"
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
                        ? 'border-red-500 bg-red-500 text-white animate-pulse'
                        : 'border-slate-200 text-slate-600 hover:border-orange-400 hover:text-orange-600'
                    }`}
                  >
                    {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                  <input
                    type="text"
                    value={text}
                    onChange={(e) => handleTypingChange(e.target.value)}
                    placeholder="Type a reply to the buyer..."
                    className="seller-input flex-1 rounded-xl px-4 py-2.5 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={sending || !text.trim()}
                    className="seller-btn-primary inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                    <span>Send</span>
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>

      {/* Quick Replies & Auto-FAQ Settings Modal */}
      {faqModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSaveFaqSettings} className="seller-card w-full max-w-lg space-y-4 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900">Quick Replies &amp; Auto-FAQ</h3>
              <button type="button" onClick={() => setFaqModalOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 p-3 text-xs font-semibold">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSubmitReport} className="seller-card w-full max-w-md space-y-4 p-6">
            <h3 className="text-lg font-bold text-gray-900">Report User</h3>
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
