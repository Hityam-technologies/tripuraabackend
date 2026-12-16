const { Router } = require('express');
const { authUser } = require('../../middleware/authUser');
const { validate } = require('../../middleware/validate');
const { asyncHandler } = require('../../utils/asyncHandler');
const { sendOk } = require('../../utils/ApiError');
const { paymentCreateLimiter, paymentVerifyLimiter } = require('../../middleware/rateLimit');
const {
  createOnlineCheckoutSchema,
  verifyOnlinePaymentSchema,
} = require('../../validators/payment.schema');
const payments = require('../../services/payments.service');

const availability = asyncHandler(async (_req, res) => sendOk(res, payments.paymentAvailability()));

const createOrder = asyncHandler(async (req, res) => {
  const result = await payments.createOnlineCheckout(req.user, req.body);
  return sendOk(res, result, { status: result.alreadyPaid ? 200 : 201 });
});

const verify = asyncHandler(async (req, res) => {
  const result = await payments.verifyOnlinePayment(req.user, req.body);
  return sendOk(res, result);
});

const router = Router();
router.get('/availability', availability);
router.post(
  '/create-order',
  authUser,
  paymentCreateLimiter,
  validate({ body: createOnlineCheckoutSchema }),
  createOrder,
);
router.post(
  '/verify',
  authUser,
  paymentVerifyLimiter,
  validate({ body: verifyOnlinePaymentSchema }),
  verify,
);

module.exports = router;
