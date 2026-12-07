import { z } from 'zod';

const passwordRule = z
  .string()
  .min(6, 'Password must be at least 6 characters')
  .max(100)
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number');

export const sellerRegisterSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
      email: z.string().trim().email('Valid email address is required').toLowerCase(),
      phone: z
        .string()
        .trim()
        .regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit mobile number'),
      password: passwordRule,
      confirmPassword: z.string().min(1, 'Please confirm your password'),
      city: z.string().trim().min(2, 'City is required').max(80),
      state: z.string().trim().min(2, 'State is required').max(80),
      pincode: z
        .string()
        .trim()
        .regex(/^[0-9]{6}$/, 'Enter a valid 6-digit PIN code'),
      profileImage: z.string().trim().max(500).optional().default(''),
      acceptTerms: z.literal(true, {
        errorMap: () => ({ message: 'You must accept the Terms and Conditions' }),
      }),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    }),
});

export const sellerLoginSchema = z.object({
  body: z.object({
    identifier: z.string().trim().min(3, 'Email or mobile number is required'),
    password: z.string().min(1, 'Password is required'),
    rememberMe: z.boolean().optional().default(false),
    totpCode: z.string().trim().max(10).optional(),
  }),
});

export const verifyEmailOtpSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Valid email is required').toLowerCase(),
    otp: z.string().trim().regex(/^[0-9]{6}$/, 'Enter the 6-digit OTP'),
  }),
});

export const resendEmailOtpSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Valid email is required').toLowerCase(),
  }),
});

export const verifyPhoneOtpSchema = z.object({
  body: z.object({
    phone: z.string().trim().min(10).max(15),
    otp: z.string().trim().regex(/^[0-9]{6}$/, 'Enter the 6-digit OTP'),
  }),
});

export const updateSellerProfileSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80).optional(),
    businessName: z.string().trim().max(120).optional(),
    gstNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Enter valid 15-char GSTIN')
      .optional()
      .or(z.literal('')),
    about: z.string().trim().max(1000).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s]{10,15}$/, 'Invalid mobile number')
      .optional(),
    address: z.string().trim().max(240).optional(),
    city: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
    pincode: z
      .string()
      .trim()
      .regex(/^[0-9]{6}$/, 'Invalid PIN code')
      .optional()
      .or(z.literal('')),
    profileImage: z.string().trim().max(500).optional(),
    bankDetails: z
      .object({
        accountHolderName: z.string().trim().max(100).optional(),
        bankName: z.string().trim().max(100).optional(),
        accountNumber: z.string().trim().max(24).optional(),
        ifscCode: z
          .string()
          .trim()
          .regex(/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/, 'Invalid IFSC code')
          .optional()
          .or(z.literal('')),
        upiId: z
          .string()
          .trim()
          .regex(/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/, 'Invalid UPI ID')
          .optional()
          .or(z.literal('')),
      })
      .optional(),
    emailPreferences: z
      .object({
        enquiries: z.boolean().optional(),
        orderUpdates: z.boolean().optional(),
        listingAlerts: z.boolean().optional(),
        promotions: z.boolean().optional(),
      })
      .optional(),
    notificationPreferences: z
      .object({
        inApp: z.boolean().optional(),
        email: z.boolean().optional(),
        push: z.boolean().optional(),
        soundEnabled: z.boolean().optional(),
      })
      .optional(),
    privacySettings: z
      .object({
        showPhoneToBuyers: z.boolean().optional(),
        showCityOnly: z.boolean().optional(),
        showOnlineStatus: z.boolean().optional(),
      })
      .optional(),
    kycSubmission: z
      .object({
        documentType: z.enum(['PAN', 'AADHAAR_MASKED', 'GSTIN', 'PASSPORT']),
        documentNumber: z.string().trim().min(4).max(24),
      })
      .optional(),
  }),
});

export const changeSellerPasswordSchema = z.object({
  body: z
    .object({
      currentPassword: z.string().min(1, 'Current password is required'),
      newPassword: passwordRule,
      confirmPassword: z.string().min(1),
    })
    .refine((d) => d.newPassword === d.confirmPassword, {
      message: 'New passwords do not match',
      path: ['confirmPassword'],
    }),
});

export const deleteSellerAccountSchema = z.object({
  body: z.object({
    password: z.string().min(1, 'Password is required to delete your account'),
  }),
});

export const onboardSellerSchema = z.object({
  body: z.object({
    phone: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit mobile number'),
    city: z.string().trim().min(2, 'City is required').max(80),
    state: z.string().trim().min(2, 'State is required').max(80),
    pincode: z
      .string()
      .trim()
      .regex(/^[0-9]{6}$/, 'Enter a valid 6-digit PIN code'),
    businessName: z.string().trim().max(120).optional().default(''),
    profileImage: z.string().trim().max(500).optional().default(''),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the Terms and Conditions' }),
    }),
  }),
});
