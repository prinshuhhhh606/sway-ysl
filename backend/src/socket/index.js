import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { corsOptions } from '../config/cors.js';
import { logger } from '../config/logger.js';
import { verifyAccessToken } from '../services/token.service.js';
import { User } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { SellerStaff } from '../models/SellerStaff.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { AdminRole } from '../models/AdminRole.js';

let ioInstance = null;
const onlineUsers = new Map();

// @desc    Check whether a given user currently has at least one active Socket.IO connection
// @layer   Socket Utility
// @access  Internal
// Ye function socket module ke 'isUserOnline' operation se related hai — onlineUsers map check karke user online hai ya nahi batata hai.
export function isUserOnline(userId) {
  if (!userId) return false;
  const count = onlineUsers.get(userId.toString()) || 0;
  return count > 0;
}

// @desc    Return array of all currently online user ID strings
// @layer   Socket Utility
// @access  Internal
// Ye function socket module ke 'getOnlineUserIds' operation se related hai — sabhi connected online users ki IDs list deta hai.
export function getOnlineUserIds() {
  return Array.from(onlineUsers.keys());
}

// @desc    Verify whether the authenticated socket user belongs to the target chat conversation
// @layer   Socket Security Helper
// @access  Internal
// Ye helper ensure karta hai ki sirf buyerId ya sellerId hi conversation room join ya typing events bhej sake.
async function isConversationParticipant(conversationId, userId) {
  if (!conversationId || !userId || !mongoose.Types.ObjectId.isValid(conversationId)) {
    return false;
  }
  const conv = await Conversation.findById(conversationId).select('buyerId sellerId blockedBy');
  if (!conv) return false;
  if (conv.buyerId.toString() === userId || conv.sellerId.toString() === userId) {
    return true;
  }
  const activeStaff = await SellerStaff.findOne({
    ownerUserId: conv.sellerId,
    staffUserId: userId,
    status: 'ACTIVE',
  }).select('_id');
  return Boolean(activeStaff);
}

// @desc    Verify whether an actor user owns or holds active staff access for a seller tenant room
// @layer   Socket Security Helper
// @access  Internal
// Ye helper check karta hai ki user seller owner ya active SellerStaff member hai tabhi tenant room join karne de.
async function isAuthorizedSellerTenant(ownerUserId, actorUserId) {
  if (!ownerUserId || !actorUserId || !mongoose.Types.ObjectId.isValid(ownerUserId)) {
    return false;
  }
  if (ownerUserId.toString() === actorUserId.toString()) {
    return true;
  }
  const staff = await SellerStaff.findOne({
    ownerUserId,
    staffUserId: actorUserId,
    status: 'ACTIVE',
  }).select('_id');
  return Boolean(staff);
}

