const { z } = require('zod');

const heroCarouselImageSchema = z.object({
  id: z.string().optional().default(''),
  url: z.string().min(1),
  fileId: z.string().optional().default(''),
});

const heroSchema = z.object({
  // video = runway reel, carousel = auto-sliding stills on the mobile home hero
  mode: z.enum(['video', 'carousel']).optional().default('video'),
  videoUrl: z.string().optional().default(''),
  title: z.string().optional().default(''),
  subtitle: z.string().optional().default(''),
  posterUrl: z.string().optional().default(''),
  logoUrl: z.string().optional().default(''),
  videoFileId: z.string().optional().default(''),
  posterFileId: z.string().optional().default(''),
  logoFileId: z.string().optional().default(''),
  autoPlay: z.boolean().optional().default(true),
  loop: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
  carouselImages: z.array(heroCarouselImageSchema).optional().default([]),
  // How long each carousel slide stays on screen (ms)
  carouselIntervalMs: z.coerce.number().int().min(2000).max(20000).optional().default(4500),
});

const storeSchema = z.object({
  name: z.string().min(1),
  tagline: z.string().optional().default(''),
  addressLine1: z.string().optional().default(''),
  addressLine2: z.string().optional().default(''),
  landmark: z.string().optional().default(''),
  timings: z.string().optional().default(''),
  latitude: z.coerce.number().optional(),
  longitude: z.coerce.number().optional(),
  mapsQuery: z.string().optional().default(''),
});

const supportSchema = z.object({
  channels: z.array(z.object({
    id: z.string().optional(),
    type: z.string().min(1),
    label: z.string().min(1),
    value: z.string().min(1),
    message: z.string().optional().default(''),
    sortOrder: z.coerce.number().int().optional(),
  })),
});

const faqSchema = z.object({
  items: z.array(z.object({
    id: z.string().min(1),
    question: z.string().min(1),
    answer: z.string().min(1),
    sortOrder: z.coerce.number().int().optional(),
  })),
});

const legalSectionSchema = z.object({
  title: z.string(),
  content: z.string(),
  id: z.string().optional(),
});

const tryOnConsentSchema = z.object({
  title: z.string().optional(),
  points: z.array(z.string()).optional(),
  agreeLabel: z.string().optional(),
}).optional();

const legalSchema = z.object({
  title: z.string().min(1).optional(),
  subtitle: z.string().optional(),
  intro: z.string().optional(),
  markdown: z.string().optional().default(''),
  effectiveDate: z.string().optional(),
  contactPhone: z.string().optional(),
  contactNote: z.string().optional(),
  closing: z.string().optional(),
  agreeLine: z.string().optional(),
  tryOnConsent: tryOnConsentSchema,
  sections: z.array(legalSectionSchema).optional().default([]),
  updatedAt: z.string().optional(),
});

module.exports = { heroSchema, storeSchema, supportSchema, faqSchema, legalSchema };
