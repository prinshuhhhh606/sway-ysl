import { z } from 'zod';
import { SELLER_BUSINESS_TYPES } from '../models/Seller.js';
import { APPLICATION_SELLER_TYPES } from '../models/SellerApplication.js';

// @desc    Reusable Zod sub-schema for seller business postal address fields
// @layer   Validator Helper
// @access  Internal
// Ye sub-schema seller business address ke line1, city, state aur pincode validate karta hai.
const businessAddressInputSchema = z
  .object({
    line1: z.string().trim().max(240).optional().default(''),
    city: z.string().trim().max(80).optional().default(''),
    state: z.string().trim().max(80).optional().default(''),
    pincode: z.string().trim().max(12).optional().default(''),
    country: z.string().trim().max(60).optional().default('India'),
  })
  .optional();

// @desc    Shared strong password rule requiring 6+ chars with uppercase, lowercase, and numeric digit
// @layer   Validator Helper
// @access  Internal
// Ye rule seller account signup aur password change ke strong password requirements enforce karta hai.
const passwordRule = z
  .string()
  .min(6, 'Password must be at least 6 characters')
  .max(100)
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a number');

// @desc    Validation schema for full standalone seller registration with T&C acceptance
// @layer   Validator Schema
// @access  Public
// Ye schema naye seller registration ke personal, business, address (6-digit PIN), password match aur T&C acceptance validate karta hai.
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
      storeName: z.string().trim().max(120).optional().default(''),
      businessName: z.string().trim().max(120).optional().default(''),
      businessEmail: z.string().trim().email('Valid business email required').toLowerCase().optional().or(z.literal('')),
      businessPhone: z.string().trim().max(20).optional().default(''),
      businessType: z.enum(Object.values(SELLER_BUSINESS_TYPES)).optional().default(SELLER_BUSINESS_TYPES.INDIVIDUAL),
      businessAddress: businessAddressInputSchema,
      profileImage: z.string().trim().max(500).optional().default(''),
      acceptTerms: z.literal(true, {
        // @desc    Return clear message when seller skips Terms & Conditions checkbox
        // @layer   Validator Callback
        // @access  Internal
        // Ye callback Terms & Conditions accept na karne par exact error message deta hai.
        errorMap: () => ({ message: 'You must accept the Terms and Conditions' }),
      }),
    })
    .refine((data) => data.password === data.confirmPassword, {
      message: 'Passwords do not match',
      path: ['confirmPassword'],
    }),
});

// @desc    Validation schema for seller credential sign-in with optional TOTP 2FA code
// @layer   Validator Schema
// @access  Public
// Ye schema seller login identifier, password, rememberMe aur optional 2FA totpCode validate karta hai.
export const sellerLoginSchema = z.object({
  body: z.object({
    identifier: z.string().trim().min(3, 'Email or mobile number is required'),
    password: z.string().min(1, 'Password is required'),
    rememberMe: z.boolean().optional().default(false),
    totpCode: z.string().trim().max(10).optional(),
  }),
});

// @desc    Validation schema for verifying 6-digit email OTP code
// @layer   Validator Schema
// @access  Public
// Ye schema email verification OTP ke email aur 6-digit numeric OTP validate karta hai.
export const verifyEmailOtpSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Valid email is required').toLowerCase(),
    otp: z.string().trim().regex(/^[0-9]{6}$/, 'Enter the 6-digit OTP'),
  }),
});

// @desc    Validation schema for resending email verification OTP
// @layer   Validator Schema
// @access  Public
// Ye schema email OTP resend request ke valid email address ko check karta hai.
export const resendEmailOtpSchema = z.object({
  body: z.object({
    email: z.string().trim().email('Valid email is required').toLowerCase(),
  }),
});

// @desc    Validation schema for verifying 6-digit phone SMS OTP
// @layer   Validator Schema
// @access  Private (Seller)
// Ye schema seller phone number aur 6-digit SMS OTP code validate karta hai.
export const verifyPhoneOtpSchema = z.object({
  body: z.object({
    phone: z.string().trim().min(10).max(15),
    otp: z.string().trim().regex(/^[0-9]{6}$/, 'Enter the 6-digit OTP'),
  }),
});

