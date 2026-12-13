const { z } = require('zod');

const slotSchema = z.object({
  bangleId: z.string().trim().min(1).max(80),
  wristX: z.coerce.number().min(0).max(360).optional(),
  wristY: z.coerce.number().min(0).max(440).optional(),
});

const stackSchema = z.object({
  stackIds: z.array(z.string().trim().min(1).max(80)).min(1).max(9).optional(),
  /** Preferred: full try-on placement (ids + optional wrist coords) */
  slots: z.array(slotSchema).min(1).max(9).optional(),
  skinToneId: z.string().trim().min(1).max(40).optional().default('wheatish'),
}).superRefine((data, ctx) => {
  if ((!data.slots || data.slots.length === 0) && (!data.stackIds || data.stackIds.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['stackIds'],
      message: 'Provide stackIds or slots for the wrist look.',
    });
  }
});

const lookSchema = stackSchema.extend({
  title: z.string().trim().max(80).optional().default(''),
});

const studioQuerySchema = z.object({
  search: z.string().trim().max(80).optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

module.exports = { stackSchema, lookSchema, studioQuerySchema, slotSchema };
