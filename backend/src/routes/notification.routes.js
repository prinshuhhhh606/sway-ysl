import { Router } from 'express';
import { Notification } from '../models/Notification.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';

const router = Router();
router.use(authenticate);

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

router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    );
    if (!notification) throw new ApiError(404, 'Notification not found');
    res.status(200).json(new ApiResponse(200, { notification }, 'Notification marked as read'));
  })
);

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

router.delete(
  '/',
  asyncHandler(async (req, res) => {
    await Notification.deleteMany({ userId: req.user._id, isRead: true });
    res.status(200).json(new ApiResponse(200, { cleared: true }, 'Read notifications cleared'));
  })
);

export default router;