// @desc    Initialize Socket.IO server with JWT handshake auth, role rooms, presence tracking & chat event validation
// @layer   Socket Gateway
// @access  Private (Authenticated Sockets)
// Ye function socket module ke 'initSocket' operation se related hai — real-time chat, typing, read/delivery receipts aur admin alerts setup karta hai.
export function initSocket(server) {
  ioInstance = new Server(server, {
    cors: corsOptions,
    transports: ['polling', 'websocket'],
    pingTimeout: 25000,
    pingInterval: 20000,
  });

  ioInstance.engine.on('connection_error', (err) => {
    logger.warn('Socket.IO engine connection error', {
      code: err.code,
      message: err.message,
    });
  });

  // @desc    Authenticate incoming Socket.IO handshake token and attach userId + effective roles
  // @layer   Socket Auth Middleware
  // @access  Private
  // Ye Socket middleware handshake token verify karke inactive ya unauthorized users ka socket connection block karta hai.
  ioInstance.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.replace('Bearer ', '').trim();
      if (!token) {
        return next(new Error('Authentication required'));
      }
      const decoded = verifyAccessToken(token);
      const user = await User.findById(decoded.sub);
      if (!user || !user.isActive) {
        return next(new Error('Invalid or inactive user'));
      }
      if (decoded.tv !== undefined && Number(decoded.tv) !== Number(user.tokenVersion ?? 0)) {
        return next(new Error('Session expired or invalidated'));
      }
      socket.userId = user._id.toString();
      socket.userRoles = user.getEffectiveRoles();
      socket.userRole = user.role;
      return next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  });

  // @desc    Handle newly authenticated socket connection, join user/admin rooms, and broadcast online presence
  // @layer   Socket Event Handler
  // @access  Private
  // Ye handler socket connect hone par personal/admin room join karwata hai aur online presence sync karta hai.
  ioInstance.on('connection', (socket) => {
    const userId = socket.userId;
    socket.join(`user:${userId}`);
    if (
      socket.userRoles?.some((r) => r === 'ADMIN' || r === 'SUPER_ADMIN') ||
      ['ADMIN', 'SUPER_ADMIN'].includes(socket.userRole)
    ) {
      const isSuper = socket.userRoles?.includes('SUPER_ADMIN') || socket.userRole === 'SUPER_ADMIN';
      if (isSuper) {
        socket.join('admin:room');
      } else {
        AdminRole.findOne({ userId })
          .select('isActive')
          .then((roleDoc) => {
            if (!roleDoc || roleDoc.isActive) {
              socket.join('admin:room');
            }
          })
          .catch(() => {});
      }
    }

    const prevCount = onlineUsers.get(userId) || 0;
    onlineUsers.set(userId, prevCount + 1);
    // @desc    Record seller lastSeenAt timestamp asynchronously upon socket connect
    // @layer   Presence Tracking
    // @access  Internal
    // Ye promise seller ki lastSeenAt timestamp background mein update karta hai.
    Seller.updateOne({ userId }, { $set: { lastSeenAt: new Date() } }).catch(() => {});

    if (prevCount === 0) {
      ioInstance.emit('user:presence', { userId, online: true, lastSeenAt: new Date() });
    }
    socket.emit('presence:sync', { onlineUserIds: getOnlineUserIds() });

    // @desc    Join seller tenant broadcast room after validating ownership or active staff membership
    // @layer   Socket Event Handler
    // @access  Private (Tenant Owner / Active Staff)
    // Ye handler unauthorized user ko kisi aur seller ke tenant updates room join karne se rokta hai.
    socket.on('sellerTenant:join', async (ownerUserId, ack) => {
      try {
        if (await isAuthorizedSellerTenant(ownerUserId, userId)) {
          socket.join(`tenant:${ownerUserId.toString()}`);
          if (typeof ack === 'function') ack({ ok: true });
        } else {
          socket.emit('socket:error', { message: 'Unauthorized seller tenant room access' });
          if (typeof ack === 'function') ack({ ok: false, message: 'Unauthorized seller tenant room access' });
        }
      } catch (err) {
        logger.warn('Failed seller tenant join', { error: err.message });
        if (typeof ack === 'function') ack({ ok: false, message: err.message });
      }
    });

    // @desc    Leave seller tenant broadcast room
    // @layer   Socket Event Handler
    // @access  Private
    // Ye handler client request par seller tenant room leave karta hai.
    socket.on('sellerTenant:leave', (ownerUserId) => {
      if (ownerUserId) {
        socket.leave(`tenant:${ownerUserId.toString()}`);
      }
    });

    // @desc    Join chat conversation room after verifying buyer/seller participant membership
    // @layer   Socket Event Handler
    // @access  Private (Conversation Participant)
    // Ye handler sirf actual buyer ya seller participant ko conversation room join karne deta hai.
    socket.on('conversation:join', async (conversationId) => {
      try {
        if (await isConversationParticipant(conversationId, userId)) {
          socket.join(`conv:${conversationId}`);
        }
      } catch (err) {
        logger.warn('Failed conversation join', { error: err.message });
      }
    });

    // @desc    Leave a chat conversation room
    // @layer   Socket Event Handler
    // @access  Private
    // Ye handler conversation chat room se socket disconnect/leave karwata hai.
    socket.on('conversation:leave', (conversationId) => {
      if (conversationId) {
        socket.leave(`conv:${conversationId}`);
      }
    });

    // @desc    Join an authorized live delivery tracking room for real-time GPS & milestone updates
    // @layer   Socket Event Handler
    // @access  Private (Delivery Buyer / Seller / Assigned Rider / Admin)
    // Ye handler delivery participant ya admin verify hone par hi live delivery tracking room join karwata hai.
    socket.on('delivery:join', async (deliveryId) => {
      try {
        if (!deliveryId || !mongoose.Types.ObjectId.isValid(deliveryId)) return;
        const [{ Delivery }, { USER_ROLES }] = await Promise.all([
          import('../models/Delivery.js'),
          import('../models/User.js'),
        ]);
        const delivery = await Delivery.findById(deliveryId).select('buyerId sellerId riderUserId');
        if (!delivery) return;
        const isAdmin = (socket.userRoles || []).some((r) =>
          [USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN].includes(r)
        );
        const isParticipant =
          delivery.buyerId?.toString() === userId ||
          delivery.sellerId?.toString() === userId ||
          delivery.riderUserId?.toString() === userId;
        if (isAdmin || isParticipant) {
          socket.join(`delivery:${deliveryId}`);
        }
      } catch (err) {
        logger.warn('Failed delivery room join', { error: err.message });
      }
    });

    // @desc    Leave a live delivery tracking room
    // @layer   Socket Event Handler
    // @access  Private
    // Ye handler delivery tracking room se socket disconnect/leave karwata hai.
    socket.on('delivery:leave', (deliveryId) => {
      if (deliveryId) {
        socket.leave(`delivery:${deliveryId}`);
      }
    });

    // @desc    Relay real-time typing indicator to other conversation participant after access check
    // @layer   Socket Event Handler
    // @access  Private (Conversation Participant)
    // Ye handler typing status valid conversation participant verify karke counterparty ko emit karta hai.
    socket.on('typing', async ({ conversationId, isTyping }) => {
      try {
        if (!(await isConversationParticipant(conversationId, userId))) return;
        socket.to(`conv:${conversationId}`).emit('conversation:typing', {
          conversationId,
          userId,
          isTyping: Boolean(isTyping),
        });
      } catch {
        // Ignore invalid conversation id
      }
    });

    // @desc    Acknowledge message delivery receipt and notify sender + conversation room
    // @layer   Socket Event Handler
    // @access  Private (Message Recipient)
    // Ye handler recipient ke socket se message deliver hote hi deliveryStatus 'DELIVERED' mark karke sender ko inform karta hai.
    socket.on('message:delivered', async ({ messageId, conversationId }) => {
      try {
        if (!messageId || !mongoose.Types.ObjectId.isValid(messageId)) return;
        const msg = await Message.findOne({ _id: messageId, receiverId: userId });
        if (!msg) return;
        if (msg.deliveryStatus === 'SENT') {
          msg.deliveryStatus = 'DELIVERED';
          msg.deliveredAt = new Date();
          await msg.save();
          emitToConversation(msg.conversationId, 'message:delivery-status', {
            conversationId: msg.conversationId,
            messageId: msg._id,
            deliveryStatus: 'DELIVERED',
            deliveredAt: msg.deliveredAt,
          });
        }
        if (conversationId) {
          emitToUser(msg.senderId, 'message:delivery-status', {
            conversationId: msg.conversationId,
            messageId: msg._id,
            deliveryStatus: msg.deliveryStatus,
            deliveredAt: msg.deliveredAt,
          });
        }
      } catch {
        // Ignore malformed delivery ack
      }
    });

    // @desc    Decrement active socket count on disconnect and broadcast offline status when last tab closes
    // @layer   Socket Event Handler
    // @access  Private
    // Ye handler last socket tab disconnect hone par user ko offline broadcast karta hai aur lastSeenAt update karta hai.
    socket.on('disconnect', () => {
      const lastSeenAt = new Date();
      // @desc    Update seller lastSeenAt on disconnect
      // @layer   Presence Tracking
      // @access  Internal
      // Ye promise disconnect par seller ke lastSeenAt timestamp ko background mein save karta hai.
      Seller.updateOne({ userId }, { $set: { lastSeenAt } }).catch(() => {});
      const current = onlineUsers.get(userId) || 0;
      if (current <= 1) {
        onlineUsers.delete(userId);
        ioInstance.emit('user:presence', { userId, online: false, lastSeenAt });
      } else {
        onlineUsers.set(userId, current - 1);
      }
    });
  });

  return ioInstance;
}

