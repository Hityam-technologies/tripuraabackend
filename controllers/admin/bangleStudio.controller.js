const { asyncHandler } = require('../../utils/asyncHandler');
const { sendOk } = require('../../utils/ApiError');
const studio = require('../../services/bangleStudio.service');

const overview = asyncHandler(async (req, res) => sendOk(res, await studio.adminOverview(req.queryData)));
const customer = asyncHandler(async (req, res) => sendOk(res, await studio.adminCustomer(req.params.userId)));

const exportCsv = asyncHandler(async (req, res) => {
  const csv = await studio.exportCsv(req.queryData);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="bangle-studio.csv"');
  res.status(200).send(csv);
});

module.exports = { overview, customer, exportCsv };
