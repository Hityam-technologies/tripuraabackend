const { Router } = require('express');
const { asyncHandler } = require('../../utils/asyncHandler');
const { sendOk, ApiError } = require('../../utils/ApiError');
const payments = require('../../services/payments.service');

/**
 * Razorpay webhooks must receive the raw body for HMAC verification.
 * Mount this router with express.raw({ type: 'application/json' }) before express.json().
 */
const handle = asyncHandler(async (req, res) => {
  const signature = req.get('x-razorpay-signature');
  if (!signature) {
    throw new ApiError(400, 'WEBHOOK_SIGNATURE_MISSING', 'Missing Razorpay signature header.');
  }
  let rawBody = req.body;
  // HMAC must use the exact bytes Razorpay signed. Never re-serialize parsed JSON.
  if (Buffer.isBuffer(rawBody)) {
    // expected path when mounted with express.raw()
  } else if (typeof rawBody === 'string') {
    rawBody = Buffer.from(rawBody, 'utf8');
  } else {
    throw new ApiError(400, 'WEBHOOK_BODY_INVALID', 'Webhook body must be raw JSON bytes.');
  }
  const result = await payments.handleRazorpayWebhook(rawBody, signature);
  return sendOk(res, result);
});

const router = Router();
router.post('/', handle);
module.exports = router;
