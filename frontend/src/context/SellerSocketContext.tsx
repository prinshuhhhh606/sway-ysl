import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { clearFrontendApiCache, getAccessToken } from '../api/axiosInstance';
import { sellerApi } from '../api/seller.api';
import { useAuth } from './AuthContext';
import { getSocketBaseUrl } from '../utils/mediaUrl';
import type { MessageItem, NotificationItem } from '../types/seller.types';

export interface LogisticsDeliveryEvent {
  eventType:
    | 'delivery:updated'
    | 'delivery:location'
    | 'delivery:request'
    | 'delivery:booking-created'
    | 'delivery:rider-assigned'
    | 'delivery:rider-rejected'
    | 'delivery:pickup-ready'
    | 'delivery:picked-up'
    | 'delivery:location-updated'
    | 'delivery:in-transit'
    | 'delivery:delivered'
    | 'delivery:assignment-failed';
  deliveryId: string;
  status?: string;
  bookingNumber?: string;
  pickupCity?: string;
  dropoffCity?: string;
  vehicleType?: string;
  riderName?: string;
  reason?: string;
  liveLocation?: {
    lat?: number | null;
    lng?: number | null;
    heading?: number;
    speedKmH?: number;
    updatedAt?: string | null;
  };
  estimatedArrivalAt?: string | null;
}

interface DeliveryUpdate {
  conversationId: string;
  messageId: string;
  deliveryStatus: 'SENT' | 'DELIVERED' | 'READ';
}

interface PinUpdate {
  conversationId: string;
  messageId: string;
  pinned: boolean;
}

export interface DealUpdate {
  dealId: string;
  conversationId: string;
  listingId: string;
  status: string;
  completionStatus?: string;
  finalAgreedPrice: number;
  updatedAt?: string;
}

interface SellerSocketContextValue {
  socket: Socket | null;
  connected: boolean;
  onlineUserIds: Set<string>;
  lastSeenByUser: Record<string, string>;
  typingByConversation: Record<string, boolean>;
  unreadMessages: number;
  unreadNotifications: number;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  refreshBadges: () => Promise<void>;
  onIncomingMessage: (cb: (msg: MessageItem) => void) => () => void;
  onIncomingNotification: (cb: (notif: NotificationItem) => void) => () => void;
  onDeliveryUpdated: (cb: (u: DeliveryUpdate) => void) => () => void;
  onLogisticsDeliveryUpdated: (cb: (e: LogisticsDeliveryEvent) => void) => () => void;
  onPinUpdated: (cb: (u: PinUpdate) => void) => () => void;
  onOfferUpdated: (cb: (u: { offerId: string; status: string }) => void) => () => void;
  onDealUpdated: (cb: (u: DealUpdate) => void) => () => void;
}

const SellerSocketContext = createContext<SellerSocketContextValue | undefined>(undefined);

function playSoftPing() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(720, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(980, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.22);
  } catch {
    // Ignore autoplay restriction
  }
}

