const { z } = require('zod');
const { addressSchema } = require('./commerce.schema');

/** App saved addresses include extra fields (id, isDefault). Keep only what checkout needs. */
const checkoutAddressSchema = z.preprocess((value) => {
  if (!value || typeof value !== 'object') return value;
  return {
    fullName: value.fullName,
    phone: value.phone,
    addressLine1: value.addressLine1,
    addressLine2: value.addressLine2 || '',
    city: value.city,
    state: value.state,
    postalCode: String(value.postalCode || '').replace(/\D/g, '').slice(0, 6),
  };
}, addressSchema);

const createOnlineCheckoutSchema = z.object({
  promoCode: z.string().trim().max(40).optional().default(''),
  useWallet: z.boolean().optional().default(false),
  shippingAddressId: z.string().trim().optional(),
  shippingAddress: checkoutAddressSchema.optional(),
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
