import { Category } from '../models/Category.js';
import { PromotionPlan, PROMOTION_PLAN_KEYS } from '../models/PromotionPlan.js';
import { PlatformConfig } from '../models/PlatformConfig.js';
import { CmsContent } from '../models/CmsContent.js';
import { User, USER_ROLES } from '../models/User.js';
import { Vehicle, VEHICLE_TYPES } from '../models/Vehicle.js';
import { DeliveryPricing } from '../models/DeliveryPricing.js';
import { clearFastCache } from '../utils/fastCache.js';

export const DEFAULT_DELIVERY_VEHICLES = [
  {
    type: VEHICLE_TYPES.BICYCLE,
    name: 'Bicycle',
    tagline: 'Nearby lightweight parcels (Eco)',
    description: 'Ideal for short-distance lightweight documents, books, accessories & small packets.',
    imageUrl: '/images/vehicles/bicycle.svg',
    isPrimaryVehicle: true,
    maxWeightKg: 5,
    maxDimensionsCm: { length: 35, width: 30, height: 25 },
    eligibleCategories: ['Mobiles & Tablets', 'Books & Hobbies', 'Fashion', 'Electronics'],
    restrictedCategories: ['Home Appliances', 'Furniture', 'Properties', 'Vehicles'],
    baseFare: 20,
    perKmRate: 5,
    handlingCharge: 0,
    waitingChargePerMin: 1,
    taxRate: 0.05,
    avgSpeedKmH: 15,
    baseEtaMins: 18,
    maxDistanceKm: 10,
    supportedCities: [],
    isActive: true,
    sortOrder: 1,
  },
  {
    type: VEHICLE_TYPES.BIKE,
    name: 'Bike',
    tagline: 'Small parcels & fast city drops',
    description: 'Ideal for small parcels, mobiles, headphones, cameras, shoes & compact items.',
    imageUrl: '/images/vehicles/two-wheeler.svg',
    isPrimaryVehicle: true,
    maxWeightKg: 15,
    maxDimensionsCm: { length: 48, width: 38, height: 35 },
    eligibleCategories: [
      'Mobiles & Tablets',
      'Electronics',
      'Computers & Laptops',
      'Fashion',
      'Books & Hobbies',
      'Sports Equipment',
    ],
    restrictedCategories: ['Furniture', 'Properties', 'Vehicles'],
    baseFare: 30,
    perKmRate: 8,
    handlingCharge: 0,
    waitingChargePerMin: 2,
    taxRate: 0.05,
    avgSpeedKmH: 32,
    baseEtaMins: 15,
    maxDistanceKm: 40,
    supportedCities: [],
    isActive: true,
    sortOrder: 2,
  },
  {
    type: VEHICLE_TYPES.SCOOTER,
    name: 'Scooter',
    tagline: 'Small and medium boxed items',
    description: 'Flat floorboard capacity ideal for laptops, packaged electronics, medium cartons & decor.',
    imageUrl: '/images/vehicles/scooter.svg',
    isPrimaryVehicle: true,
    maxWeightKg: 28,
    maxDimensionsCm: { length: 62, width: 45, height: 48 },
    eligibleCategories: [
      'Mobiles & Tablets',
      'Electronics',
      'Computers & Laptops',
      'Fashion',
      'Books & Hobbies',
      'Sports Equipment',
    ],
    restrictedCategories: ['Furniture', 'Properties', 'Vehicles'],
    baseFare: 38,
    perKmRate: 10,
    handlingCharge: 10,
    waitingChargePerMin: 2,
    taxRate: 0.05,
    avgSpeedKmH: 28,
    baseEtaMins: 16,
    maxDistanceKm: 45,
    supportedCities: [],
    isActive: true,
    sortOrder: 3,
  },
  {
    type: VEHICLE_TYPES.E_RICKSHAW,
    name: 'E-Rickshaw',
    tagline: 'Medium-sized items & boxed appliances',
    description: 'Spacious enclosed carrier ideal for monitors, chairs, mixers, microwaves & medium cargo.',
    imageUrl: '/images/vehicles/three-wheeler.svg',
    isPrimaryVehicle: true,
    maxWeightKg: 140,
    maxDimensionsCm: { length: 135, width: 100, height: 110 },
    eligibleCategories: [
      'Mobiles & Tablets',
      'Electronics',
      'Computers & Laptops',
      'Home Appliances',
      'Furniture',
      'Fashion',
      'Books & Hobbies',
      'Sports Equipment',
    ],
    restrictedCategories: ['Properties', 'Vehicles'],
    baseFare: 60,
    perKmRate: 15,
    handlingCharge: 25,
    waitingChargePerMin: 3,
    taxRate: 0.05,
    avgSpeedKmH: 22,
    baseEtaMins: 22,
    maxDistanceKm: 65,
    supportedCities: [],
    isActive: true,
    sortOrder: 4,
  },
  {
    type: VEHICLE_TYPES.MINI_TRUCK,
    name: 'Mini Truck',
    tagline: 'Furniture and heavy products',
    description: 'Covered mini pickup truck built for sofas, refrigerators, washing machines & bulky cargo.',
    imageUrl: '/images/vehicles/mini-pickup.svg',
    isPrimaryVehicle: true,
    maxWeightKg: 900,
    maxDimensionsCm: { length: 240, width: 150, height: 155 },
    eligibleCategories: ['Furniture', 'Home Appliances', 'Electronics', 'Computers & Laptops', 'Sports Equipment'],
    restrictedCategories: ['Properties'],
    baseFare: 160,
    perKmRate: 26,
    handlingCharge: 60,
    waitingChargePerMin: 5,
    taxRate: 0.05,
    avgSpeedKmH: 22,
    baseEtaMins: 30,
    maxDistanceKm: 150,
    supportedCities: [],
    isActive: true,
    sortOrder: 5,
  },
  {
    type: VEHICLE_TYPES.TWO_WHEELER,
    name: 'Two-Wheeler',
    tagline: 'Fast city parcel & gadget delivery',
    description: 'Ideal for small parcels, mobiles, accessories, books & lightweight packages.',
    imageUrl: '/images/vehicles/two-wheeler.svg',
    isPrimaryVehicle: false,
    maxWeightKg: 15,
    maxDimensionsCm: { length: 45, width: 35, height: 35 },
    eligibleCategories: [
      'Mobiles & Tablets',
      'Electronics',
      'Computers & Laptops',
      'Fashion',
      'Books & Hobbies',
      'Sports Equipment',
    ],
    restrictedCategories: ['Furniture', 'Properties', 'Vehicles'],
    baseFare: 30,
    perKmRate: 8,
    handlingCharge: 0,
    waitingChargePerMin: 2,
    taxRate: 0.05,
    avgSpeedKmH: 30,
    baseEtaMins: 15,
    maxDistanceKm: 40,
    supportedCities: [],
    isActive: true,
    sortOrder: 6,
  },
  {
    type: VEHICLE_TYPES.THREE_WHEELER,
    name: 'Three-Wheeler / Auto',
    tagline: 'Medium appliances & boxed goods',
    description: 'Ideal for medium-sized appliances, monitors, chairs, and medium parcels.',
    imageUrl: '/images/vehicles/three-wheeler.svg',
    isPrimaryVehicle: false,
    maxWeightKg: 120,
    maxDimensionsCm: { length: 130, width: 100, height: 110 },
    eligibleCategories: [
      'Mobiles & Tablets',
      'Electronics',
      'Computers & Laptops',
      'Home Appliances',
      'Furniture',
      'Fashion',
      'Books & Hobbies',
      'Sports Equipment',
    ],
    restrictedCategories: ['Properties', 'Vehicles'],
    baseFare: 60,
    perKmRate: 15,
    handlingCharge: 25,
    waitingChargePerMin: 3,
    taxRate: 0.05,
    avgSpeedKmH: 25,
    baseEtaMins: 20,
    maxDistanceKm: 75,
    supportedCities: [],
    isActive: true,
    sortOrder: 7,
  },
  {
    type: VEHICLE_TYPES.MINI_PICKUP,
    name: 'Mini Pickup / Loading Vehicle',
    tagline: 'Refrigerators, washers & home furniture',
    description: 'Suitable for furniture, refrigerators, washing machines, and larger household goods.',
    imageUrl: '/images/vehicles/mini-pickup.svg',
    isPrimaryVehicle: false,
    maxWeightKg: 600,
    maxDimensionsCm: { length: 220, width: 145, height: 150 },
    eligibleCategories: ['Furniture', 'Home Appliances', 'Electronics', 'Computers & Laptops', 'Sports Equipment'],
    restrictedCategories: ['Properties'],
    baseFare: 150,
    perKmRate: 25,
    handlingCharge: 60,
    waitingChargePerMin: 5,
    taxRate: 0.05,
    avgSpeedKmH: 22,
    baseEtaMins: 30,
    maxDistanceKm: 120,
    supportedCities: [],
    isActive: true,
    sortOrder: 8,
  },
  {
    type: VEHICLE_TYPES.LARGE_TRANSPORT,
    name: 'Large Transport Vehicle',
    tagline: 'Heavy furniture & bulk freight transport',
    description: 'Built for heavy furniture sets, bulk appliances & large equipment in supported metro zones.',
    imageUrl: '/images/vehicles/large-transport.svg',
    isPrimaryVehicle: false,
    maxWeightKg: 1800,
    maxDimensionsCm: { length: 340, width: 190, height: 195 },
    eligibleCategories: ['Furniture', 'Home Appliances', 'Vehicles', 'Sports Equipment'],
    restrictedCategories: [],
    baseFare: 300,
    perKmRate: 40,
    handlingCharge: 120,
    waitingChargePerMin: 8,
    taxRate: 0.05,
    avgSpeedKmH: 20,
    baseEtaMins: 40,
    maxDistanceKm: 150,
    supportedCities: ['Indore', 'Bhopal', 'Mumbai', 'Delhi', 'New Delhi', 'Bengaluru', 'Pune', 'Hyderabad', 'Jaipur', 'Ahmedabad'],
    isActive: true,
    sortOrder: 9,
  },
  {
    type: VEHICLE_TYPES.CAR,
    name: 'Car / Hatchback Delivery',
    tagline: 'Protected cabin transport for electronics, boxes & fragile items',
    description:
      'Enclosed 4-wheeler delivery ideal for laptops, desktops, boxed appliances, musical instruments, and rain-safe city transport.',
    imageUrl: '/images/vehicles/car.svg',
    isPrimaryVehicle: true,
    suitableFor: ['Electronics', 'Laptops', 'Fragile boxes', 'Audio gear', 'Medium parcels'],
    sampleItems: ['Monitor & PC Tower', 'Microwave Oven', 'Boxed Printer'],
    maxWeightKg: 120,
    maxDimensionsCm: { length: 130, width: 95, height: 80 },
    maxDistanceKm: 45,
    baseFare: 90,
    perKmRate: 18,
    handlingFee: 25,
    taxRatePercent: 5,
    serviceSpeedLabel: '45 - 75 mins city drop',
    supportedCities: ['Indore', 'Bhopal', 'Mumbai', 'Delhi', 'New Delhi', 'Bengaluru', 'Pune', 'Hyderabad', 'Jaipur', 'Ahmedabad'],
    isActive: true,
    sortOrder: 10,
  },
  {
    type: VEHICLE_TYPES.PICKUP,
    name: 'Pickup Loader',
    tagline: 'Open-bed utility pickup for home appliances & bulky goods',
    description:
      'Heavy-duty utility pickup truck built for washing machines, refrigerators, wardrobes, scooters, and bulk marketplace orders.',
    imageUrl: '/images/vehicles/mini-pickup.svg',
    isPrimaryVehicle: true,
    suitableFor: ['Appliances', 'Washing Machines', 'Refrigerators', 'Medium Furniture'],
    sampleItems: ['Double-Door Fridge', 'Workstation Desk', 'Sofa Loveseat'],
    maxWeightKg: 650,
    maxDimensionsCm: { length: 225, width: 145, height: 150 },
    maxDistanceKm: 65,
    baseFare: 150,
    perKmRate: 25,
    handlingFee: 45,
    taxRatePercent: 5,
    serviceSpeedLabel: '90 - 150 mins scheduled',
    supportedCities: ['Indore', 'Bhopal', 'Mumbai', 'Delhi', 'New Delhi', 'Bengaluru', 'Pune', 'Hyderabad', 'Jaipur', 'Ahmedabad'],
    isActive: true,
    sortOrder: 11,
  },
];

