const { z } = require('zod');

const stackSchema = z.object({
  stackIds: z.array(z.string().trim().min(1).max(80)).min(1).max(9),
  skinToneId: z.string().trim().min(1).max(40).optional().default('wheatish'),
});

const lookSchema = stackSchema.extend({
  title: z.string().trim().max(80).optional().default(''),
});

const studioQuerySchema = z.object({
  search: z.string().trim().max(80).optional().default(''),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

module.exports = { stackSchema, lookSchema, studioQuerySchema };
