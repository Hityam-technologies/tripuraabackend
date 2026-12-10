const { asyncHandler } = require('../../utils/asyncHandler');
const { sendOk } = require('../../utils/ApiError');
const { writeAudit } = require('../../middleware/audit');
const bangles = require('../../services/bangles.service');

const listBangles = asyncHandler(async (req, res) => sendOk(res, await bangles.adminList(req.queryData)));
const getBangle = asyncHandler(async (req, res) => sendOk(res, await bangles.adminGet(req.params.id)));

const createBangle = asyncHandler(async (req, res) => {
  const created = await bangles.createBangle(req.body);
  await writeAudit(req, {
    action: 'CREATE_BANGLE',
    resource: 'bangle',
    resourceId: created.id,
    after: created,
    description: `Created ${created.title}`,
  });
  sendOk(res, created, { status: 201 });
});

const updateBangle = asyncHandler(async (req, res) => {
  const result = await bangles.updateBangle(req.params.id, req.body);
  await writeAudit(req, {
    action: 'UPDATE_BANGLE',
    resource: 'bangle',
    resourceId: result.after.id,
    before: result.before,
    after: result.after,
  });
  sendOk(res, result.after);
});

const deleteBangle = asyncHandler(async (req, res) => {
  const result = await bangles.softDelete(req.params.id);
  await writeAudit(req, {
    action: 'DELETE_BANGLE',
    resource: 'bangle',
    resourceId: result.after.id,
    before: result.before,
    after: result.after,
  });
  sendOk(res, result.after);
});

const duplicateBangle = asyncHandler(async (req, res) => {
  const created = await bangles.duplicateBangle(req.params.id);
  await writeAudit(req, {
    action: 'DUPLICATE_BANGLE',
    resource: 'bangle',
    resourceId: created.id,
    after: created,
  });
  sendOk(res, created, { status: 201 });
});

const bulkBangles = asyncHandler(async (req, res) => {
  const result = await bangles.bulkBangles(req.body);
  await writeAudit(req, {
    action: 'BULK_BANGLES',
    resource: 'bangle',
    after: result,
    description: req.body.action,
  });
  sendOk(res, result);
});

const addImages = asyncHandler(async (req, res) => {
  const result = await bangles.addImages(req.params.id, req.files || []);
  await writeAudit(req, {
    action: 'ADD_BANGLE_IMAGES',
    resource: 'bangle',
    resourceId: result.after.id,
    before: result.before,
    after: result.after,
  });
  sendOk(res, result.after);
});

const addImageUrls = asyncHandler(async (req, res) => {
  const result = await bangles.addImageUrls(req.params.id, req.body.urls);
  await writeAudit(req, {
    action: 'ADD_BANGLE_IMAGE_URLS',
    resource: 'bangle',
    resourceId: result.after.id,
    before: result.before,
    after: result.after,
  });
  sendOk(res, result.after);
});

const reorderImages = asyncHandler(async (req, res) => {
  const result = await bangles.reorderImages(req.params.id, req.body.order);
  await writeAudit(req, {
    action: 'REORDER_BANGLE_IMAGES',
    resource: 'bangle',
    resourceId: result.after.id,
    before: result.before,
    after: result.after,
  });
  sendOk(res, result.after);
});

const deleteImage = asyncHandler(async (req, res) => {
  const result = await bangles.deleteImage(req.params.id, req.params.imageId);
  await writeAudit(req, {
    action: 'DELETE_BANGLE_IMAGE',
    resource: 'bangle',
    resourceId: result.after.id,
    before: result.before,
    after: result.after,
  });
  sendOk(res, result.after);
});

const listBangleCategories = asyncHandler(async (_req, res) => sendOk(res, await bangles.listBangleCategories(false)));

const createBangleCategory = asyncHandler(async (req, res) => {
  const created = await bangles.createBangleCategory(req.body);
  await writeAudit(req, {
    action: 'CREATE_BANGLE_CATEGORY',
    resource: 'bangle-category',
    resourceId: created.id,
    after: created,
  });
  sendOk(res, created, { status: 201 });
});

const updateBangleCategory = asyncHandler(async (req, res) => {
  const result = await bangles.updateBangleCategory(req.params.id, req.body);
  await writeAudit(req, {
    action: 'UPDATE_BANGLE_CATEGORY',
    resource: 'bangle-category',
    resourceId: result.after.id,
    before: result.before,
    after: result.after,
  });
  sendOk(res, result.after);
});

const deleteBangleCategory = asyncHandler(async (req, res) => {
  const result = await bangles.deleteBangleCategory(req.params.id);
  await writeAudit(req, {
    action: 'DELETE_BANGLE_CATEGORY',
    resource: 'bangle-category',
    resourceId: req.params.id,
    after: result,
  });
  sendOk(res, result);
});

const reorderBangleCategories = asyncHandler(async (req, res) => {
  const result = await bangles.reorderBangleCategories(req.body.order);
  await writeAudit(req, {
    action: 'REORDER_BANGLE_CATEGORIES',
    resource: 'bangle-category',
    after: result,
  });
  sendOk(res, result);
});

module.exports = {
  listBangles,
  getBangle,
  createBangle,
  updateBangle,
  deleteBangle,
  duplicateBangle,
  bulkBangles,
  addImages,
  addImageUrls,
  reorderImages,
  deleteImage,
  listBangleCategories,
  createBangleCategory,
  updateBangleCategory,
  deleteBangleCategory,
  reorderBangleCategories,
};
