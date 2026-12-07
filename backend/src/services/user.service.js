import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

export async function getUserProfile(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found');
  }
  return user.toPublicProfile();
}

export async function updateUserProfile(userId, updates) {
  const allowedFields = {};
  if (updates.name !== undefined) allowedFields.name = updates.name;
  if (updates.phone !== undefined) allowedFields.phone = updates.phone;
  if (updates.profileImage !== undefined) allowedFields.profileImage = updates.profileImage;
  if (updates.location !== undefined) allowedFields.location = updates.location;

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: allowedFields },
    { new: true, runValidators: true }
  );

  if (!user) {
    throw new ApiError(404, 'User not found');
  }
  return user.toPublicProfile();
}
