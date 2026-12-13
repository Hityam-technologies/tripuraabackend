const { z } = require('zod');
const { paginationSchema } = require('./common.schema');

const imageUrlSchema = z.union([
  z.string().trim().min(4),
  z.object({
    url: z.string().trim().min(4),
    key: z.string().optional().default(''),
  }),
]).transform((value) => (typeof value === 'string'
  ? { url: value, key: '' }
  : { url: value.url, key: value.key || '' }));

const optionalImageSchema = z.union([
  z.literal(''),
  z.string().trim().min(4),
  z.object({
    url: z.string().trim().min(4),
    key: z.string().optional().default(''),
  }),
]).transform((value) => {
  if (!value) return { url: '', key: '' };
  return typeof value === 'string'
    ? { url: value, key: '' }
    : { url: value.url, key: value.key || '' };
});

/** Plain object schema — safe for `.partial()` under Zod v4. */
const bangleWriteBaseSchema = z.object({
  title: z.string().trim().min(2),
  brand: z.string().trim().min(1).optional(),
  slug: z.string().trim().min(2).optional(),
  category: z.string().trim().min(1).optional(),
  motif: z.string().trim().min(1).max(40).optional(),
  finish: z.string().trim().max(40).optional(),
  material: z.string().trim().max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  productCode: z.string().trim().max(40).optional(),
  numericPrice: z.coerce.number().nonnegative().optional(),
  numericMrp: z.coerce.number().nonnegative().optional(),
  price: z.union([z.coerce.number().nonnegative(), z.string()]).optional(),
  listingType: z.enum(['individual', 'set']).optional(),
  pieceCount: z.coerce.number().int().min(1).max(24).optional(),
  alsoAvailableIndividually: z.boolean().optional(),
  perPiecePrice: z.coerce.number().nonnegative().optional(),
  numericPerPiecePrice: z.coerce.number().nonnegative().optional(),
  bandThickness: z.enum(['thin', 'medium', 'kada']).optional(),
  thicknessPx: z.coerce.number().min(4).max(32).optional(),
  palette: z.record(z.string(), z.string()).optional(),
  stock: z.string().optional(),
  stockQuantity: z.coerce.number().int().min(0).optional(),
  images: z.array(imageUrlSchema).optional(),
  image: optionalImageSchema.optional(),
  coverImageUrl: optionalImageSchema.optional(),
  overlayImage: optionalImageSchema.optional(),
  tryOnOverlayUrl: optionalImageSchema.optional(),
  overlayKey: z.string().trim().max(160).optional(),
  isFeatured: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

function refineBangleListing(data, ctx) {
  if (data.listingType !== 'set') return;
  const count = data.pieceCount == null ? null : Number(data.pieceCount);
  if (count == null || !Number.isFinite(count) || count < 2 || count > 24) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['pieceCount'],
      message: 'A set must include between 2 and 24 bangles.',
    });
  }
  if (data.alsoAvailableIndividually) {
    const perPiece =
      data.numericPerPiecePrice != null
        ? Number(data.numericPerPiecePrice)
        : data.perPiecePrice != null
          ? Number(data.perPiecePrice)
          : 0;
    if (!Number.isFinite(perPiece) || perPiece <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['numericPerPiecePrice'],
        message: 'Enter a per-bangle price when the set is also sold individually.',
      });
    }
  }
}

/** Create / full write — includes set listing rules. */
const bangleWriteSchema = bangleWriteBaseSchema.superRefine(refineBangleListing);

/**
 * Update body — Zod v4 forbids `.partial()` after `superRefine`, so we partial the
 * base object first, then re-apply the same listing rules.
 */
const bangleUpdateSchema = bangleWriteBaseSchema.partial().superRefine(refineBangleListing);

const publicBangleQuery = paginationSchema(20).extend({
  category: z.string().optional(),
  motif: z.string().optional(),
  listingType: z.enum(['individual', 'set']).optional(),
  sort: z.enum(['featured', 'price_asc', 'price_desc', 'newest']).optional(),
  featured: z.enum(['true', 'false']).optional().transform((value) => value === 'true'),
});

const adminBangleQuery = paginationSchema(10).extend({
  category: z.string().optional(),
  motif: z.string().optional(),
  listingType: z.enum(['individual', 'set']).optional(),
  stock: z.enum(['in_stock', 'low_stock', 'out_of_stock']).optional(),
  status: z.enum(['all', 'active', 'inactive']).optional(),
  sortBy: z.enum(['price_asc', 'price_desc', 'newest', 'title_asc']).optional(),
  includeDeleted: z.enum(['true', 'false']).optional().transform((value) => value === 'true'),
});

const bulkBangleSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
  action: z.enum(['activate', 'deactivate', 'feature', 'unfeature', 'delete']),
});

const bangleCategoryWriteSchema = z.object({
  id: z.string().trim().min(1).optional(),
  slug: z.string().trim().min(1).optional(),
  label: z.string().trim().min(1),
  icon: z.string().trim().min(1).max(60).optional(),
  coverImageUrl: z.string().optional().default(''),
  sortOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

const bangleCategoryReorderSchema = z.object({
  order: z.array(z.string().min(1)).min(1),
});

module.exports = {
  bangleWriteBaseSchema,
  bangleWriteSchema,
  bangleUpdateSchema,
  publicBangleQuery,
  adminBangleQuery,
  bulkBangleSchema,
  bangleCategoryWriteSchema,
  bangleCategoryReorderSchema,
};
