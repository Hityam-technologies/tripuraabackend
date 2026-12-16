const mongoose = require('mongoose');
const { ApiError } = require('../utils/ApiError');
const { presentSaree, presentBangle } = require('../utils/presenters');
const banglePricing = require('../utils/banglePricing');
const razorpay = require('./razorpay.service');
const referral = require('./referral.service');
const Saree = require('../models/Saree');
const Bangle = require('../models/Bangle');
const CartItem = require('../models/CartItem');
const User = require('../models/User');
const Coupon = require('../models/Coupon');
const ShopOrder = require('../models/ShopOrder');
const InvoiceCounter = require('../models/InvoiceCounter');
const WalletTransaction = require('../models/WalletTransaction');

const SHIPPING_FEE = 0;

async function withTransaction(work) {
  let session = null;
  try {
    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (error) {
    if (error?.code === 20 || /replica set/i.test(String(error?.message || ''))) return work(null);
    throw error;
  } finally {
    if (session) await session.endSession();
  }
}

function tie(query, session) {
  return session ? query.session(session) : query;
}

function paymentAvailability() {
  const configured = razorpay.isConfigured();
  const keys = razorpay.readKeys();
  return {
    onlineEnabled: configured,
    gateway: configured ? 'razorpay' : null,
    /** Public key only — never send the secret to clients. */
    keyId: configured ? keys.keyId : null,
    currency: 'INR',
  };
}

async function loadLines(userId, session) {
  const rows = await tie(CartItem.find({ userId }).sort({ createdAt: 1 }), session);
  const ids = rows.map((row) => row.sareeId);
  const [sarees, bangles] = await Promise.all([
    tie(Saree.find({ id: { $in: ids }, deletedAt: null }), session),
    tie(Bangle.find({ id: { $in: ids }, deletedAt: null }), session),
  ]);
  const sareeMap = new Map(sarees.map((saree) => [saree.id, saree]));
  const bangleMap = new Map(bangles.map((bangle) => [bangle.id, bangle]));
  return rows.map((row) => {
    const saree = sareeMap.get(row.sareeId) || null;
    if (saree) {
      return {
        row,
        product: saree,
        productType: 'saree',
        inStock: Boolean(saree.isActive),
        quantity: row.quantity,
        purchaseMode: 'set',
      };
    }
    const bangle = bangleMap.get(row.sareeId) || null;
    const stockQty = bangle?.stockQuantity == null ? 1 : Number(bangle.stockQuantity);
    const inStock = Boolean(bangle && bangle.isActive && stockQty > 0);
    const purchaseMode = banglePricing.resolvePurchaseMode(bangle, row.purchaseMode);
    return {
      row,
      product: bangle,
      productType: 'bangle',
      inStock,
      quantity: row.quantity,
      purchaseMode,
    };
  });
}

function quoteCoupon(coupon, subtotal, priorOrders) {
  if (!coupon || coupon.isActive === false) return { valid: false, message: 'This coupon is not active.' };
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    return { valid: false, message: 'This coupon has expired.' };
  }
  const minimum = coupon.minOrder || 0;
  if (subtotal < minimum) {
    return { valid: false, message: `This coupon needs an order of at least ₹${minimum.toLocaleString('en-IN')}.` };
  }
  if (coupon.firstOrderOnly && priorOrders > 0) {
    return { valid: false, message: 'This coupon is only for a first order.' };
  }
  let discount = coupon.type === 'percent'
    ? Math.round(subtotal * coupon.value)
    : Math.min(coupon.value, subtotal);
  if (coupon.type === 'percent' && coupon.maxDiscount != null) discount = Math.min(discount, coupon.maxDiscount);
  discount = Math.max(0, Math.min(discount, subtotal));
  if (discount <= 0) return { valid: false, message: 'This coupon does not change this order.' };
  return {
    valid: true,
    code: coupon.code,
    discountAmount: discount,
    message: 'Coupon applied successfully',
  };
}

