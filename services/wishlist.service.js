const { ApiError } = require('../utils/ApiError');
const { presentSaree, presentBangle } = require('../utils/presenters');
const Wishlist = require('../models/Wishlist');
const Saree = require('../models/Saree');
const Bangle = require('../models/Bangle');

async function listWishlist(userId) {
  const rows = await Wishlist.find({ userId }).sort({ createdAt: -1 }).lean();
  const idsToFind = rows.map((row) => row.sareeId);
  const [sarees, bangles] = await Promise.all([
    Saree.find({ id: { $in: idsToFind }, deletedAt: null, isActive: true }).lean(),
    Bangle.find({ id: { $in: idsToFind }, deletedAt: null, isActive: true }).lean(),
  ]);
  const sareeMap = new Map(sarees.map((saree) => [saree.id, saree]));
  const bangleMap = new Map(bangles.map((bangle) => [bangle.id, bangle]));
  const items = [];
  const sareeIds = [];
  const bangleIds = [];
  for (const row of rows) {
    if (sareeMap.has(row.sareeId)) {
      const presented = { ...presentSaree(sareeMap.get(row.sareeId)), productType: 'saree' };
      items.push(presented);
      sareeIds.push(presented.id);
    } else if (bangleMap.has(row.sareeId)) {
      const presented = presentBangle(bangleMap.get(row.sareeId));
      items.push(presented);
      bangleIds.push(presented.id);
    }
  }
  return { ids: items.map((item) => item.id), sareeIds, bangleIds, items };
}

async function addWishlist(userId, sareeId) {
  const saree = await Saree.findOne({ id: sareeId, isActive: true, deletedAt: null });
  const bangle = saree ? null : await Bangle.findOne({ id: sareeId, isActive: true, deletedAt: null });
  if (!saree && !bangle) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Item with ID '${sareeId}' was not found.`);
  await Wishlist.updateOne({ userId, sareeId }, { $setOnInsert: { userId, sareeId } }, { upsert: true });
  return { sareeId, productType: bangle ? 'bangle' : 'saree', saved: true };
}

async function removeWishlist(userId, sareeId) {
  const result = await Wishlist.deleteMany({ userId, sareeId });
  return { sareeId, saved: false, removed: result.deletedCount > 0 };
}

module.exports = { listWishlist, addWishlist, removeWishlist };
