const crypto = require('crypto');
const Razorpay = require('razorpay');
const { ApiError } = require('../utils/ApiError');

function readKeys() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret) return null;
  if (process.env.NODE_ENV === 'production') {
    const webhook = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    const testKeys = keyId.startsWith('rzp_test_');
    const allowTest = process.env.RAZORPAY_ALLOW_TEST_KEYS === 'true';
    // Keep the API up, and do not charge customers with incomplete or test payment settings.
    if (!webhook || (testKeys && !allowTest)) return null;
  }
  return { keyId, keySecret };
}

function isConfigured() {
  return Boolean(readKeys());
}

function webhookSecret() {
  return String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
}

function client() {
  const keys = readKeys();
  if (!keys) {
    throw new ApiError(503, 'PAYMENT_UNAVAILABLE', 'Online payment is not set up yet. Place this order as cash on delivery.');
  }
  return {
    keys,
    api: new Razorpay({ key_id: keys.keyId, key_secret: keys.keySecret }),
  };
}

function rupeesToPaise(amountInr) {
  const rupees = Math.round(Number(amountInr) || 0);
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new ApiError(400, 'INVALID_AMOUNT', 'Order amount is invalid.');
  }
  return rupees * 100;
}

function timingSafeEqualHex(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  if (left.length === 0 || left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function verifyPaymentSignature({ orderId, paymentId, signature }) {
  const keys = readKeys();
  if (!keys) {
    throw new ApiError(503, 'PAYMENT_UNAVAILABLE', 'Online payment is not set up yet.');
  }
  const expected = crypto
    .createHmac('sha256', keys.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  if (!timingSafeEqualHex(expected, signature)) {
    throw new ApiError(400, 'PAYMENT_SIGNATURE_INVALID', 'Payment verification failed. Please try again.');
  }
  return true;
}

function verifyWebhookSignature(rawBody, signatureHeader) {
  const secret = webhookSecret();
  if (!secret) {
    throw new ApiError(503, 'WEBHOOK_UNAVAILABLE', 'Razorpay webhook secret is not configured.');
  }
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''), 'utf8');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
  if (!timingSafeEqualHex(expected, signatureHeader)) {
    throw new ApiError(400, 'WEBHOOK_SIGNATURE_INVALID', 'Invalid Razorpay webhook signature.');
  }
  return true;
}

async function createOrder({ amountInr, receipt, notes }) {
  const amountPaise = rupeesToPaise(amountInr);
  if (amountPaise < 100) {
    throw new ApiError(400, 'AMOUNT_TOO_SMALL', 'Online payment needs at least ₹1 after wallet and discounts.');
  }
  const { api, keys } = client();
  const order = await api.orders.create({
    amount: amountPaise,
    currency: 'INR',
    receipt: String(receipt || '').slice(0, 40),
    notes: notes || {},
    payment_capture: 1,
  });
  return {
    keyId: keys.keyId,
    razorpayOrderId: order.id,
    amountPaise: order.amount,
    currency: order.currency || 'INR',
    receipt: order.receipt || receipt,
  };
}

async function fetchPayment(paymentId) {
  const { api } = client();
  return api.payments.fetch(paymentId);
}

async function fetchOrder(orderId) {
  const { api } = client();
  return api.orders.fetch(orderId);
}

async function fetchOrderPayments(orderId) {
  const { api } = client();
  const result = await api.orders.fetchPayments(orderId);
  return Array.isArray(result?.items) ? result.items : [];
}

async function capturePayment(paymentId, amountPaise) {
  const { api } = client();
  return api.payments.capture(paymentId, amountPaise, 'INR');
}

/**
 * Payments must be captured before we treat customer money as received.
 * Authorized-only funds can still expire or fail capture.
 */
async function ensureCaptured(payment) {
  const status = String(payment?.status || '').toLowerCase();
  if (status === 'captured') return payment;
  if (status !== 'authorized') {
    throw new ApiError(409, 'PAYMENT_NOT_CAPTURED', 'Payment is not completed yet.');
  }
  const captured = await capturePayment(payment.id, Number(payment.amount) || 0);
  if (String(captured?.status || '').toLowerCase() !== 'captured') {
    throw new ApiError(409, 'PAYMENT_NOT_CAPTURED', 'Payment could not be captured.');
  }
  return captured;
}

function isGatewayPaid(order) {
  const status = String(order?.status || '').toLowerCase();
  const paid = Number(order?.amount_paid) || 0;
  const amount = Number(order?.amount) || 0;
  return status === 'paid' || (amount > 0 && paid >= amount);
}

module.exports = {
  isConfigured,
  readKeys,
  webhookSecret,
  rupeesToPaise,
  verifyPaymentSignature,
  verifyWebhookSignature,
  createOrder,
  fetchPayment,
  fetchOrder,
  fetchOrderPayments,
  capturePayment,
  ensureCaptured,
  isGatewayPaid,
};