export const DEFAULT_CMS_PAGES = [
  {
    slug: 'about',
    title: 'About SWAYYSL',
    summary: 'A curated local marketplace connecting verified neighbourhood buyers and sellers.',
    category: 'PAGE',
    content:
      'SWAYYSL combines OLX-style local classifieds simplicity with verified seller storefronts, offer negotiation, real-time encrypted chat, and strict human + automated moderation.',
  },
  {
    slug: 'safety-guidelines',
    title: 'Trust & Safety Guidelines',
    summary: 'How to trade safely in person and online on SWAYYSL.',
    category: 'POLICY',
    content:
      'Always meet in well-lit public places, inspect products thoroughly before paying, never share UPI PIN or OTP to receive funds, and communicate inside SWAYYSL chat so disputes remain documented.',
  },
  {
    slug: 'buying-guide',
    title: 'Smart Buyer Guide',
    summary: 'Checklist before buying pre-owned phones, vehicles, laptops and furniture.',
    category: 'GUIDE',
    content:
      'Compare multiple listings side by side, check verified transaction badges and seller response rates, inspect IMEI/serial bills for electronics, and submit structured price offers directly through listing pages.',
  },
  {
    slug: 'selling-guide',
    title: 'Seller Success Guide',
    summary: 'Publish high-converting listings with clean photos and complete specs.',
    category: 'GUIDE',
    content:
      'Upload 3+ well-lit photos, complete every category specification to push your quality score above 80%, enable price offers, and verify KYC to earn the Verified Seller badge.',
  },
  {
    slug: 'faq',
    title: 'Frequently Asked Questions',
    summary: 'Answers on buying, offers, seller verification, orders and dispute resolution.',
    category: 'FAQ',
    content:
      'Q: How does offer negotiation work? Buyers submit an offer on negotiable listings; sellers can accept, counter, or reject.\nQ: Who can leave reviews? Only buyers with a verified completed order or accepted offer.\nQ: How are suspicious listings handled? You can report any listing or conversation from the detail page or Trust & Safety Center.',
  },
  {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    summary: 'How SWAYYSL protects buyer addresses, phone numbers and browsing data.',
    category: 'POLICY',
    content:
      'Phone numbers and precise street addresses remain hidden unless explicitly shared by consent or required for an accepted order. Browsing preferences power optional rule-based recommendations and can be disabled anytime in Profile Settings.',
  },
  {
    slug: 'terms',
    title: 'Terms & Conditions',
    summary: 'Marketplace rules, prohibited items policy and fair trading standards.',
    category: 'POLICY',
    content:
      'Counterfeit items, weapons, stolen property, and off-platform phishing links are strictly prohibited and automatically flagged or removed by SWAYYSL Moderation.',
  },
  {
    slug: 'refund-policy',
    title: 'Cancellation & Refund Policy',
    summary: 'Direct meetup expectations and platform-backed refund processing.',
    category: 'POLICY',
    content:
      'Online orders marked PAID through verified checkout can request returns or raise disputes in Buyer Hub. Refunds are processed only after order verification or gateway confirmation.',
  },
  {
    slug: 'contact',
    title: 'Contact SWAYYSL Support',
    summary: 'Reach our support team through tickets or Trust & Safety escalation.',
    category: 'PAGE',
    content:
      'Signed-in customers and sellers can open tracked support tickets and order disputes directly inside Help & Support or Customer Hub. Average support response target: under 24 hours.',
  },
];