async function priorPaidOrderCount(userId, session) {
  const query = ShopOrder.countDocuments({
    userId,
    status: { $nin: ['CANCELLED', 'PENDING_PAYMENT'] },
  });
  return session ? query.session(session) : query;
}

async function nextOrderNumber(session) {
  const options = { upsert: true, returnDocument: 'after' };
  if (session) options.session = session;
  const counter = await InvoiceCounter.findOneAndUpdate({ key: 'shop-order' }, { $inc: { seq: 1 } }, options);
  return `TS-${String(10000 + counter.seq)}`;
}

function snapshotAddress(customer) {
  const address = customer?.address;
  if (!address?.addressLine1) return null;
  return {
    fullName: address.fullName || customer.fullName || '',
    phone: address.phone || customer.phone || '',
    addressLine1: address.addressLine1 || '',
    addressLine2: address.addressLine2 || '',
    city: address.city || '',
    state: address.state || '',
    postalCode: address.postalCode || '',
  };
}

async function resolveAddress(user, input) {
  const commerce = require('./commerce.service');
  if (input.shippingAddress) {
    await commerce.saveAddress(user, input.shippingAddress);
  }
  const customer = await User.findById(user._id);
  if (!customer || !snapshotAddress(customer)) {
    throw new ApiError(400, 'ADDRESS_REQUIRED', 'Add a delivery address before placing the order.');
  }
  return customer;
}

function buildOrderItems(lines) {
  return lines.map((line) => {
    const presented = line.productType === 'bangle'
      ? presentBangle(line.product)
      : presentSaree(line.product);
    const isBangleSet = line.productType === 'bangle' && line.product.listingType === 'set';
    const mode =
      line.productType === 'bangle'
        ? banglePricing.resolvePurchaseMode(line.product, line.purchaseMode)
        : '';
    const unit =
      line.productType === 'bangle'
        ? banglePricing.unitPrice(line.product, mode)
        : Number(line.product.price) || 0;
    return {
      sareeId: line.product.id,
      productType: line.productType || 'saree',
      title: line.product.title,
      productCode: line.product.productCode || '',
      price: unit,
      quantity: line.quantity,
      image: presented.image || '',
      fabric: line.product.fabric || line.product.material || '',
      weave: line.product.weave || line.product.motif || '',
      listingType: isBangleSet ? 'set' : (line.productType === 'bangle' ? 'individual' : ''),
      pieceCount: isBangleSet ? (Number(line.product.pieceCount) || 0) : 0,
      perPiecePrice: isBangleSet ? (Number(line.product.perPiecePrice) || 0) : 0,
      purchaseMode: mode,
    };
  });
}

function assertLinesReady(lines) {
  const ready = lines.filter((line) => line.inStock && line.product);
  if (!ready.length) {
    throw new ApiError(400, 'CART_EMPTY', 'Add items to your bag before placing an order.');
  }
  for (const line of ready) {
    if (!line.inStock || !line.product) {
      throw new ApiError(409, 'OUT_OF_STOCK', 'An item in your bag is no longer available.');
    }
  }
  return ready;
}

async function debitWallet(userId, walletAmount, order, session) {
  if (walletAmount <= 0) return;
  const debited = await User.findOneAndUpdate(
    { _id: userId, walletBalance: { $gte: walletAmount } },
    { $inc: { walletBalance: -walletAmount } },
    { returnDocument: 'after', ...(session ? { session } : {}) },
  );
  if (!debited) {
    throw new ApiError(409, 'WALLET_CHANGED', 'Your store cash changed. Please try the order again.');
  }
  await WalletTransaction.create([{
    userId,
    amount: -walletAmount,
    type: 'DEBIT',
    source: 'ORDER_PAYMENT',
    orderId: order._id,
    description: `Store cash used on order ${order.orderNumber}`,
  }], session ? { session } : undefined);
}

/**
 * Create a pending shop order + Razorpay order.
 * Amount is computed only from the server-side cart — never from the client.
 */
