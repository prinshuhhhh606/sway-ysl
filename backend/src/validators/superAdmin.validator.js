import { z } from 'zod';
import { ADMIN_PERMISSIONS } from '../models/AdminRole.js';

const permissionEnum = z.enum(Object.values(ADMIN_PERMISSIONS));

// @desc    Validation schema for Super Admin creating a permission-scoped Admin account
// @layer   Validator Schema
// @access  Private (Super Admin)
// Ye schema naye Admin ke name, email, roleTitle, password complexity aur kam se kam 1 ADMIN_PERMISSIONS assign validate karta hai.
export const createAdminSchema = z.object({
  body: z.object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters')
      .max(80, 'Name must be at most 80 characters'),
    email: z.string().trim().email('Enter a valid email address').toLowerCase(),
    phone: z.string().trim().max(15).optional().or(z.literal('')),
    roleTitle: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
      z
        .string()
        .trim()
        .min(2, 'Role title must be at least 2 characters')
        .max(60, 'Role title must be at most 60 characters')
        .optional()
        .default('Admin')
    ),
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters')
      .max(100, 'Password must be at most 100 characters')
      .regex(/[A-Z]/, 'Password must include an uppercase letter')
      .regex(/[a-z]/, 'Password must include a lowercase letter')
      .regex(/[0-9]/, 'Password must include a number'),
    permissions: z.array(permissionEnum).min(1, 'Assign at least one permission'),
  }),
});

// @desc    Validation schema for Super Admin modifying an Admin account's permissions or active state
// @layer   Validator Schema
// @access  Private (Super Admin)
// Ye schema adminId param aur updated roleTitle, permissions[] ya isActive toggle validate karta hai.
export const updateAdminAccessSchema = z.object({
  params: z.object({
    adminId: z.string().min(12),
  }),
  body: z.object({
    roleTitle: z.string().trim().min(2).max(60).optional(),
    permissions: z.array(permissionEnum).optional(),
    isActive: z.boolean().optional(),
  }),
});