export const DEFAULT_CATEGORIES = [
  {
    name: 'Mobiles & Tablets',
    slug: 'mobiles-tablets',
    description: 'Smartphones, iPads, tablets, smartwatches and accessories.',
    icon: 'Smartphone',
    subcategories: ['Smartphones', 'Tablets & iPads', 'Smartwatches', 'Mobile Accessories'],
    specFields: [
      { key: 'ram', label: 'RAM', type: 'select', options: ['2 GB', '4 GB', '6 GB', '8 GB', '12 GB', '16 GB'], required: true },
      { key: 'storage', label: 'Storage', type: 'select', options: ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'], required: true },
      { key: 'batteryCondition', label: 'Battery Condition', type: 'select', options: ['95-100%', '85-94%', '75-84%', 'Below 75%'], required: true },
      { key: 'modelVariant', label: 'Model / Variant', type: 'text', placeholder: 'e.g. iPhone 14 Pro 5G' },
    ],
    sortOrder: 1,
  },
  {
    name: 'Electronics',
    slug: 'electronics',
    description: 'TVs, cameras, audio gear, speakers, gaming consoles and gadgets.',
    icon: 'Tv',
    subcategories: ['Audio & Speakers', 'Cameras & Lenses', 'TVs & Displays', 'Gaming Consoles'],
    specFields: [
      { key: 'powerSpec', label: 'Specifications / Wattage', type: 'text', placeholder: 'e.g. 4K OLED 55-inch / 40W' },
      { key: 'boxIncluded', label: 'Original Box & Bill', type: 'select', options: ['Both Box & Bill', 'Bill Only', 'Box Only', 'Neither'] },
    ],
    sortOrder: 2,
  },
  {
    name: 'Computers & Laptops',
    slug: 'computers-laptops',
    description: 'MacBooks, Windows laptops, desktops, monitors and components.',
    icon: 'Laptop',
    subcategories: ['Laptops', 'Desktops & Workstations', 'Monitors', 'PC Components'],
    specFields: [
      { key: 'processor', label: 'Processor', type: 'text', placeholder: 'e.g. Intel Core i7 13th Gen / Apple M2' },
      { key: 'ram', label: 'RAM', type: 'select', options: ['8 GB', '16 GB', '32 GB', '64 GB'] },
      { key: 'storage', label: 'Storage', type: 'select', options: ['256 GB SSD', '512 GB SSD', '1 TB SSD', '2 TB SSD'] },
    ],
    sortOrder: 3,
  },
  {
    name: 'Vehicles',
    slug: 'vehicles',
    description: 'Verified pre-owned cars, motorcycles, scooters and EVs.',
    icon: 'Car',
    subcategories: ['Cars', 'Bikes & Motorcycles', 'Scooters', 'Electric Vehicles'],
    specFields: [
      { key: 'year', label: 'Registration Year', type: 'number', placeholder: 'e.g. 2022', required: true },
      { key: 'fuel', label: 'Fuel Type', type: 'select', options: ['Petrol', 'Diesel', 'CNG', 'Electric', 'Hybrid'] },
      { key: 'transmission', label: 'Transmission', type: 'select', options: ['Manual', 'Automatic'] },
      { key: 'kmDriven', label: 'Kilometres Driven', type: 'number', placeholder: 'e.g. 28500', required: true },
      { key: 'engineCapacity', label: 'Engine Capacity (Bikes/Cars)', type: 'text', placeholder: 'e.g. 349 cc or 1498 cc' },
    ],
    sortOrder: 4,
  },
  {
    name: 'Furniture',
    slug: 'furniture',
    description: 'Sofas, beds, dining tables, desks and designer decor.',
    icon: 'Sofa',
    subcategories: ['Sofas & Seating', 'Beds & Wardrobes', 'Office Desks & Chairs', 'Tables & Decor'],
    specFields: [
      { key: 'furnitureType', label: 'Furniture Type', type: 'text', placeholder: 'e.g. 3-Seater Lounge Sofa', required: true },
      { key: 'material', label: 'Material', type: 'select', options: ['Solid Wood', 'Engineered Wood', 'Metal & Glass', 'Fabric / Boucle', 'Leatherette'], required: true },
      { key: 'dimensions', label: 'Dimensions (L x W x H)', type: 'text', placeholder: 'e.g. 210 x 90 x 78 cm' },
    ],
    sortOrder: 5,
  },
  {
    name: 'Home Appliances',
    slug: 'home-appliances',
    description: 'Refrigerators, washing machines, ACs, microwaves and kitchen tech.',
    icon: 'Refrigerator',
    subcategories: ['Air Conditioners', 'Refrigerators', 'Washing Machines', 'Kitchen Appliances'],
    specFields: [
      { key: 'capacity', label: 'Capacity / Tonnage', type: 'text', placeholder: 'e.g. 1.5 Ton / 7 Kg / 260 L' },
      { key: 'energyRating', label: 'Energy Rating', type: 'select', options: ['5 Star', '4 Star', '3 Star', '2 Star'] },
    ],
    sortOrder: 6,
  },
  {
    name: 'Fashion',
    slug: 'fashion',
    description: 'Streetwear, ethnic wear, sneakers, watches and handbags.',
    icon: 'Sparkles',
    subcategories: ['Men Wear', 'Women Wear', 'Sneakers & Footwear', 'Watches & Bags'],
    specFields: [
      { key: 'size', label: 'Size', type: 'text', placeholder: 'e.g. M / L / UK 9' },
      { key: 'fabric', label: 'Material / Fabric', type: 'text', placeholder: 'e.g. 100% Cotton / Genuine Leather' },
    ],
    sortOrder: 7,
  },
  {
    name: 'Properties',
    slug: 'properties',
    description: 'Apartments, independent houses, offices and rental spaces.',
    icon: 'Building2',
    subcategories: ['Apartments for Sale', 'Apartments for Rent', 'Commercial Offices', 'Plots & Land'],
    specFields: [
      { key: 'propertyType', label: 'Property Type', type: 'select', options: ['Apartment', 'Independent House', 'Villa', 'Commercial Space', 'Plot'], required: true },
      { key: 'bedrooms', label: 'Bedrooms (BHK)', type: 'select', options: ['1 BHK', '2 BHK', '3 BHK', '4+ BHK', 'Studio', 'Commercial'] },
      { key: 'bathrooms', label: 'Bathrooms', type: 'number', placeholder: 'e.g. 2' },
      { key: 'furnishing', label: 'Furnishing', type: 'select', options: ['Fully Furnished', 'Semi-Furnished', 'Unfurnished'] },
      { key: 'areaSqft', label: 'Super Built-up Area (sq.ft)', type: 'number', placeholder: 'e.g. 1450', required: true },
    ],
    sortOrder: 8,
  },
  {
    name: 'Books & Hobbies',
    slug: 'books-hobbies',
    description: 'Academic books, novels, musical instruments and collectibles.',
    icon: 'BookOpen',
    subcategories: ['Textbooks & Exam Prep', 'Fiction & Non-Fiction', 'Musical Instruments', 'Art & Collectibles'],
    specFields: [
      { key: 'editionOrAuthor', label: 'Author / Edition', type: 'text', placeholder: 'e.g. 2025 Edition' },
    ],
    sortOrder: 9,
  },
  {
    name: 'Sports Equipment',
    slug: 'sports-equipment',
    description: 'Bicycles, gym weights, cricket kits, badminton and outdoor gear.',
    icon: 'Dumbbell',
    subcategories: ['Fitness & Gym', 'Bicycles', 'Cricket & Badminton', 'Camping & Trekking'],
    specFields: [
      { key: 'weightOrSize', label: 'Size / Weight Spec', type: 'text', placeholder: 'e.g. 27.5 inch frame / 20 kg set' },
    ],
    sortOrder: 10,
  },
  {
    name: 'Jobs',
    slug: 'jobs',
    description: 'Full-time, part-time, freelance and local hiring opportunities.',
    icon: 'Briefcase',
    subcategories: ['Tech & Design', 'Sales & Marketing', 'Operations & Delivery', 'Part-Time & Internships'],
    specFields: [
      { key: 'workMode', label: 'Work Mode', type: 'select', options: ['On-site', 'Hybrid', 'Remote'] },
      { key: 'experience', label: 'Experience Required', type: 'text', placeholder: 'e.g. 1-3 years' },
    ],
    sortOrder: 11,
  },
  {
    name: 'Services',
    slug: 'services',
    description: 'Repairs, home tutoring, photography, shifting and tech support.',
    icon: 'Wrench',
    subcategories: ['Appliance & Electronics Repair', 'Home Relocation', 'Photography & Design', 'Education & Coaching'],
    specFields: [
      { key: 'serviceCoverage', label: 'Service Area / Availability', type: 'text', placeholder: 'e.g. Indore Metro · Mon-Sat' },
    ],
    sortOrder: 12,
  },
  {
    name: 'Pets',
    slug: 'pets',
    description: 'Ethical pet adoption, pet accessories and pet care listings.',
    icon: 'PawPrint',
    subcategories: ['Adoption (Policy Compliant)', 'Pet Food & Supplies', 'Beds, Cages & Carriers'],
    policyNote:
      'Subject to SWAYYSL Animal Welfare Policy & Prevention of Cruelty to Animals rules: only lawful adoption listings and pet supplies are permitted; banned/wild species are strictly prohibited.',
    specFields: [
      { key: 'petCategory', label: 'Adoption / Accessory Type', type: 'text', placeholder: 'e.g. Vaccinated Pup Adoption / Pet Carrier' },
      { key: 'vaccinationStatus', label: 'Vaccination / Compliance Note', type: 'text', placeholder: 'e.g. Vet verified & vaccinated' },
    ],
    sortOrder: 13,
  },
];

export const DEFAULT_PROMOTION_PLANS = [
  {
    key: PROMOTION_PLAN_KEYS.FEATURED_LISTING,
    title: 'Featured Listing',
    tagline: 'Highlighted card with Featured badge across category pages.',
    durationDays: 7,
    price: 199,
    boostScore: 30,
    badgeLabel: 'Featured',
    benefits: ['Featured badge on listing card', 'Up to 3x higher buyer views', 'Priority rotation in category feeds'],
    sortOrder: 1,
  },
  {
    key: PROMOTION_PLAN_KEYS.TOP_OF_SEARCH,
    title: 'Top of Search',
    tagline: 'Pin your ad at the top when buyers search matching keywords.',
    durationDays: 10,
    price: 349,
    boostScore: 55,
    badgeLabel: 'Top Search',
    benefits: ['Top slots in keyword & city searches', 'Smart match boost for buyer queries', 'Up to 5x faster enquiries'],
    sortOrder: 2,
  },
  {
    key: PROMOTION_PLAN_KEYS.URGENT_TAG,
    title: 'Urgent Tag',
    tagline: 'Draw immediate buyer attention for quick local closure.',
    durationDays: 5,
    price: 149,
    boostScore: 20,
    badgeLabel: 'Urgent',
    benefits: ['High-contrast Urgent ribbon on card', 'Ideal for quick relocations & flash deals', 'Instant activation'],
    sortOrder: 3,
  },
  {
    key: PROMOTION_PLAN_KEYS.HOMEPAGE_SPOTLIGHT,
    title: 'Homepage Spotlight',
    tagline: 'Showcase your listing directly on SWAYYSL Homepage feed.',
    durationDays: 14,
    price: 599,
    boostScore: 80,
    badgeLabel: 'Spotlight',
    benefits: ['Homepage showcase visibility', 'Maximum buyer reach in your city', 'Featured + Top Search boost included'],
    sortOrder: 4,
  },
  {
    key: PROMOTION_PLAN_KEYS.PREMIUM_VISIBILITY,
    title: 'Premium Visibility Pack',
    tagline: 'Full-stack growth boost combining Spotlight, Urgent & Top Search.',
    durationDays: 30,
    price: 999,
    boostScore: 100,
    badgeLabel: 'Premium Boost',
    benefits: ['30-day maximum boost score', 'Homepage Spotlight + Top of Search + Urgent badge', 'Priority seller support'],
    sortOrder: 5,
  },
];

let seededOnce = false;

// @desc    Idempotently seed default categories, promotion plans, global config, CMS pages, and bootstrap Super Admin
// @layer   Seed Helper
// @access  Internal
// Ye function seedDefaults module ke 'ensureDefaultCatalog' operation se related hai — startup par missing default categories, plans, CMS pages aur Super Admin ensure karta hai.
export async function ensureDefaultCatalog(force = false) {
  if (seededOnce && !force) return;

  if (!force) {
    const [catCount, planCount, cfgCount, cmsCount, vehicleCount, dpCount] = await Promise.all([
      Category.estimatedDocumentCount(),
      PromotionPlan.estimatedDocumentCount(),
      PlatformConfig.estimatedDocumentCount(),
      CmsContent.estimatedDocumentCount(),
      Vehicle.estimatedDocumentCount(),
      DeliveryPricing.estimatedDocumentCount(),
    ]);
    if (
      catCount >= DEFAULT_CATEGORIES.length &&
      planCount >= DEFAULT_PROMOTION_PLANS.length &&
      cfgCount >= 1 &&
      cmsCount >= DEFAULT_CMS_PAGES.length &&
      vehicleCount >= DEFAULT_DELIVERY_VEHICLES.length &&
      dpCount >= 1
    ) {
      await ensureBootstrapSuperAdmin();
      seededOnce = true;
      return;
    }
  }

  await Promise.all([
    ...DEFAULT_CATEGORIES.map((cat) =>
      Category.updateOne({ slug: cat.slug }, { $setOnInsert: cat }, { upsert: true })
    ),
    ...DEFAULT_PROMOTION_PLANS.map((plan) =>
      PromotionPlan.updateOne({ key: plan.key }, { $setOnInsert: plan }, { upsert: true })
    ),
    ...DEFAULT_DELIVERY_VEHICLES.map((vehicle) =>
      Vehicle.updateOne({ type: vehicle.type }, { $setOnInsert: vehicle }, { upsert: true })
    ),
    DeliveryPricing.updateOne(
      { key: 'GLOBAL' },
      { $setOnInsert: { key: 'GLOBAL' } },
      { upsert: true }
    ),
    PlatformConfig.updateOne(
      { key: 'GLOBAL' },
      { $setOnInsert: { key: 'GLOBAL' } },
      { upsert: true }
    ),
    ...DEFAULT_CMS_PAGES.map((page) =>
      CmsContent.updateOne(
        { slug: page.slug },
        { $setOnInsert: { ...page, status: 'PUBLISHED' } },
        { upsert: true }
      )
    ),
  ]);
  await ensureBootstrapSuperAdmin();
  seededOnce = true;
}

// @desc    Create or elevate the configured bootstrap SUPER_ADMIN account when env credentials exist
// @layer   Seed Helper
// @access  Internal
// Ye function seedDefaults module ke 'ensureBootstrapSuperAdmin' operation se related hai — BOOTSTRAP_SUPER_ADMIN_* env vars se initial Super Admin ensure karta hai.
export async function ensureBootstrapSuperAdmin() {
  const email = String(process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL || '')
    .trim()
    .toLowerCase();
  const password = String(process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD || '').trim();
  if (!email || !password) return null;

  const existing = await User.findOne({ email });
  if (existing) {
    if (!existing.hasRole(USER_ROLES.SUPER_ADMIN)) {
      existing.roles = [...new Set([...existing.getEffectiveRoles(), USER_ROLES.SUPER_ADMIN])];
      existing.isActive = true;
      existing.isVerified = true;
      await existing.save({ validateBeforeSave: false });
    }
    return existing;
  }

  return User.create({
    name: process.env.BOOTSTRAP_SUPER_ADMIN_NAME || 'SWAYYSL Super Admin',
    email,
    password,
    roles: [USER_ROLES.SUPER_ADMIN],
    isVerified: true,
    isActive: true,
  });
}

// @desc    Reset in-process catalog seed memoization and clear fast public cache (used in tests)
// @layer   Seed Helper
// @access  Internal
// Ye helper seededOnce flag reset aur RAM fast-cache flush karta hai.
export function resetSeedCache() {
  seededOnce = false;
  clearFastCache();
}
