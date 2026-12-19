const { ApiError } = require('../utils/ApiError');
const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const { pageMeta } = require('../utils/pagination');
const { recordAudit } = require('./audit.service');

function rupees(value) {
  return Math.round(Number(value) * 100) / 100;
}

async function walletFor(userId, query) {
  const user = await User.findOne({ _id: userId, deletedAt: null });
  if (!user) throw new ApiError(404, 'NOT_FOUND', 'Customer not found.');
  const page = query.page || 1;
  const limit = query.limit || 20;
  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    WalletTransaction.find({ userId: user._id }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    WalletTransaction.countDocuments({ userId: user._id }),
  ]);
  return {
    userId: String(user._id),
    balance: user.walletBalance || 0,
    items: rows.map((row) => ({
      id: String(row._id),
      amount: row.amount,
      type: row.type,
      source: row.source,
      orderId: row.orderId ? String(row.orderId) : null,
      description: row.description,
      createdAt: row.createdAt,
    })),
    ...pageMeta(page, limit, total),
  };
}

async function adjustWallet(userId, { amount, reason }, actor, meta) {
  const delta = rupees(amount);
  if (!delta) throw new ApiError(400, 'VALIDATION_ERROR', 'Enter a non-zero amount.');
  const user = await User.findOne({ _id: userId, deletedAt: null });
  if (!user) throw new ApiError(404, 'NOT_FOUND', 'Customer not found.');
  const nextBalance = rupees((user.walletBalance || 0) + delta);
  if (nextBalance < 0) throw new ApiError(400, 'INSUFFICIENT_WALLET', 'That debit is larger than the wallet balance.');

  await WalletTransaction.create({
    userId: user._id,
    amount: delta,
    type: delta > 0 ? 'CREDIT' : 'DEBIT',
    source: 'ADMIN_ADJUSTMENT',
    description: reason,
  });
  user.walletBalance = nextBalance;
  await user.save();
  await recordAudit({
    action: 'ADJUST_WALLET',
    resource: 'wallet',
    resourceId: String(user._id),
    after: { balance: nextBalance, amount: delta, reason },
    description: reason,
    actorId: String(actor._id),
    actorName: actor.name,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });
  return { userId: String(user._id), balance: nextBalance };
}

module.exports = { walletFor, adjustWallet };
