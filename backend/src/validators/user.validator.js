import { z } from 'zod';

export const updateProfileSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s]{7,15}$/, 'Invalid phone number')
      .optional()
      .or(z.literal('')),
    profileImage: z
      .string()
      .trim()
      .url('Profile image must be a valid URL')
      .refine((url) => url.startsWith('https://'), 'Profile image must use HTTPS')
      .optional()
      .or(z.literal('')),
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
