const { asyncHandler } = require('../../utils/asyncHandler');
const { sendOk } = require('../../utils/ApiError');
const studio = require('../../services/bangleStudio.service');

const looks = asyncHandler(async (req, res) => sendOk(res, await studio.listLooks(req.user)));

const saveLook = asyncHandler(async (req, res) => {
  const result = await studio.saveLook(req.user, req.body);
  sendOk(res, { look: result.look }, { status: result.created ? 201 : 200 });
});

const removeLook = asyncHandler(async (req, res) => {
  sendOk(res, await studio.deleteLook(req.user, req.params.id));
});

const session = asyncHandler(async (req, res) => {
  sendOk(res, await studio.recordSession(req.user, req.body), { status: 201 });
});

module.exports = { looks, saveLook, removeLook, session };