async function createOnlineCheckout(user, input) {
  if (!razorpay.isConfigured()) {
    throw new ApiError(503, 'PAYMENT_UNAVAILABLE', 'Online payment is not set up yet. Place this order as cash on delivery.');
  }

  const addressDoc = await resolveAddress(user, input);
  const shippingAddress = snapshotAddress(addressDoc);

  // Drop abandoned unpaid checkouts so customers cannot stack pending Razorpay orders.
  await ShopOrder.updateMany(
    {
      userId: user._id,
      paymentMethod: 'ONLINE',
      status: 'PENDING_PAYMENT',
      paymentStatus: 'PENDING',
    },
    { $set: { status: 'CANCELLED', cancelledAt: new Date() } },
  );

  return withTransaction(async (session) => {
    const lines = assertLinesReady(await loadLines(user._id, session));
    const subtotal = lines.reduce((sum, line) => {
      const unit =
        line.productType === 'bangle'
          ? banglePricing.unitPrice(line.product, line.purchaseMode)
          : Number(line.product.price) || 0;
      return sum + unit * line.quantity;
    }, 0);

    const earlierOrders = await priorPaidOrderCount(user._id, session);
    let discountAmount = 0;
    let promoCode = '';
    if (input.promoCode) {
      const coupon = await Coupon.findOne({ code: String(input.promoCode).trim().toUpperCase(), isActive: true });
      const quote = quoteCoupon(coupon, subtotal, earlierOrders);
      if (!quote.valid) throw new ApiError(400, 'COUPON_REJECTED', quote.message);
      discountAmount = quote.discountAmount;
      promoCode = quote.code;
    }

    const amountDue = Math.max(0, subtotal - discountAmount + SHIPPING_FEE);
    let walletAmount = 0;
    if (input.useWallet) {
      const payer = await tie(User.findById(user._id), session);
      walletAmount = Math.min(Math.round(Number(payer?.walletBalance) || 0), amountDue);
    }
    const payableInr = Math.max(0, amountDue - walletAmount);
    const orderNumber = await nextOrderNumber(session);

    const created = await ShopOrder.create([{
      orderNumber,
      userId: user._id,
      customerName: shippingAddress.fullName || user.fullName,
      customerPhone: shippingAddress.phone || user.phone,
      customerEmail: user.email || '',
      status: 'PENDING_PAYMENT',
      items: buildOrderItems(lines),
      subtotal,
      discountAmount,
      walletAmount,
      shippingFee: SHIPPING_FEE,
      totalAmount: payableInr,
      promoCode,
      paymentMethod: 'ONLINE',
      paymentStatus: 'PENDING',
      shippingAddress,
    }], session ? { session } : undefined);

    const order = created[0];

    // Fully covered by wallet — confirm without opening Razorpay.
    if (payableInr <= 0) {
      await debitWallet(user._id, walletAmount, order, session);
      order.status = 'CONFIRMED';
      order.paymentStatus = 'PAID';
      order.paidAt = new Date();
      order.paymentGatewayRef = 'wallet';
      await order.save(session ? { session } : undefined);
      if (earlierOrders === 0) {
        await referral.maybeCompleteReferral({ userId: user._id, orderId: order._id, session });
      }
      const clearQuery = CartItem.deleteMany({ userId: user._id });
      if (session) clearQuery.session(session);
      await clearQuery;
      return {
        alreadyPaid: true,
        order: presentOrderLocal(order),
        checkout: null,
      };
    }

    let razorpayOrder;
    try {
      razorpayOrder = await razorpay.createOrder({
        amountInr: payableInr,
        receipt: orderNumber,
        notes: {
          shopOrderId: String(order._id),
          orderNumber,
          userId: String(user._id),
        },
      });
    } catch (error) {
      order.status = 'CANCELLED';
      order.cancelledAt = new Date();
      order.paymentStatus = 'PENDING';
      await order.save(session ? { session } : undefined);
      if (error instanceof ApiError) throw error;
      throw new ApiError(502, 'PAYMENT_GATEWAY_ERROR', 'Could not start online payment. Please try again.');
    }

    order.razorpayOrderId = razorpayOrder.razorpayOrderId;
    order.paymentGatewayRef = razorpayOrder.razorpayOrderId;
    await order.save(session ? { session } : undefined);

    return {
      alreadyPaid: false,
      order: presentOrderLocal(order),
      checkout: {
        keyId: razorpayOrder.keyId,
        razorpayOrderId: razorpayOrder.razorpayOrderId,
        amountPaise: razorpayOrder.amountPaise,
        currency: razorpayOrder.currency,
        orderNumber,
        shopOrderId: String(order._id),
        name: 'Tripuraa Sangrahah',
        description: `Order ${orderNumber}`,
        prefill: {
          name: shippingAddress.fullName || user.fullName || '',
          email: user.email || '',
          contact: shippingAddress.phone || user.phone || '',
        },
      },
    };
  });
}

