const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema(
  {
    sareeId: { type: String, required: true },
    productType: { type: String, enum: ['saree', 'bangle'], default: 'saree' },
    title: { type: String, required: true },
    productCode: { type: String, default: '' },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    image: { type: String, default: '' },
    fabric: { type: String, default: '' },
    weave: { type: String, default: '' },
    /** Bangle set metadata snapshot (empty for sarees / individual pieces) */
    listingType: { type: String, default: '' },
    pieceCount: { type: Number, default: 0 },
    perPiecePrice: { type: Number, default: 0 },
    /** set = full set line; piece = single bangle from a set (or individual listing) */
    purchaseMode: { type: String, default: '' },
  },
  { _id: false },
);

const addressSnapshotSchema = new mongoose.Schema(
  {
    fullName: { type: String, default: '' },
    phone: { type: String, default: '' },
    addressLine1: { type: String, default: '' },
    addressLine2: { type: String, default: '' },
    city: { type: String, default: '' },
    state: { type: String, default: '' },
    postalCode: { type: String, default: '' },
  },
  { _id: false },
);

const shopOrderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    customerName: { type: String, default: '' },
    customerPhone: { type: String, default: '' },
    customerEmail: { type: String, default: '' },
    status: {
      type: String,
      enum: ['PENDING_PAYMENT', 'CONFIRMED', 'PROCESSING', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
      default: 'CONFIRMED',
      index: true,
    },
    items: { type: [orderItemSchema], required: true },
    subtotal: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    shippingFee: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    promoCode: { type: String, default: '' },
    walletAmount: { type: Number, default: 0, min: 0 },
    walletRefunded: { type: Boolean, default: false },
    walletDebited: { type: Boolean, default: false },
    paymentMethod: { type: String, enum: ['ONLINE', 'COD'], required: true },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'SETTLING', 'PAID', 'PAY_ON_DELIVERY', 'REFUNDED'],
      required: true,
    },
    paymentGatewayRef: { type: String, default: '' },
    razorpayOrderId: { type: String, default: '' },
    razorpayPaymentId: { type: String, default: '' },
    razorpaySignature: { type: String, default: '' },
    paidAt: { type: Date, default: null },
    shippingAddress: { type: addressSnapshotSchema, required: true },
    estimatedDelivery: { type: String, default: '' },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true },
);

shopOrderSchema.index({ createdAt: -1 });
shopOrderSchema.index({ orderNumber: 1, customerPhone: 1, customerName: 1 });
shopOrderSchema.index(
  { razorpayOrderId: 1 },
  { unique: true, partialFilterExpression: { razorpayOrderId: { $type: 'string', $gt: '' } } },
);
shopOrderSchema.index(
  { razorpayPaymentId: 1 },
  { unique: true, partialFilterExpression: { razorpayPaymentId: { $type: 'string', $gt: '' } } },
);

module.exports = mongoose.model('ShopOrder', shopOrderSchema);
