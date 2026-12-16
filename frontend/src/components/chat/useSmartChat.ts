import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { MessageItem } from '../../types/seller.types';

export type ChatScrollMode = 'none' | 'initial' | 'send' | 'incoming' | 'prepend';

export function formatMessageTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export function getMessageDayKey(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatChatDateSeparator(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';

  const now = new Date();
  const todayKey = getMessageDayKey(now.toISOString());
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = getMessageDayKey(yest.toISOString());
  const key = getMessageDayKey(iso);

  if (key === todayKey) return 'Today';
  if (key === yestKey) return 'Yesterday';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

export function mergeUniqueMessages(
  current: MessageItem[],
  incoming: MessageItem[],
  prepend = false
): MessageItem[] {
  const combined = prepend ? [...incoming, ...current] : [...current, ...incoming];
  const seen = new Set<string>();
  const deduped: MessageItem[] = [];
  for (const item of combined) {
    if (!item?._id || seen.has(item._id)) continue;
    seen.add(item._id);
    deduped.push(item);
  }
  return deduped;
}

interface UseSmartChatScrollOptions {
  messagesLength: number;
  activeConvId: string;
  hasMore: boolean;
  loadingOlder: boolean;
  loadingThread: boolean;
  onLoadOlder: () => Promise<void> | void;
}

/**
 * Shared WhatsApp-grade smart auto-scroll & infinite history anchor hook.
 * Guarantees:
 * - Opens new conversations cleanly at the latest message without page-level jumps.
 * - Scrolls down when sending or receiving while near the bottom.
 * - Preserves exact reading position when user scrolls up and shows a floating unread count.
 * - Restores exact scrollTop delta when prepending older paginated history.
 * - Handles delayed image/media loads cleanly without breaking upward reading positions.
 */
export function useSmartChatScroll({
  messagesLength,
  activeConvId,
  hasMore,
  loadingOlder,
  loadingThread,
  onLoadOlder,
}: UseSmartChatScrollOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const scrollModeRef = useRef<ChatScrollMode>('initial');
  const prependMetricsRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const loadOlderLockRef = useRef(false);

  const [newMessagesBelow, setNewMessagesBelow] = useState(0);
  const [showScrollBottomButton, setShowScrollBottomButton] = useState(false);

  const checkNearBottom = useCallback((el: HTMLDivElement | null) => {
    if (!el) return true;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    return distance <= 96;
  }, []);

  const prepareInitialScroll = useCallback(() => {
    scrollModeRef.current = 'initial';
    isNearBottomRef.current = true;
    prependMetricsRef.current = null;
    setNewMessagesBelow(0);
    setShowScrollBottomButton(false);
  }, []);

  const prepareSendScroll = useCallback(() => {
    scrollModeRef.current = 'send';
    isNearBottomRef.current = true;
    setNewMessagesBelow(0);
    setShowScrollBottomButton(false);
  }, []);

  const preparePrependScroll = useCallback(() => {
    const el = containerRef.current;
    if (el) {
      prependMetricsRef.current = {
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
      };
    }
    scrollModeRef.current = 'prepend';
  }, []);

  const notifyIncomingMessage = useCallback(
    (isMine: boolean) => {
      const nearBottom = checkNearBottom(containerRef.current);
      isNearBottomRef.current = nearBottom;
      if (isMine || nearBottom) {
        scrollModeRef.current = 'incoming';
        setNewMessagesBelow(0);
        setShowScrollBottomButton(false);
      } else {
        scrollModeRef.current = 'none';
        setNewMessagesBelow((count) => count + 1);
        setShowScrollBottomButton(true);
      }
    },
    [checkNearBottom]
  );

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = containerRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    scrollModeRef.current = 'none';
    setNewMessagesBelow(0);
    setShowScrollBottomButton(false);
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleMediaLoad = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (isNearBottomRef.current || scrollModeRef.current === 'initial') {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const handleContainerScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;

    const nearBottom = checkNearBottom(el);
    isNearBottomRef.current = nearBottom;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottomButton(distanceFromBottom > 150);
    if (nearBottom) {
      setNewMessagesBelow(0);
    }

    if (
      el.scrollTop <= 72 &&
      hasMore &&
      !loadingOlder &&
      !loadingThread &&
      !loadOlderLockRef.current
    ) {
      loadOlderLockRef.current = true;
      Promise.resolve(onLoadOlder()).finally(() => {
        loadOlderLockRef.current = false;
      });
    }
  }, [checkNearBottom, hasMore, loadingOlder, loadingThread, onLoadOlder]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const mode = scrollModeRef.current;
    if (mode === 'prepend' && prependMetricsRef.current) {
      const { scrollHeight: prevHeight, scrollTop: prevTop } = prependMetricsRef.current;
      const heightDiff = el.scrollHeight - prevHeight;
      el.scrollTop = Math.max(0, prevTop + heightDiff);
      prependMetricsRef.current = null;
      scrollModeRef.current = 'none';
      return;
    }

    if (mode === 'initial') {
      el.scrollTop = el.scrollHeight;
      scrollModeRef.current = 'none';
      isNearBottomRef.current = true;
      setNewMessagesBelow(0);
      setShowScrollBottomButton(false);
      return;
    }

    if (mode === 'send') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      scrollModeRef.current = 'none';
      isNearBottomRef.current = true;
      setNewMessagesBelow(0);
      setShowScrollBottomButton(false);
      return;
    }

    if (mode === 'incoming') {
      if (isNearBottomRef.current) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      }
      scrollModeRef.current = 'none';
    }
  }, [messagesLength, activeConvId]);

  return {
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
  };
}