function presentOrderLocal(order) {
  const commerce = require('./commerce.service');
  if (typeof commerce.presentOrderPublic === 'function') {
    return commerce.presentOrderPublic(order);
  }
  return {
    id: String(order._id),
    orderNumber: order.orderNumber,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    totalAmount: order.totalAmount,
    subtotal: order.subtotal,
    discountAmount: order.discountAmount,
    walletAmount: order.walletAmount || 0,
    shippingFee: order.shippingFee,
    shippingAddress: order.shippingAddress || {},
    items: order.items || [],
  };
}

async function assertPaymentMatchesOrder(order, paymentId) {
  const payment = await razorpay.fetchPayment(paymentId);
  const expectedPaise = razorpay.rupeesToPaise(order.totalAmount);
  const paidPaise = Number(payment.amount) || 0;
  if (paidPaise !== expectedPaise) {
    throw new ApiError(409, 'PAYMENT_AMOUNT_MISMATCH', 'Paid amount does not match this order.');
  }
  if (payment.currency && String(payment.currency).toUpperCase() !== 'INR') {
    throw new ApiError(409, 'PAYMENT_CURRENCY_MISMATCH', 'Payment currency is not INR.');
  }
  if (payment.order_id && payment.order_id !== order.razorpayOrderId) {
    throw new ApiError(409, 'PAYMENT_ORDER_MISMATCH', 'Payment does not belong to this order.');
  }
  const status = String(payment.status || '').toLowerCase();
  if (!['captured', 'authorized'].includes(status)) {
    throw new ApiError(409, 'PAYMENT_NOT_CAPTURED', 'Payment is not completed yet.');
  }
  return payment;
}

async function finalizePaidOrder(order, { paymentId, signature }, session) {
  if (order.paymentStatus === 'PAID' && order.status !== 'PENDING_PAYMENT') {
    return order;
  }

  const claimed = await ShopOrder.findOneAndUpdate(
    {
      _id: order._id,
      paymentStatus: 'PENDING',
      status: 'PENDING_PAYMENT',
    },
    {
      $set: {
        paymentStatus: 'PAID',
        status: 'CONFIRMED',
        razorpayPaymentId: paymentId || order.razorpayPaymentId || '',
        razorpaySignature: signature || order.razorpaySignature || '',
        paymentGatewayRef: paymentId || order.paymentGatewayRef || '',
        paidAt: new Date(),
      },
    },
    { returnDocument: 'after', ...(session ? { session } : {}) },
  );

  if (!claimed) {
    const fresh = await tie(ShopOrder.findById(order._id), session);
    if (fresh?.paymentStatus === 'PAID') return fresh;
    throw new ApiError(409, 'PAYMENT_STATE', 'This order can no longer accept payment.');
  }

  if (claimed.walletAmount > 0) {
    await debitWallet(claimed.userId, claimed.walletAmount, claimed, session);
  }

  const priorQuery = ShopOrder.countDocuments({
    userId: claimed.userId,
    _id: { $ne: claimed._id },
    status: { $nin: ['CANCELLED', 'PENDING_PAYMENT'] },
  });
  const priorCount = session ? await priorQuery.session(session) : await priorQuery;
  if (priorCount === 0) {
    await referral.maybeCompleteReferral({ userId: claimed.userId, orderId: claimed._id, session });
  }

  if (session) {
    await CartItem.deleteMany({ userId: claimed.userId }).session(session);
  } else {
    await CartItem.deleteMany({ userId: claimed.userId });
  }

  return claimed;
}

