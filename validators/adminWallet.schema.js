const { z } = require('zod');
const { objectId, paginationSchema } = require('./common.schema');

const sessionIdSchema = z.object({
  id: objectId,
});

const walletAdjustSchema = z.object({
  amount: z.coerce.number().refine((value) => value !== 0, 'Enter a non-zero amount.'),
  reason: z.string().trim().min(3).max(240),
});

const walletQuerySchema = paginationSchema(20);

module.exports = {
  sessionIdSchema,
  walletAdjustSchema,
  walletQuerySchema,
};
