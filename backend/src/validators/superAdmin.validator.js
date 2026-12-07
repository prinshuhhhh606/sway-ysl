import { z } from 'zod';
import { ADMIN_PERMISSIONS } from '../models/AdminRole.js';

const permissionEnum = z.enum(Object.values(ADMIN_PERMISSIONS));

export const createAdminSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email().toLowerCase(),
    phone: z.string().trim().max(15).optional().or(z.literal('')),
    roleTitle: z.string().trim().min(2).max(60).optional().default('Admin'),
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters')
      .max(100)
      .regex(/[A-Z]/, 'Password must include an uppercase letter')
      .regex(/[a-z]/, 'Password must include a lowercase letter')
      .regex(/[0-9]/, 'Password must include a number'),
    permissions: z.array(permissionEnum).min(1, 'Assign at least one permission'),
  }),
});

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
