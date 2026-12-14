import { z } from 'zod';
import {
  INVENTORY_STATUSES,
  LISTING_CONDITIONS,
  PRICE_TYPES,
} from '../models/Listing.js';

// @desc    Sub-schema validating uploaded image objects (URL, cover toggle, order index)
// @layer   Validator Helper
// @access  Internal
// Ye sub-schema product listing images ke url, filename, isCover aur order validate karta hai.
const imageItemSchema = z.object({
  url: z.string().trim().min(1).max(600),
  filename: z.string().trim().max(200).optional().default(''),
  isCover: z.boolean().optional().default(false),
  order: z.number().int().min(0).optional().default(0),
});

// @desc    Validation schema for creating a new product listing (title, price, 6-digit PIN, specs, inventory)
// @layer   Validator Schema
// @access  Private (Approved Seller)
// Ye schema nayi listing post karte waqt title, category, condition, price, location pincode aur specs validate karta hai.
export const createListingSchema = z.object({
  body: z.object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters').max(140),
    brand: z.string().trim().max(80).optional().default(''),
    model: z.string().trim().max(80).optional().default(''),
    category: z.string().trim().min(2, 'Category is required').max(80),
    subcategory: z.string().trim().max(80).optional().default(''),
    description: z.string().trim().min(10, 'Description must be at least 10 characters').max(5000),
    condition: z.enum(LISTING_CONDITIONS).default('Good'),
    ageOfProduct: z.string().trim().max(60).optional().default(''),
    warrantyAvailable: z.boolean().optional().default(false),
    price: z.coerce.number().min(0, 'Price cannot be negative'),
    originalPrice: z.coerce.number().min(0).nullable().optional(),
    negotiable: z.boolean().optional().default(false),
    priceType: z.enum(PRICE_TYPES).optional().default('Fixed'),
    checkoutEnabled: z.boolean().optional().default(true),
    shippingWeightKg: z.coerce.number().min(0).max(10000).nullable().optional(),
    dimensions: z
      .object({
        lengthCm: z.coerce.number().min(0).max(2000).nullable().optional(),
        widthCm: z.coerce.number().min(0).max(2000).nullable().optional(),
        heightCm: z.coerce.number().min(0).max(2000).nullable().optional(),
      })
      .optional(),
    supportedDeliveryMethods: z
      .array(
        z.enum([
          'SWAYYSL_DELIVERY',
          'SELLER_DELIVERY',
          'SELF_PICKUP',
          'MUTUAL_ARRANGEMENT',
        ])
      )
      .min(1)
      .optional(),
    images: z.array(imageItemSchema).max(10, 'Maximum 10 images allowed').optional().default([]),
    videoUrl: z.string().trim().max(600).optional().default(''),
    location: z.object({
      state: z.string().trim().min(2, 'State is required').max(80),
      city: z.string().trim().min(2, 'City is required').max(80),
      area: z.string().trim().max(120).optional().default(''),
      pincode: z
        .string()
        .trim()
        .regex(/^[0-9]{6}$/, 'Enter a valid 6-digit PIN code'),
      lat: z.coerce.number().nullable().optional(),
      lng: z.coerce.number().nullable().optional(),
    }),
    specifications: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional()
      .default({}),
    sku: z.string().trim().max(64).optional().default(''),
    inventoryQuantity: z.coerce.number().int().min(0).max(100000).optional().default(1),
    lowInventoryThreshold: z.coerce.number().int().min(0).max(10000).optional().default(1),
    branchName: z.string().trim().max(80).optional().default('Main Store'),
    scheduledPublishAt: z.string().nullable().optional(),
    seoTitle: z.string().trim().max(160).optional().default(''),
    seoDescription: z.string().trim().max(320).optional().default(''),
    tags: z.array(z.string().trim().max(40)).max(20).optional().default([]),
    action: z.enum(['DRAFT', 'PUBLISH', 'SCHEDULE']).optional().default('PUBLISH'),
  }),
});

