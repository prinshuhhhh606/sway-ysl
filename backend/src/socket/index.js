import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { verifyAccessToken } from '../services/token.service.js';
import { User } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { SellerStaff } from '../models/SellerStaff.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';

let ioInstance = null;
const onlineUsers = new Map();

export function isUserOnline(userId) {
  if (!userId) return false;
  const count = onlineUsers.get(userId.toString()) || 0;
  return count > 0;
}

export function getOnlineUserIds() {
  return Array.from(onlineUsers.keys());
}

async function isConversationParticipant(conversationId, userId) {
  if (!conversationId || !userId || !mongoose.Types.ObjectId.isValid(conversationId)) {
    return false;
  }
  const conv = await Conversation.findById(conversationId).select('buyerId sellerId blockedBy');
  if (!conv) return false;
  return conv.buyerId.toString() === userId || conv.sellerId.toString() === userId;
}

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

export function initSocket(server) {
  ioInstance = new Server(server, {
    cors: {
      origin: env.frontendUrl,
      credentials: true,
    },
  });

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
      socket.userId = user._id.toString();
      socket.userRole = user.role;
      return next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const userId = socket.userId;
    socket.join(`user:${userId}`);
    if (['ADMIN', 'SUPER_ADMIN'].includes(socket.userRole)) {
      socket.join('admin:room');
    }

    const prevCount = onlineUsers.get(userId) || 0;
    onlineUsers.set(userId, prevCount + 1);
    Seller.updateOne({ userId }, { $set: { lastSeenAt: new Date() } }).catch(() => {});

    if (prevCount === 0) {
      ioInstance.emit('user:presence', { userId, online: true, lastSeenAt: new Date() });
    }
    socket.emit('presence:sync', { onlineUserIds: getOnlineUserIds() });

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

    socket.on('sellerTenant:leave', (ownerUserId) => {
      if (ownerUserId) {
        socket.leave(`tenant:${ownerUserId.toString()}`);
      }
    });

    socket.on('conversation:join', async (conversationId) => {
      try {
        if (await isConversationParticipant(conversationId, userId)) {
          socket.join(`conv:${conversationId}`);
        }
      } catch (err) {
        logger.warn('Failed conversation join', { error: err.message });
      }
    });

    socket.on('conversation:leave', (conversationId) => {
      if (conversationId) {
        socket.leave(`conv:${conversationId}`);
      }
    });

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

    socket.on('disconnect', () => {
      const lastSeenAt = new Date();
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

export function disconnectUserSockets(userId, reason = 'SESSION_REVOKED') {
  if (!ioInstance || !userId) return;
  const uid = userId.toString();
  ioInstance.to(`user:${uid}`).emit('session:revoked', { reason });
  ioInstance.in(`user:${uid}`).disconnectSockets(true);
  onlineUsers.delete(uid);
}

export function emitToUser(userId, event, payload) {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId.toString()}`).emit(event, payload);
}

export function emitToSellerTenant(tenantId, event, payload) {
  if (!ioInstance || !tenantId) return;
  ioInstance.to(`tenant:${tenantId.toString()}`).emit(event, payload);
}

export function emitToConversation(conversationId, event, payload) {
  if (!ioInstance || !conversationId) return;
  ioInstance.to(`conv:${conversationId.toString()}`).emit(event, payload);
}

export function emitAdminEvent(type, payload = {}) {
  if (!ioInstance) return;
  ioInstance.to('admin:room').emit('admin:event', {
    type,
    payload,
    timestamp: new Date().toISOString(),
  });
}

export function getIO() {
  return ioInstance;
}