// @desc    Forcefully terminate all live sockets of a user on suspension or logout-all
// @layer   Socket Broadcaster
// @access  Internal
// Ye function socket module ke 'disconnectUserSockets' operation se related hai — user ke sabhi active tabs par session:revoked emit karke sockets disconnect karta hai.
export function disconnectUserSockets(userId, reason = 'SESSION_REVOKED') {
  if (!ioInstance || !userId) return;
  const uid = userId.toString();
  ioInstance.to(`user:${uid}`).emit('session:revoked', { reason });
  ioInstance.in(`user:${uid}`).disconnectSockets(true);
  onlineUsers.delete(uid);
}

// @desc    Emit a real-time Socket.IO event to all tabs belonging to one user
// @layer   Socket Broadcaster
// @access  Internal
// Ye function socket module ke 'emitToUser' operation se related hai — target user room mein real-time notification ya update bhejta hai.
export function emitToUser(userId, event, payload) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId.toString()}`).emit(event, payload);
}

// @desc    Broadcast live GPS tracking or status event to an authorized delivery room
// @layer   Socket Emitter
// @access  Internal
// Ye helper delivery room subscribers (buyer, seller, assigned rider, admin) ko real-time updates bhejta hai.
export function emitToDelivery(deliveryId, event, payload) {
  if (!ioInstance || !deliveryId) return;
  ioInstance.to(`delivery:${deliveryId.toString()}`).emit(event, payload);
}

// @desc    Emit a real-time Socket.IO event to seller owner and authorized staff tenant room
// @layer   Socket Broadcaster
// @access  Internal
// Ye function socket module ke 'emitToSellerTenant' operation se related hai — seller store ke owner aur staff team members ko live order/offer updates bhejta hai.
export function emitToSellerTenant(tenantId, event, payload) {
  if (!ioInstance || !tenantId) return;
  ioInstance.to(`tenant:${tenantId.toString()}`).emit(event, payload);
}

// @desc    Emit a real-time event (message, deal card, read status) to a conversation room
// @layer   Socket Broadcaster
// @access  Internal
// Ye function socket module ke 'emitToConversation' operation se related hai — chat room ke participants ko live message/typing events bhejta hai.
export function emitToConversation(conversationId, event, payload) {
  if (!ioInstance || !conversationId) return;
  ioInstance.to(`conv:${conversationId.toString()}`).emit(event, payload);
}

// @desc    Broadcast live Trust & Safety, dispute, or listing events to online admins
// @layer   Socket Broadcaster
// @access  Internal
// Ye function socket module ke 'emitAdminEvent' operation se related hai — admin monitoring panel par real-time reports aur disputes push karta hai.
export function emitAdminEvent(type, payload = {}) {
  if (!ioInstance) return;
  ioInstance.to('admin:room').emit('admin:event', {
    type,
    payload,
    timestamp: new Date().toISOString(),
  });
}

// @desc    Return singleton Socket.IO server instance if initialized
// @layer   Socket Utility
// @access  Internal
// Ye getter initialized Socket.IO instance return karta hai.
export function getIO() {
  return ioInstance;
}

// @desc    Close Socket.IO connections and clear in-memory presence map during shutdown
// @layer   Socket Lifecycle
// @access  Internal
// Ye function socket module ke 'closeSocket' operation se related hai — server shutdown ke dauran Socket.IO connections gracefully close karta hai.
export async function closeSocket() {
  if (!ioInstance) return;
  const activeIo = ioInstance;
  ioInstance = null;
  onlineUsers.clear();
  await new Promise((resolve) => {
    activeIo.close(() => resolve());
  });
}
