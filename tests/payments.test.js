jest.mock('../services/razorpay.service', () => {
  const crypto = require('crypto');
  const KEY_SECRET = 'test_razorpay_secret';
  return {
    isConfigured: jest.fn(() => true),
    readKeys: jest.fn(() => ({ keyId: 'rzp_test_key', keySecret: KEY_SECRET })),
    webhookSecret: jest.fn(() => 'whsec_test'),
    rupeesToPaise: jest.fn((amountInr) => Math.round(Number(amountInr) || 0) * 100),
    verifyPaymentSignature: jest.fn(({ orderId, paymentId, signature }) => {
      const expected = crypto
        .createHmac('sha256', KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
      if (expected !== signature) {
        const { ApiError } = require('../utils/ApiError');
        throw new ApiError(400, 'PAYMENT_SIGNATURE_INVALID', 'Payment verification failed.');
      }
      return true;
    }),
    verifyWebhookSignature: jest.fn((rawBody, signatureHeader) => {
      const expected = crypto
        .createHmac('sha256', 'whsec_test')
        .update(rawBody)
        .digest('hex');
      if (expected !== signatureHeader) {
        const { ApiError } = require('../utils/ApiError');
        throw new ApiError(400, 'WEBHOOK_SIGNATURE_INVALID', 'Invalid Razorpay webhook signature.');
      }
      return true;
    }),
    createOrder: jest.fn(async ({ amountInr, receipt }) => ({
      keyId: 'rzp_test_key',
      razorpayOrderId: 'order_test_123',
      amountPaise: Math.round(Number(amountInr) || 0) * 100,
      currency: 'INR',
      receipt,
    })),
    fetchPayment: jest.fn(async (paymentId) => ({
      id: paymentId,
      amount: 100000,
      currency: 'INR',
      status: 'captured',
      order_id: 'order_test_123',
    })),
    fetchOrder: jest.fn(async (orderId) => ({
      id: orderId,
      amount: 100000,
      amount_paid: 0,
      currency: 'INR',
      status: 'created',
    })),
    fetchOrderPayments: jest.fn(async () => []),
    capturePayment: jest.fn(async (paymentId, amountPaise) => ({
      id: paymentId,
      amount: amountPaise,
      currency: 'INR',
      status: 'captured',
    })),
    ensureCaptured: jest.fn(async (payment) => {
      const status = String(payment?.status || '').toLowerCase();
      if (status === 'captured') return payment;
      if (status === 'authorized') return { ...payment, status: 'captured' };
      const { ApiError } = require('../utils/ApiError');
      throw new ApiError(409, 'PAYMENT_NOT_CAPTURED', 'Payment is not completed yet.');
    }),
    isGatewayPaid: jest.fn((order) => {
      const status = String(order?.status || '').toLowerCase();
      const paid = Number(order?.amount_paid) || 0;
      const amount = Number(order?.amount) || 0;
      return status === 'paid' || (amount > 0 && paid >= amount);
    }),
  };
});

const crypto = require('crypto');
const request = require('supertest');
const { resetEnvCache } = require('../config/env');

process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
process.env.RAZORPAY_KEY_SECRET = 'test_razorpay_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test';
resetEnvCache();

const { createApp } = require('../app');
const razorpay = require('../services/razorpay.service');
const ShopOrder = require('../models/ShopOrder');
const { createVerifiedUser, auth } = require('./helpers/authHelpers');
const { seedSaree } = require('./helpers/factories');

const app = createApp();
const address = {
  fullName: 'Asha Rao',
  phone: '+91 9876543210',
  addressLine1: 'Plot 12, Banjara Hills',
  city: 'Hyderabad',
  state: 'Telangana',
  postalCode: '500034',
};

function sign(orderId, paymentId) {
  return crypto
    .createHmac('sha256', 'test_razorpay_secret')
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

describe('razorpay online checkout', () => {
  test('availability reports razorpay when keys are present', async () => {
    const res = await request(app).get('/api/v1/payments/availability');
    expect(res.status).toBe(200);
    expect(res.body.data.onlineEnabled).toBe(true);
    expect(res.body.data.gateway).toBe('razorpay');
    expect(res.body.data.keyId).toBe('rzp_test_key');
    expect(res.body.data).not.toHaveProperty('keySecret');
  });

  test('create-order locks server cart amount and verify marks paid', async () => {
    const customer = await createVerifiedUser(app);
    await seedSaree({ price: 1000, stockQuantity: 2 });

    await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: 'saree-1', quantity: 1 });

    // Client cannot force a cheaper price through /orders
    const blocked = await request(app)
      .post('/api/v1/orders')
      .set(auth(customer.token))
      .send({ paymentMethod: 'ONLINE', shippingAddress: address, totalAmount: 1 });
    expect(blocked.status).toBe(409);

    const created = await request(app)
      .post('/api/v1/payments/create-order')
      .set(auth(customer.token))
      .send({ shippingAddress: address, useWallet: false });
    expect(created.status).toBe(201);
    expect(created.body.data.alreadyPaid).toBe(false);
    expect(created.body.data.checkout.amountPaise).toBe(100000);
    expect(created.body.data.checkout.keyId).toBe('rzp_test_key');
    expect(created.body.data.checkout.razorpayOrderId).toBe('order_test_123');
    expect(created.body.data.order.paymentStatus).toBe('PENDING');
    expect(created.body.data.order.status).toBe('PENDING_PAYMENT');
    expect(created.body.data.order.totalAmount).toBe(1000);

    // Cart still held until payment succeeds
    const cart = await request(app).get('/api/v1/cart').set(auth(customer.token));
    expect(cart.body.data.cartCount).toBe(1);

    const badSig = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(customer.token))
      .send({
        razorpay_order_id: 'order_test_123',
        razorpay_payment_id: 'pay_test_1',
        razorpay_signature: 'deadbeef',
      });
    expect(badSig.status).toBe(400);

    const verified = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(customer.token))
      .send({
        razorpay_order_id: 'order_test_123',
        razorpay_payment_id: 'pay_test_1',
        razorpay_signature: sign('order_test_123', 'pay_test_1'),
      });
    expect(verified.status).toBe(200);
    expect(verified.body.data.order.paymentStatus).toBe('PAID');
    expect(verified.body.data.order.status).toBe('CONFIRMED');

    const emptied = await request(app).get('/api/v1/cart').set(auth(customer.token));
    expect(emptied.body.data.cartCount).toBe(0);

    // Idempotent re-verify
    const again = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(customer.token))
      .send({
        razorpay_order_id: 'order_test_123',
        razorpay_payment_id: 'pay_test_1',
        razorpay_signature: sign('order_test_123', 'pay_test_1'),
      });
    expect(again.status).toBe(200);
    expect(again.body.data.order.paymentStatus).toBe('PAID');
    expect(await ShopOrder.countDocuments({ razorpayOrderId: 'order_test_123' })).toBe(1);
  });

  test('webhook with valid signature can finalize a pending order', async () => {
    const customer = await createVerifiedUser(app);
    await seedSaree({ id: 'saree-wh', price: 1000, stockQuantity: 2 });
    razorpay.createOrder.mockResolvedValueOnce({
      keyId: 'rzp_test_key',
      razorpayOrderId: 'order_wh_1',
      amountPaise: 100000,
      currency: 'INR',
      receipt: 'TS-WH',
    });
    razorpay.fetchPayment.mockResolvedValueOnce({
      id: 'pay_wh_1',
      amount: 100000,
      currency: 'INR',
      status: 'captured',
      order_id: 'order_wh_1',
    });

    await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: 'saree-wh', quantity: 1 });

    const created = await request(app)
      .post('/api/v1/payments/create-order')
      .set(auth(customer.token))
      .send({ shippingAddress: address });
    expect(created.status).toBe(201);

    const body = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_wh_1',
            order_id: 'order_wh_1',
            amount: 100000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const signature = crypto.createHmac('sha256', 'whsec_test').update(body).digest('hex');

    const hook = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signature)
      .send(body);
    expect(hook.status).toBe(200);
    expect(hook.body.data.handled).toBe(true);

    const order = await ShopOrder.findOne({ razorpayOrderId: 'order_wh_1' });
    expect(order.paymentStatus).toBe('PAID');
    expect(order.status).toBe('CONFIRMED');
  });

  test('rejects amount mismatch from Razorpay payment entity', async () => {
    const customer = await createVerifiedUser(app);
    await seedSaree({ id: 'saree-amt', price: 2500, stockQuantity: 2 });
    razorpay.createOrder.mockResolvedValueOnce({
      keyId: 'rzp_test_key',
      razorpayOrderId: 'order_amt_1',
      amountPaise: 250000,
      currency: 'INR',
      receipt: 'TS-AMT',
    });
    razorpay.fetchPayment.mockResolvedValueOnce({
      id: 'pay_amt_1',
      amount: 100, // attacker-tainted / wrong capture
      currency: 'INR',
      status: 'captured',
      order_id: 'order_amt_1',
    });

    await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: 'saree-amt', quantity: 1 });

    const created = await request(app)
      .post('/api/v1/payments/create-order')
      .set(auth(customer.token))
      .send({ shippingAddress: address });
    expect(created.status).toBe(201);

    const verified = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(customer.token))
      .send({
        razorpay_order_id: 'order_amt_1',
        razorpay_payment_id: 'pay_amt_1',
        razorpay_signature: sign('order_amt_1', 'pay_amt_1'),
      });
    expect(verified.status).toBe(409);
    expect(verified.body.error.code).toBe('PAYMENT_AMOUNT_MISMATCH');

    const order = await ShopOrder.findOne({ razorpayOrderId: 'order_amt_1' });
    expect(order.paymentStatus).toBe('PENDING');
    expect(order.status).toBe('PENDING_PAYMENT');
  });

  test('authorized payments are captured before the order is marked paid', async () => {
    const customer = await createVerifiedUser(app);
    await seedSaree({ id: 'saree-auth', price: 1000, stockQuantity: 2 });
    razorpay.createOrder.mockResolvedValueOnce({
      keyId: 'rzp_test_key',
      razorpayOrderId: 'order_auth_1',
      amountPaise: 100000,
      currency: 'INR',
      receipt: 'TS-AUTH',
    });
    razorpay.fetchPayment.mockResolvedValueOnce({
      id: 'pay_auth_1',
      amount: 100000,
      currency: 'INR',
      status: 'authorized',
      order_id: 'order_auth_1',
    });

    await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: 'saree-auth', quantity: 1 });
    const created = await request(app)
      .post('/api/v1/payments/create-order')
      .set(auth(customer.token))
      .send({ shippingAddress: address });
    expect(created.status).toBe(201);

    const verified = await request(app)
      .post('/api/v1/payments/verify')
      .set(auth(customer.token))
      .send({
        razorpay_order_id: 'order_auth_1',
        razorpay_payment_id: 'pay_auth_1',
        razorpay_signature: sign('order_auth_1', 'pay_auth_1'),
      });
    expect(verified.status).toBe(200);
    expect(razorpay.ensureCaptured).toHaveBeenCalled();
    expect(verified.body.data.order.paymentStatus).toBe('PAID');
  });

  test('cancel cannot drop an order after Razorpay has captured payment', async () => {
    const customer = await createVerifiedUser(app);
    await seedSaree({ id: 'saree-cap', price: 1000, stockQuantity: 2 });
    razorpay.createOrder.mockResolvedValueOnce({
      keyId: 'rzp_test_key',
      razorpayOrderId: 'order_cap_1',
      amountPaise: 100000,
      currency: 'INR',
      receipt: 'TS-CAP',
    });
    razorpay.fetchOrder.mockResolvedValue({
      id: 'order_cap_1',
      amount: 100000,
      amount_paid: 100000,
      currency: 'INR',
      status: 'paid',
    });
    razorpay.fetchOrderPayments.mockResolvedValueOnce([
      { id: 'pay_cap_1', amount: 100000, status: 'captured', order_id: 'order_cap_1' },
    ]);
    razorpay.fetchPayment.mockResolvedValue({
      id: 'pay_cap_1',
      amount: 100000,
      currency: 'INR',
      status: 'captured',
      order_id: 'order_cap_1',
    });

    await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: 'saree-cap', quantity: 1 });
    const created = await request(app)
      .post('/api/v1/payments/create-order')
      .set(auth(customer.token))
      .send({ shippingAddress: address });
    expect(created.status).toBe(201);

    const cancelled = await request(app)
      .post(`/api/v1/orders/${created.body.data.order.id}/cancel`)
      .set(auth(customer.token));
    expect(cancelled.status).toBe(409);
    expect(cancelled.body.error.code).toBe('CANNOT_CANCEL');

    const order = await ShopOrder.findOne({ razorpayOrderId: 'order_cap_1' });
    expect(order.paymentStatus).toBe('PAID');
    expect(order.status).toBe('CONFIRMED');
  });
});
