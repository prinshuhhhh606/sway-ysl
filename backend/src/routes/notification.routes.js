import { Router } from 'express';
import { Notification } from '../models/Notification.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
// @desc    Require authenticated user for all notification endpoints
// @layer   Router Middleware
// @access  Private (Authenticated User)
// Ye middleware notification endpoints par logged-in user verify karta hai.
router.use(authenticate);

// @desc    Fetch paginated in-app notifications and unread badge count for current user
// @route   GET /api/notifications
// @access  Private (Authenticated User)
// Ye route notification module ke 'getNotifications' operation se related hai — user ke alerts filter/paginate karke unread count ke saath deta hai.
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = { userId: req.user._id };
    if (req.query.type && req.query.type !== 'ALL') {
      filter.type = req.query.type;
    }
    if (req.query.category && req.query.category !== 'ALL') {
      filter.category = req.query.category;
    }
    if (req.query.unreadOnly === 'true') {
      filter.isRead = false;
    }

    const pageNum = Math.max(1, Number(req.query.page) || 1);
    const limitNum = Math.min(100, Math.max(1, Number(req.query.limit) || 40));

    const [items, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum),
      Notification.countDocuments(filter),
      Notification.countDocuments({ userId: req.user._id, isRead: false }),
    ]);

    res.status(200).json(
      new ApiResponse(
        200,
        {
          items,
          unreadCount,
          pagination: {
            page: pageNum,
            limit: limitNum,
            total,
            pages: Math.ceil(total / limitNum) || 1,
          },
        },
        'Notifications fetched'
      )
    );
  })
);

// @desc    Mark all unread notifications as read for current user
// @route   PATCH /api/notifications/read-all
// @access  Private (Authenticated User)
// Ye route notification module ke 'markAllRead' operation se related hai — user ki saari unread notifications ek saath read mark karta hai.
router.patch(
  '/read-all',
  asyncHandler(async (req, res) => {
    await Notification.updateMany(
      { userId: req.user._id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.status(200).json(new ApiResponse(200, { unreadCount: 0 }, 'All notifications marked as read'));
  })
);

// @desc    Mark a single notification as read
// @route   PATCH /api/notifications/:id/read
// @access  Private (Notification Owner)
// Ye route notification module ke 'markSingleRead' operation se related hai — ek specific notification ko ownership check ke saath read mark karta hai.
router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: { isRead: true, readAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!notification) throw new ApiError(404, 'Notification not found');
    res.status(200).json(new ApiResponse(200, { notification }, 'Notification marked as read'));
  })
);

// @desc    Delete a single notification belonging to current user
// @route   DELETE /api/notifications/:id
// @access  Private (Notification Owner)
// Ye route notification module ke 'deleteNotification' operation se related hai — single notification record DB se remove karta hai.
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const removed = await Notification.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id,
    });
    if (!removed) throw new ApiError(404, 'Notification not found');
    res.status(200).json(new ApiResponse(200, { deleted: true }, 'Notification deleted'));
  })
);

// @desc    Clear all already-read notifications for current user
// @route   DELETE /api/notifications
// @access  Private (Authenticated User)
// Ye route notification module ke 'clearReadNotifications' operation se related hai — user ke read ho chuke alerts bulk delete karta hai.
router.delete(
  '/',
  asyncHandler(async (req, res) => {
    await Notification.deleteMany({ userId: req.user._id, isRead: true });
    res.status(200).json(new ApiResponse(200, { cleared: true }, 'Read notifications cleared'));
  })
);

export default router;
