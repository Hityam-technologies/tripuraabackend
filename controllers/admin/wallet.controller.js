const { asyncHandler } = require('../../utils/asyncHandler');
const { sendOk } = require('../../utils/ApiError');
const wallet = require('../../services/adminWallet.service');

function meta(req) {
  return { ip: req.ip, userAgent: req.get('user-agent') || '' };
}

const walletHistory = asyncHandler(async (req, res) => {
  sendOk(res, await wallet.walletFor(req.params.id, req.queryData || req.query));
});

const adjustWallet = asyncHandler(async (req, res) => {
  sendOk(res, await wallet.adjustWallet(req.params.id, req.body, req.admin, meta(req)));
});

module.exports = { walletHistory, adjustWallet };