export function SellerSocketProvider({
  children,
  conversationRole = 'seller',
}: {
  children: ReactNode;
  conversationRole?: 'seller' | 'buyer';
}) {
  const { user, isAuthenticated } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [lastSeenByUser, setLastSeenByUser] = useState<Record<string, string>>({});
  const [typingByConversation, setTypingByConversation] = useState<Record<string, boolean>>({});
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const msgListenersRef = useRef<Set<(msg: MessageItem) => void>>(new Set());
  const notifListenersRef = useRef<Set<(notif: NotificationItem) => void>>(new Set());
  const deliveryListenersRef = useRef<Set<(u: DeliveryUpdate) => void>>(new Set());
  const logisticsDeliveryListenersRef = useRef<Set<(e: LogisticsDeliveryEvent) => void>>(new Set());
  const pinListenersRef = useRef<Set<(u: PinUpdate) => void>>(new Set());
  const offerListenersRef = useRef<Set<(u: { offerId: string; status: string }) => void>>(
    new Set()
  );
  const dealListenersRef = useRef<Set<(u: DealUpdate) => void>>(new Set());
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const userIdRef = useRef(user?.id);
  userIdRef.current = user?.id;

  const refreshBadges = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const [convRes, notifRes] = await Promise.all([
        sellerApi.getConversations({ role: conversationRole, archived: 'false' }),
        sellerApi.getNotifications('ALL'),
      ]);
      const msgCount = (convRes.data.data.conversations || []).reduce(
        (sum, c) => sum + (c.unreadCount || 0),
        0
      );
      setUnreadMessages(msgCount);
      setUnreadNotifications(notifRes.data.data.unreadCount || 0);
    } catch {
      // Ignore badge fetch errors on initial load
    }
  }, [isAuthenticated, conversationRole]);

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    const token = getAccessToken();
    if (!token) return;

    refreshBadges();

    let disposed = false;
    let sock: Socket | null = null;

    const connectTimer = window.setTimeout(() => {
      if (disposed) return;
      sock = io(getSocketBaseUrl(), {
        auth: (cb) => cb({ token: getAccessToken() }),
        transports: ['polling', 'websocket'],
        withCredentials: true,
      });

      sock.on('connect', () => setConnected(true));
      sock.on('disconnect', () => setConnected(false));

      sock.on('presence:sync', (data: { onlineUserIds: string[] }) => {
        setOnlineUserIds(new Set(data.onlineUserIds || []));
      });

      sock.on(
        'user:presence',
        ({ userId, online, lastSeenAt }: { userId: string; online: boolean; lastSeenAt?: string }) => {
          setOnlineUserIds((prev) => {
            const next = new Set(prev);
            if (online) next.add(userId);
            else next.delete(userId);
            return next;
          });
          if (lastSeenAt) {
            setLastSeenByUser((prev) => ({ ...prev, [userId]: lastSeenAt }));
          }
        }
      );

      sock.on(
        'conversation:typing',
        ({ conversationId, isTyping }: { conversationId: string; isTyping: boolean }) => {
          setTypingByConversation((prev) => ({ ...prev, [conversationId]: Boolean(isTyping) }));
        }
      );

      sock.on('message:new', (msg: MessageItem) => {
        if (msg.senderId !== userIdRef.current) {
          if (soundRef.current) playSoftPing();
          sock?.emit('message:delivered', {
            messageId: msg._id,
            conversationId: msg.conversationId,
          });
        }
        clearFrontendApiCache('/messages/conversations');
        clearFrontendApiCache('/users/buyer-dashboard');
        clearFrontendApiCache('/seller/dashboard');
        refreshBadges();
        msgListenersRef.current.forEach((cb) => cb(msg));
      });

      sock.on('message:delivery-status', (update: DeliveryUpdate) => {
        deliveryListenersRef.current.forEach((cb) => cb(update));
      });

      const forwardLogistics =
        (eventType: LogisticsDeliveryEvent['eventType']) =>
        (payload: Record<string, unknown>) => {
          if (eventType !== 'delivery:location' && eventType !== 'delivery:location-updated') {
            clearFrontendApiCache('/delivery');
            clearFrontendApiCache('/delivery-requests');
            clearFrontendApiCache('/orders');
            clearFrontendApiCache('/seller/dashboard');
            clearFrontendApiCache('/seller/orders');
            clearFrontendApiCache('/users/buyer-dashboard');
          }
          const ev: LogisticsDeliveryEvent = {
            eventType,
            deliveryId: String(payload?.deliveryId || ''),
            status: payload?.status ? String(payload.status) : undefined,
            bookingNumber: payload?.bookingNumber ? String(payload.bookingNumber) : undefined,
            pickupCity: payload?.pickupCity ? String(payload.pickupCity) : undefined,
            dropoffCity: payload?.dropoffCity ? String(payload.dropoffCity) : undefined,
            vehicleType: payload?.vehicleType ? String(payload.vehicleType) : undefined,
            riderName: payload?.riderName ? String(payload.riderName) : undefined,
            reason: payload?.reason ? String(payload.reason) : undefined,
            liveLocation: payload?.liveLocation as LogisticsDeliveryEvent['liveLocation'],
            estimatedArrivalAt: payload?.estimatedArrivalAt
              ? String(payload.estimatedArrivalAt)
              : undefined,
          };
          logisticsDeliveryListenersRef.current.forEach((cb) => cb(ev));
        };

      sock.on('delivery:updated', forwardLogistics('delivery:updated'));
      sock.on('delivery:location', forwardLogistics('delivery:location'));
      sock.on('delivery:request', forwardLogistics('delivery:request'));
      sock.on('delivery:booking-created', forwardLogistics('delivery:booking-created'));
      sock.on('delivery:rider-assigned', forwardLogistics('delivery:rider-assigned'));
      sock.on('delivery:rider-rejected', forwardLogistics('delivery:rider-rejected'));
      sock.on('delivery:pickup-ready', forwardLogistics('delivery:pickup-ready'));
      sock.on('delivery:picked-up', forwardLogistics('delivery:picked-up'));
      sock.on('delivery:location-updated', forwardLogistics('delivery:location-updated'));
      sock.on('delivery:in-transit', forwardLogistics('delivery:in-transit'));
      sock.on('delivery:delivered', forwardLogistics('delivery:delivered'));
      sock.on('delivery:assignment-failed', forwardLogistics('delivery:assignment-failed'));

      sock.on('message:pinned', (update: PinUpdate) => {
        pinListenersRef.current.forEach((cb) => cb(update));
      });

      sock.on('offer:updated', (update: { offerId: string; status: string }) => {
        clearFrontendApiCache('/offers/buyer');
        clearFrontendApiCache('/offers/seller');
        clearFrontendApiCache('/seller/dashboard');
        clearFrontendApiCache('/users/buyer-dashboard');
        offerListenersRef.current.forEach((cb) => cb(update));
      });

      sock.on('deal:updated', (update: DealUpdate) => {
        clearFrontendApiCache('/deals/buyer');
        clearFrontendApiCache('/deals/seller');
        clearFrontendApiCache('/orders');
        clearFrontendApiCache('/seller/dashboard');
        clearFrontendApiCache('/users/buyer-dashboard');
        dealListenersRef.current.forEach((cb) => cb(update));
      });

      sock.on('notification:new', (notif: NotificationItem) => {
        clearFrontendApiCache('/notifications');
        clearFrontendApiCache('/seller/notifications');
        clearFrontendApiCache('/users/buyer-dashboard');
        setUnreadNotifications((c) => c + 1);
        if (soundRef.current) playSoftPing();
        notifListenersRef.current.forEach((cb) => cb(notif));
      });

      setSocket(sock);
    }, 0);

    return () => {
      disposed = true;
      window.clearTimeout(connectTimer);
      if (sock) {
        sock.disconnect();
        sock = null;
      }
      setSocket(null);
      setConnected(false);
    };
  }, [isAuthenticated, user?.id, refreshBadges]);

  const onIncomingMessage = useCallback((cb: (msg: MessageItem) => void) => {
    msgListenersRef.current.add(cb);
    return () => {
      msgListenersRef.current.delete(cb);
    };
  }, []);

  const onIncomingNotification = useCallback((cb: (notif: NotificationItem) => void) => {
    notifListenersRef.current.add(cb);
    return () => {
      notifListenersRef.current.delete(cb);
    };
  }, []);

  const onDeliveryUpdated = useCallback((cb: (u: DeliveryUpdate) => void) => {
    deliveryListenersRef.current.add(cb);
    return () => {
      deliveryListenersRef.current.delete(cb);
    };
  }, []);

  const onPinUpdated = useCallback((cb: (u: PinUpdate) => void) => {
    pinListenersRef.current.add(cb);
    return () => {
      pinListenersRef.current.delete(cb);
    };
  }, []);

  const onOfferUpdated = useCallback((cb: (u: { offerId: string; status: string }) => void) => {
    offerListenersRef.current.add(cb);
    return () => {
      offerListenersRef.current.delete(cb);
    };
  }, []);

  const onDealUpdated = useCallback((cb: (u: DealUpdate) => void) => {
    dealListenersRef.current.add(cb);
    return () => {
      dealListenersRef.current.delete(cb);
    };
  }, []);

  const onLogisticsDeliveryUpdated = useCallback((cb: (e: LogisticsDeliveryEvent) => void) => {
    logisticsDeliveryListenersRef.current.add(cb);
    return () => {
      logisticsDeliveryListenersRef.current.delete(cb);
    };
  }, []);

  return (
    <SellerSocketContext.Provider
      value={{
        socket,
        connected,
        onlineUserIds,
        lastSeenByUser,
        typingByConversation,
        unreadMessages,
        unreadNotifications,
        soundEnabled,
        setSoundEnabled,
        refreshBadges,
        onIncomingMessage,
        onIncomingNotification,
        onDeliveryUpdated,
        onPinUpdated,
        onOfferUpdated,
        onDealUpdated,
        onLogisticsDeliveryUpdated,
      }}
    >
      {children}
    </SellerSocketContext.Provider>
  );
}

export function useSellerSocket() {
  const ctx = useContext(SellerSocketContext);
  if (!ctx) {
    throw new Error('useSellerSocket must be used inside SellerSocketProvider');
  }
  return ctx;
}