// @desc    Validation schema for updating seller business profile, GSTIN, bank/UPI details & notification prefs
// @layer   Validator Schema
// @access  Private (Seller)
// Ye schema seller profile edits (GSTIN format, IFSC, UPI ID, privacy settings aur KYC metadata) validate karta hai.
export const updateSellerProfileSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80).optional(),
    storeName: z.string().trim().max(120).optional(),
    businessName: z.string().trim().max(120).optional(),
    businessEmail: z.string().trim().email('Enter valid business email').toLowerCase().optional().or(z.literal('')),
    businessPhone: z.string().trim().max(20).optional(),
    businessType: z.enum(Object.values(SELLER_BUSINESS_TYPES)).optional(),
    businessAddress: businessAddressInputSchema,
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

// @desc    Validation schema for authenticated seller changing password with confirmation check
// @layer   Validator Schema
// @access  Private (Seller)
// Ye schema current password aur new/confirm password match aur complexity validate karta hai.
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

// @desc    Validation schema requiring password confirmation before deactivating/deleting seller profile
// @layer   Validator Schema
// @access  Private (Seller)
// Ye schema seller account deactivation se pehle current password verification validate karta hai.
export const deleteSellerAccountSchema = z.object({
  body: z.object({
    password: z.string().min(1, 'Password is required to delete your account'),
  }),
});

// @desc    Validation schema for existing logged-in customer upgrading to Seller onboarding
// @layer   Validator Schema
// @access  Private (Buyer)
// Ye schema logged-in customer ke seller onboard request (phone, city/state/pincode aur T&C) validate karta hai.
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
    storeName: z.string().trim().max(120).optional().default(''),
    businessName: z.string().trim().max(120).optional().default(''),
    businessEmail: z.string().trim().email('Valid business email required').toLowerCase().optional().or(z.literal('')),
    businessPhone: z.string().trim().max(20).optional().default(''),
    businessType: z.enum(Object.values(SELLER_BUSINESS_TYPES)).optional().default(SELLER_BUSINESS_TYPES.INDIVIDUAL),
    businessAddress: businessAddressInputSchema,
    profileImage: z.string().trim().max(500).optional().default(''),
    acceptTerms: z.literal(true, {
      // @desc    Custom Zod error message when onboarding terms are declined
      // @layer   Validator Callback
      // @access  Internal
      // Ye callback terms accept na hone par descriptive error return karta hai.
      errorMap: () => ({ message: 'You must accept the Terms and Conditions' }),
    }),
  }),
});

// @desc    Validation schema for unified buyer "Become a Seller" KYC application form
// @layer   Validator Schema
// @access  Private (Buyer)
// Ye schema Become a Seller form ke sellerType (Individual/Business), mobile, address/PIN, KYC doc type/number aur T&C validate karta hai.
export const sellerApplicationSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80).optional(),
    name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80).optional(),
    mobile: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit mobile number')
      .optional(),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid 10-digit mobile number')
      .optional(),
    email: z.string().trim().email('Valid email address is required').toLowerCase().optional(),
    businessName: z.string().trim().max(120).optional().default(''),
    storeName: z.string().trim().max(120).optional().default(''),
    sellerType: z
      .preprocess(
        (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
        z.enum(APPLICATION_SELLER_TYPES)
      )
      .optional()
      .default('INDIVIDUAL'),
    address: z
      .union([
        z.string().trim().min(3, 'Street address is required').max(240),
        businessAddressInputSchema,
      ])
      .optional(),
    city: z.string().trim().min(2, 'City is required').max(80),
    state: z.string().trim().min(2, 'State is required').max(80),
    pincode: z
      .string()
      .trim()
      .regex(/^[0-9]{6}$/, 'Enter a valid 6-digit PIN code'),
    documentType: z
      .enum(['PAN', 'AADHAAR_MASKED', 'GSTIN', 'PASSPORT', 'DRIVING_LICENSE', 'BUSINESS_LICENSE'])
      .optional()
      .default('PAN'),
    documentNumber: z
      .string()
      .trim()
      .min(4, 'Identity document number must be at least 4 characters')
      .max(24),
    gstNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Enter valid 15-char GSTIN')
      .optional()
      .or(z.literal('')),
    identityNotes: z.string().trim().max(400).optional().default(''),
    acceptTerms: z.preprocess(
      (v) => (v === 'true' || v === true ? true : v),
      z.literal(true, {
        // @desc    Return clear message when Terms & Conditions box is unchecked on Become a Seller
        // @layer   Validator Callback
        // @access  Internal
        // Ye callback Terms & Conditions unchecked hone par clean validation error message deta hai.
        errorMap: () => ({ message: 'You must accept the Terms and Conditions' }),
      })
    ),
  }).refine((d) => Boolean((d.mobile || d.phone || '').trim()), {
    message: 'Mobile number is required',
    path: ['mobile'],
  }),
});
