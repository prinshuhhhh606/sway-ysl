import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

// @desc    Fetch sanitized public user profile document by ID
// @layer   Service
// @access  Private (Authenticated User)
// Ye function user service ke 'getUserProfile' operation se related hai — userId se User record dhoondhkar safe public profile object return karta hai.
export async function getUserProfile(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(404, 'User not found');
  }
  return user.toPublicProfile();
}

// @desc    Update allowlisted user profile fields (name, phone, profileImage, location) and return updated profile
// @layer   Service
// @access  Private (Authenticated User)
// Ye function user service ke 'updateUserProfile' operation se related hai — restricted fields touch kiye bina safe profile fields update karta hai.
export async function updateUserProfile(userId, updates) {
  const allowedFields = {};
  if (updates.name !== undefined) allowedFields.name = updates.name;
  if (updates.phone !== undefined) allowedFields.phone = updates.phone;
  if (updates.profileImage !== undefined) allowedFields.profileImage = updates.profileImage;
  if (updates.location !== undefined) allowedFields.location = updates.location;

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: allowedFields },
    { returnDocument: 'after', runValidators: true }
  );

  if (!user) {
    throw new ApiError(404, 'User not found');
  }
  return user.toPublicProfile();
}
