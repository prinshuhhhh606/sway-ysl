import { z } from 'zod';
import { USER_ROLES } from '../models/User.js';

// @desc    Validation schema for customer signup enforcing strong password & strict BUYER default role
// @layer   Validator Schema
// @access  Public
// Ye schema registration ke name, email, phone, password complexity aur BUYER default role validate karta hai.
export const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
    email: z.string().trim().email('Valid email is required').toLowerCase(),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s]{7,15}$/, 'Invalid phone number')
      .optional()
      .or(z.literal('')),
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters')
      .max(100)
      .regex(/[A-Z]/, 'Password must include an uppercase letter')
      .regex(/[a-z]/, 'Password must include a lowercase letter')
      .regex(/[0-9]/, 'Password must include a number'),
    role: z.enum([USER_ROLES.BUYER]).optional().default(USER_ROLES.BUYER),
    location: z
      .object({
        city: z.string().trim().max(60).optional(),
        state: z.string().trim().max(60).optional(),
        country: z.string().trim().max(60).optional(),
        pincode: z.string().trim().max(12).optional(),
      })
      .optional(),
  }),
});

// @desc    Validation schema for user credential login
// @layer   Validator Schema
// @access  Public
// Ye schema login ke email format aur non-empty password check karta hai.
export const loginSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Valid email is required').toLowerCase(),
    password: z.string().min(1, 'Password is required'),
  }),
});

// @desc    Validation schema for requesting a password reset link/token
// @layer   Validator Schema
// @access  Public
// Ye schema forgot-password ke liye valid email address check karta hai.
export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Valid email is required').toLowerCase(),
  }),
});

// @desc    Validation schema for resetting password with reset token & complexity rules
// @layer   Validator Schema
// @access  Public
// Ye schema reset token aur naye password ki strength validate karta hai.
export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().min(10, 'Valid reset token is required'),
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters')
      .max(100)
      .regex(/[A-Z]/, 'Password must include an uppercase letter')
      .regex(/[a-z]/, 'Password must include a lowercase letter')
      .regex(/[0-9]/, 'Password must include a number'),
  }),
});

// @desc    Validation schema allowing refresh token from cookie or optional body field
// @layer   Validator Schema
// @access  Public
// Ye schema token refresh request ke optional body.refreshToken string ko validate karta hai.
export const refreshTokenSchema = z.object({
  body: z
    .object({
      refreshToken: z.string().min(1).optional(),
    })
    .optional(),
});

// @desc    Validation schema for switching activeRole between user roles
// @layer   Validator Schema
// @access  Private (Authenticated User)
// Ye schema dashboard switch request mein activeRole valid USER_ROLES enum hone ki jaanch karta hai.
export const switchActiveRoleSchema = z.object({
  body: z.object({
    activeRole: z.enum(Object.values(USER_ROLES), {
      // @desc    Custom Zod error message when an invalid role enum value is supplied
      // @layer   Validator Callback
      // @access  Internal
      // Ye callback unknown role key bhejne par clean error message return karta hai.
      errorMap: () => ({ message: 'Invalid role selected' }),
    }),
  }),
});