// @desc    Validation schema for partially updating an existing product listing
// @layer   Validator Schema
// @access  Private (Approved Seller)
// Ye schema listing edit karte waqt optional product fields, inventory quantity aur changeSummary validate karta hai.
export const updateListingSchema = z.object({
  body: z.object({
    title: z.string().trim().min(3).max(140).optional(),
    brand: z.string().trim().max(80).optional(),
    model: z.string().trim().max(80).optional(),
    category: z.string().trim().min(2).max(80).optional(),
    subcategory: z.string().trim().max(80).optional(),
    description: z.string().trim().min(10).max(5000).optional(),
    condition: z.enum(LISTING_CONDITIONS).optional(),
    ageOfProduct: z.string().trim().max(60).optional(),
    warrantyAvailable: z.boolean().optional(),
    price: z.coerce.number().min(0).optional(),
    originalPrice: z.coerce.number().min(0).nullable().optional(),
    negotiable: z.boolean().optional(),
    priceType: z.enum(PRICE_TYPES).optional(),
    checkoutEnabled: z.boolean().optional(),
    shippingWeightKg: z.coerce.number().min(0).max(10000).nullable().optional(),
    dimensions: z
      .object({
        lengthCm: z.coerce.number().min(0).max(2000).nullable().optional(),
        widthCm: z.coerce.number().min(0).max(2000).nullable().optional(),
        heightCm: z.coerce.number().min(0).max(2000).nullable().optional(),
      })
      .optional(),
    supportedDeliveryMethods: z
      .array(
        z.enum([
          'SWAYYSL_DELIVERY',
          'SELLER_DELIVERY',
          'SELF_PICKUP',
          'MUTUAL_ARRANGEMENT',
        ])
      )
      .min(1)
      .optional(),
    images: z.array(imageItemSchema).max(10).optional(),
    videoUrl: z.string().trim().max(600).optional(),
    location: z
      .object({
        state: z.string().trim().min(2).max(80).optional(),
        city: z.string().trim().min(2).max(80).optional(),
        area: z.string().trim().max(120).optional(),
        pincode: z.string().trim().regex(/^[0-9]{6}$/).optional(),
        lat: z.coerce.number().nullable().optional(),
        lng: z.coerce.number().nullable().optional(),
      })
      .optional(),
    specifications: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional(),
    sku: z.string().trim().max(64).optional(),
    inventoryQuantity: z.coerce.number().int().min(0).max(100000).optional(),
    inventoryStatus: z.enum(Object.values(INVENTORY_STATUSES)).optional(),
    lowInventoryThreshold: z.coerce.number().int().min(0).max(10000).optional(),
    branchName: z.string().trim().max(80).optional(),
    scheduledPublishAt: z.string().nullable().optional(),
    seoTitle: z.string().trim().max(160).optional(),
    seoDescription: z.string().trim().max(320).optional(),
    tags: z.array(z.string().trim().max(40)).max(20).optional(),
    changeSummary: z.string().trim().max(160).optional(),
    action: z.enum(['DRAFT', 'PUBLISH', 'SCHEDULE']).optional(),
  }),
});

// @desc    Validation schema for saving minimal incomplete drafts during auto-save
// @layer   Validator Schema
// @access  Private (Approved Seller)
// Ye schema compose screen ke dauran partial ad draft ko bina strict publish constraints ke save karta hai.
export const autoDraftSchema = z.object({
  body: z.object({
    title: z.string().trim().max(140).optional().default('Untitled Draft'),
    brand: z.string().trim().max(80).optional().default(''),
    model: z.string().trim().max(80).optional().default(''),
    category: z.string().trim().max(80).optional().default('Electronics'),
    subcategory: z.string().trim().max(80).optional().default(''),
    description: z.string().trim().max(5000).optional().default('Draft saved automatically while composing listing.'),
    condition: z.enum(LISTING_CONDITIONS).optional().default('Good'),
    ageOfProduct: z.string().trim().max(60).optional().default(''),
    warrantyAvailable: z.boolean().optional().default(false),
    price: z.coerce.number().min(0).optional().default(0),
    originalPrice: z.coerce.number().min(0).nullable().optional(),
    negotiable: z.boolean().optional().default(false),
    priceType: z.enum(PRICE_TYPES).optional().default('Fixed'),
    checkoutEnabled: z.boolean().optional().default(true),
    shippingWeightKg: z.coerce.number().min(0).max(10000).nullable().optional(),
    dimensions: z
      .object({
        lengthCm: z.coerce.number().min(0).max(2000).nullable().optional(),
        widthCm: z.coerce.number().min(0).max(2000).nullable().optional(),
        heightCm: z.coerce.number().min(0).max(2000).nullable().optional(),
      })
      .optional(),
    supportedDeliveryMethods: z
      .array(
        z.enum([
          'SWAYYSL_DELIVERY',
          'SELLER_DELIVERY',
          'SELF_PICKUP',
          'MUTUAL_ARRANGEMENT',
        ])
      )
      .optional(),
    images: z.array(imageItemSchema).max(10).optional(),
    videoUrl: z.string().trim().max(600).optional(),
    location: z
      .object({
        state: z.string().trim().max(80).optional().default(''),
        city: z.string().trim().max(80).optional().default(''),
        area: z.string().trim().max(120).optional().default(''),
        pincode: z.string().trim().max(12).optional().default(''),
      })
      .optional(),
    specifications: z.record(z.string(), z.unknown()).optional(),
    sku: z.string().trim().max(64).optional(),
    inventoryQuantity: z.coerce.number().int().min(0).optional(),
    lowInventoryThreshold: z.coerce.number().int().min(0).optional(),
    branchName: z.string().trim().max(80).optional(),
    seoTitle: z.string().trim().max(160).optional(),
    seoDescription: z.string().trim().max(320).optional(),
    tags: z.array(z.string().trim().max(40)).max(20).optional(),
  }),
});

