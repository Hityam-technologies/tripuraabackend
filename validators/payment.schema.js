const { z } = require('zod');
const { addressSchema } = require('./commerce.schema');

const createOnlineCheckoutSchema = z.object({
  promoCode: z.string().trim().max(40).optional().default(''),
  useWallet: z.boolean().optional().default(false),
  shippingAddressId: z.string().trim().optional(),
  shippingAddress: addressSchema.optional(),
});

const verifyOnlinePaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(3).max(80),
  razorpay_payment_id: z.string().trim().min(3).max(80),
  razorpay_signature: z.string().trim().min(10).max(200),
  shopOrderId: z.string().trim().max(40).optional(),
});

module.exports = {
  createOnlineCheckoutSchema,
  verifyOnlinePaymentSchema,
};