async function verifyOnlinePayment(user, input) {
  const orderId = String(input.razorpay_order_id || '').trim();
  const paymentId = String(input.razorpay_payment_id || '').trim();
  const signature = String(input.razorpay_signature || '').trim();
  if (!orderId || !paymentId || !signature) {
    throw new ApiError(400, 'PAYMENT_PROOF_REQUIRED', 'Payment proof is incomplete.');
  }

  razorpay.verifyPaymentSignature({ orderId, paymentId, signature });

  const order = await ShopOrder.findOne({
    razorpayOrderId: orderId,
    userId: user._id,
    paymentMethod: 'ONLINE',
  });
  if (!order) {
    throw new ApiError(404, 'ORDER_NOT_FOUND', 'That payment order was not found.');
  }

  if (order.paymentStatus === 'PAID') {
    return { order: presentOrderLocal(order), alreadyPaid: true };
  }
  if (order.status === 'CANCELLED') {
    throw new ApiError(409, 'ORDER_CANCELLED', 'This order was cancelled and cannot be paid.');
  }

  await assertPaymentMatchesOrder(order, paymentId);

  const finalized = await withTransaction(async (session) => {
    const locked = await tie(ShopOrder.findById(order._id), session);
    return finalizePaidOrder(locked, { paymentId, signature }, session);
  });

  return { order: presentOrderLocal(finalized), alreadyPaid: false };
}

async function handleRazorpayWebhook(rawBody, signatureHeader) {
  razorpay.verifyWebhookSignature(rawBody, signatureHeader);
  const payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
  const event = payload?.event || '';

  if (event === 'payment.captured' || event === 'payment.authorized') {
    const payment = payload.payload.payment.entity;
    const orderId = payment.order_id;
    const paymentId = payment.id;
    if (!orderId || !paymentId) return { handled: false };

    const order = await ShopOrder.findOne({ razorpayOrderId: orderId, paymentMethod: 'ONLINE' });
    if (!order) return { handled: false, reason: 'order_not_found' };
    if (order.paymentStatus === 'PAID') return { handled: true, alreadyPaid: true };

    await assertPaymentMatchesOrder(order, paymentId);
    await withTransaction(async (session) => {
      const locked = await tie(ShopOrder.findById(order._id), session);
      return finalizePaidOrder(locked, { paymentId, signature: '' }, session);
    });
    return { handled: true };
  }

  if (event === 'order.paid') {
    const rzOrder = payload.payload.order.entity;
    const orderId = rzOrder?.id;
    if (!orderId) return { handled: false };
    const order = await ShopOrder.findOne({ razorpayOrderId: orderId, paymentMethod: 'ONLINE' });
    if (!order) return { handled: false, reason: 'order_not_found' };
    if (order.paymentStatus === 'PAID') return { handled: true, alreadyPaid: true };

    // Prefer payment id from payments list when present
    const paymentId = payload.payload?.payment?.entity?.id || order.razorpayPaymentId || '';
    if (paymentId) {
      await assertPaymentMatchesOrder(order, paymentId);
    } else {
      const expectedPaise = razorpay.rupeesToPaise(order.totalAmount);
      if (Number(rzOrder.amount_paid) !== expectedPaise) {
        throw new ApiError(409, 'PAYMENT_AMOUNT_MISMATCH', 'Paid amount does not match this order.');
      }
    }

    await withTransaction(async (session) => {
      const locked = await tie(ShopOrder.findById(order._id), session);
      return finalizePaidOrder(locked, { paymentId, signature: '' }, session);
    });
    return { handled: true };
  }

  return { handled: false, event, ignored: true };
}

module.exports = {
  paymentAvailability,
  createOnlineCheckout,
  verifyOnlinePayment,
  handleRazorpayWebhook,
};