// @desc    Validation schema for bulk listing mutations (status, category, price adjustment, inventory, delete)
// @layer   Validator Schema
// @access  Private (Approved Seller)
// Ye schema multiple listings par batch update operation aur price/status parameters validate karta hai.
export const bulkUpdateListingsSchema = z.object({
  body: z.object({
    listingIds: z.array(z.string().trim().min(1)).min(1, 'Select at least one listing').max(200),
    operation: z.enum([
      'STATUS',
      'CATEGORY',
      'PRICE_UPDATE',
      'INVENTORY',
      'DELETE',
      'IMAGES',
    ]),
    statusAction: z.enum(['ACTIVE', 'INACTIVE', 'DRAFT', 'SUBMIT', 'PAUSE']).optional(),
    category: z.string().trim().min(2).max(80).optional(),
    subcategory: z.string().trim().max(80).optional(),
    priceMode: z
      .enum([
        'SET',
        'INCREASE_PERCENT',
        'DECREASE_PERCENT',
        'INCREASE_FLAT',
        'DECREASE_FLAT',
      ])
      .optional(),
    priceValue: z.coerce.number().optional(),
    inventoryQuantity: z.coerce.number().int().min(0).optional(),
    branchName: z.string().trim().max(80).optional(),
    images: z.array(imageItemSchema).max(10).optional(),
  }),
});

// @desc    Validation schema for saving reusable seller listing templates
// @layer   Validator Schema
// @access  Private (Approved Seller)
// Ye schema reusable listing template creation ke name, category aur default specs validate karta hai.
export const createTemplateSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    category: z.string().trim().min(2).max(80),
    subcategory: z.string().trim().max(80).optional().default(''),
    brand: z.string().trim().max(80).optional().default(''),
    condition: z.enum(LISTING_CONDITIONS).optional().default('Good'),
    priceType: z.enum(PRICE_TYPES).optional().default('Negotiable'),
    descriptionTemplate: z.string().trim().max(4000).optional().default(''),
    location: z
      .object({
        state: z.string().trim().max(80).optional().default(''),
        city: z.string().trim().max(80).optional().default(''),
        area: z.string().trim().max(120).optional().default(''),
        pincode: z.string().trim().max(12).optional().default(''),
      })
      .optional(),
    specifications: z.record(z.string(), z.unknown()).optional().default({}),
    tags: z.array(z.string().trim().max(40)).max(20).optional().default([]),
  }),
});

// @desc    Validation schema for seller listing lifecycle status transitions (PAUSE/RESUME/RENEW/SUBMIT/DRAFT)
// @layer   Validator Schema
// @access  Private (Approved Seller)
// Ye schema seller listing status action enum validate karta hai.
export const listingStatusActionSchema = z.object({
  body: z.object({
    action: z.enum(['PAUSE', 'RESUME', 'RENEW', 'SUBMIT', 'DRAFT']),
  }),
});

// @desc    Validation schema for Admin listing moderation decisions
// @layer   Validator Schema
// @access  Private (Admin)
// Ye schema admin moderation decision aur required moderation reason validate karta hai.
export const moderateListingSchema = z.object({
  body: z.object({
    decision: z.enum(['APPROVE', 'REJECT', 'BLOCK', 'SUSPEND', 'REMOVE']),
    rejectionReason: z.string().trim().max(500).optional().default(''),
  }),
});
