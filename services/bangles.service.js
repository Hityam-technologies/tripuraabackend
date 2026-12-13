const { ApiError } = require('../utils/ApiError');
const { pageMeta } = require('../utils/pagination');
const { presentBangle, presentBangleCategory } = require('../utils/presenters');
const { randomToken } = require('../utils/tokens');
const Bangle = require('../models/Bangle');
const BangleCategory = require('../models/BangleCategory');

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function customerFilter(extra = {}) {
  return { isActive: true, deletedAt: null, ...extra };
}

function imageEntry(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const url = value.trim();
    return url ? { url, key: '' } : null;
  }
  if (typeof value === 'object' && value.url) {
    const url = String(value.url).trim();
    return url ? { url, key: String(value.key || '') } : null;
  }
  return null;
}

function normalizeImageUrl(value) {
  return imageEntry(value)?.url || '';
}

function imageDocs(urls = []) {
  return urls
    .map(imageEntry)
    .filter((item) => item?.url)
    .map((item, index) => ({
      url: item.url,
      key: item.key || '',
      sortOrder: index,
      isPrimary: index === 0,
    }));
}

function thicknessForBand(bandThickness) {
  if (bandThickness === 'thin') return 7.5;
  if (bandThickness === 'kada') return 14;
  return 10.5;
}

function stockStatusFromQuantity(stock, quantity) {
  if (stock && String(stock).trim()) return String(stock).trim();
  const q = Number(quantity);
  if (!Number.isFinite(q) || q <= 0) return 'Out of Stock';
  if (q <= 2) return `${q} Left in Stock`;
  return 'In Stock';
}

function resolvePriceNumber(input, fallback = 0) {
  if (input.numericPrice != null) return Number(input.numericPrice) || 0;
  if (typeof input.price === 'number') return input.price;
  if (typeof input.price === 'string') {
    const digits = Number(input.price.replace(/[^0-9.]/g, ''));
    if (Number.isFinite(digits)) return digits;
  }
  return fallback;
}

function resolveOverlay(input) {
  if (input.overlayImage !== undefined) return imageEntry(input.overlayImage);
  if (input.tryOnOverlayUrl !== undefined) return imageEntry(input.tryOnOverlayUrl);
  return undefined;
}

async function listBangleCategories(activeOnly = true) {
  const filter = activeOnly ? { isActive: true } : {};
  const rows = await BangleCategory.find(filter).sort({ sortOrder: 1, createdAt: 1 }).lean();
  if (activeOnly) {
    return rows.map((row) => presentBangleCategory(row));
  }
  const counts = await Bangle.aggregate([
    { $match: { deletedAt: null } },
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);
  const byCategory = new Map(counts.map((c) => [c._id, c.count]));
  return rows.map((row) => presentBangleCategory(row, byCategory.get(row.id) || 0));
}

async function createBangleCategory(input) {
  const id = slugify(input.id || input.slug || input.label);
  if (!id) throw new ApiError(400, 'VALIDATION_ERROR', 'Category ID is required.');
  if (id === 'all') throw new ApiError(400, 'VALIDATION_ERROR', '"all" is reserved for the mobile filter.');
  const exists = await BangleCategory.findOne({ $or: [{ id }, { slug: id }] });
  if (exists) throw new ApiError(409, 'DUPLICATE_CATEGORY', 'That bangle category already exists.');
  const doc = await BangleCategory.create({
    id,
    slug: slugify(input.slug || id) || id,
    label: input.label.trim(),
    icon: input.icon || 'ellipse-outline',
    coverImageUrl: input.coverImageUrl || '',
    sortOrder: input.sortOrder ?? (await BangleCategory.countDocuments()),
    isActive: input.isActive !== false,
  });
  return presentBangleCategory(doc.toObject());
}

async function updateBangleCategory(id, input) {
  const doc = await BangleCategory.findOne({ $or: [{ id }, { slug: id }] });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle category '${id}' was not found.`);
  const before = presentBangleCategory(doc.toObject());
  if (input.label !== undefined) doc.label = String(input.label).trim();
  if (input.icon !== undefined) doc.icon = input.icon;
  if (input.coverImageUrl !== undefined) doc.coverImageUrl = input.coverImageUrl;
  if (input.sortOrder !== undefined) doc.sortOrder = input.sortOrder;
  if (input.isActive !== undefined) doc.isActive = input.isActive;
  await doc.save();
  return { before, after: presentBangleCategory(doc.toObject()) };
}

async function deleteBangleCategory(id) {
  const doc = await BangleCategory.findOne({ $or: [{ id }, { slug: id }] });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle category '${id}' was not found.`);
  await BangleCategory.deleteOne({ _id: doc._id });
  return { deleted: true, id: doc.id };
}

async function reorderBangleCategories(order) {
  await Promise.all(
    order.map((categoryId, sortOrder) =>
      BangleCategory.updateOne({ $or: [{ id: categoryId }, { slug: categoryId }] }, { $set: { sortOrder } })),
  );
  return listBangleCategories(false);
}

async function listBangles(query) {
  const filter = customerFilter();
  if (query.category && query.category !== 'all') filter.category = query.category;
  if (query.motif && query.motif !== 'all') filter.motif = query.motif;
  if (query.listingType === 'set' || query.listingType === 'individual') {
    filter.listingType = query.listingType;
  }
  if (query.featured === true) filter.isFeatured = true;
  if (query.search) {
    const term = escapeRegex(query.search);
    filter.$or = ['title', 'brand', 'motif', 'material', 'productCode', 'description'].map((field) => ({
      [field]: { $regex: term, $options: 'i' },
    }));
  }
  const sortMap = {
    featured: { isFeatured: -1, createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    newest: { createdAt: -1 },
  };
  const sort = sortMap[query.sort] || sortMap.featured;
  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    Bangle.find(filter).sort(sort).skip(skip).limit(query.limit).lean(),
    Bangle.countDocuments(filter),
  ]);
  const meta = pageMeta(query.page, query.limit, total);
  return { items: rows.map((row) => presentBangle(row)), ...meta };
}

async function getBangle(id) {
  const row = await Bangle.findOne(customerFilter({ $or: [{ id }, { slug: id }] })).lean();
  if (!row) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  return presentBangle(row);
}

async function adminList(query) {
  const filter = {};
  if (query.status === 'active') filter.isActive = true;
  if (query.status === 'inactive') filter.isActive = false;
  if (!query.includeDeleted) filter.deletedAt = null;
  if (query.category && query.category !== 'all') filter.category = query.category;
  if (query.motif && query.motif !== 'all') filter.motif = query.motif;
  if (query.listingType === 'set' || query.listingType === 'individual') {
    filter.listingType = query.listingType;
  }
  if (query.stock === 'in_stock') filter.stockQuantity = { $gt: 2 };
  if (query.stock === 'low_stock') filter.stockQuantity = { $gt: 0, $lte: 2 };
  if (query.stock === 'out_of_stock') filter.stockQuantity = 0;
  if (query.search) {
    const term = escapeRegex(query.search);
    filter.$or = ['title', 'brand', 'motif', 'material', 'productCode', 'description'].map((field) => ({
      [field]: { $regex: term, $options: 'i' },
    }));
  }
  const sortMap = {
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    title_asc: { title: 1 },
    newest: { createdAt: -1 },
  };
  const skip = (query.page - 1) * query.limit;
  const [rows, total] = await Promise.all([
    Bangle.find(filter).sort(sortMap[query.sortBy] || sortMap.newest).skip(skip).limit(query.limit).lean(),
    Bangle.countDocuments(filter),
  ]);
  const meta = pageMeta(query.page, query.limit, total);
  return { items: rows.map((row) => presentBangle(row, { admin: true })), ...meta };
}

async function adminGet(id) {
  const row = await Bangle.findOne({ $or: [{ id }, { slug: id }] }).lean();
  if (!row) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  return presentBangle(row, { admin: true });
}

async function createBangle(input) {
  const explicitSlug = input.slug ? slugify(input.slug) : '';
  let slug = explicitSlug || slugify(input.title) || `bangle-${randomToken(4).toLowerCase()}`;
  const clash = await Bangle.findOne({ slug });
  if (clash) {
    if (explicitSlug) {
      throw new ApiError(409, 'DUPLICATE_SLUG', 'A bangle with that slug already exists.');
    }
    slug = `${slug}-${randomToken(3).toLowerCase()}`;
  }

  const singleFallback = imageEntry(input.image) || imageEntry(input.coverImageUrl);
  const urls = input.images?.length ? input.images : (singleFallback ? [singleFallback] : []);
  const images = imageDocs(urls);
  const primary = images.find((img) => img.isPrimary)?.url || normalizeImageUrl(singleFallback) || '';
  const overlay = resolveOverlay(input);
  const bandThickness = input.bandThickness || 'medium';
  const stockQuantity = input.stockQuantity ?? 1;
  const price = resolvePriceNumber(input, 0);
  const mrp = input.numericMrp != null ? Number(input.numericMrp) : 0;
  const listingType = input.listingType === 'set' ? 'set' : 'individual';
  const pieceCountInput = Number(input.pieceCount);
  const pieceCount =
    listingType === 'set'
      ? Math.min(24, Math.max(2, Number.isFinite(pieceCountInput) ? pieceCountInput : 2))
      : 1;
  const alsoAvailableIndividually =
    listingType === 'set' && Boolean(input.alsoAvailableIndividually);
  const perPieceRaw =
    input.numericPerPiecePrice != null
      ? Number(input.numericPerPiecePrice)
      : input.perPiecePrice != null
        ? Number(input.perPiecePrice)
        : 0;
  const perPiecePrice =
    alsoAvailableIndividually && Number.isFinite(perPieceRaw)
      ? Math.max(0, perPieceRaw)
      : 0;

  const doc = await Bangle.create({
    id: `bangle-${randomToken(6).toLowerCase()}`,
    slug,
    title: input.title,
    brand: input.brand || 'Tripuraa Sangrahah',
    category: (input.category || 'kada').toLowerCase(),
    motif: (input.motif || input.finish || 'temple').toLowerCase(),
    finish: input.finish || '',
    material: input.material || '',
    description: input.description || '',
    productCode: input.productCode || '',
    price,
    mrp,
    listingType,
    pieceCount,
    alsoAvailableIndividually,
    perPiecePrice,
    bandThickness,
    thicknessPx: input.thicknessPx ?? thicknessForBand(bandThickness),
    palette: input.palette || {},
    stockStatus: stockStatusFromQuantity(input.stock, stockQuantity),
    stockQuantity,
    flatImageUrl: primary,
    overlayImage: overlay?.url || '',
    overlayKey: input.overlayKey || overlay?.key || '',
    images,
    isFeatured: Boolean(input.isFeatured),
    isActive: input.isActive !== false,
  });

  return presentBangle(doc.toObject(), { admin: true });
}

async function updateBangle(id, input) {
  const doc = await Bangle.findOne({ $or: [{ id }, { slug: id }] });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  const before = presentBangle(doc.toObject(), { admin: true });

  if (input.slug && input.slug !== doc.slug) {
    const clean = slugify(input.slug);
    const clash = await Bangle.findOne({ slug: clean, id: { $ne: doc.id } });
    if (clash) throw new ApiError(409, 'DUPLICATE_SLUG', 'A bangle with that slug already exists.');
    doc.slug = clean;
  }

  const scalarFields = {
    title: 'title',
    brand: 'brand',
    category: 'category',
    motif: 'motif',
    finish: 'finish',
    material: 'material',
    description: 'description',
    productCode: 'productCode',
    bandThickness: 'bandThickness',
  };
  for (const [key, field] of Object.entries(scalarFields)) {
    if (input[key] != null) doc[field] = input[key];
  }
  if (input.thicknessPx != null) doc.thicknessPx = input.thicknessPx;
  if (input.palette && typeof input.palette === 'object') {
    doc.palette = input.palette;
    doc.markModified('palette');
  }
  if (input.numericPrice != null || input.price != null) {
    doc.price = resolvePriceNumber(input, doc.price);
  }
  if (input.numericMrp != null) doc.mrp = input.numericMrp;
  if (input.listingType != null) {
    doc.listingType = input.listingType === 'set' ? 'set' : 'individual';
  }
  if (input.pieceCount != null || input.listingType != null) {
    const listingType = doc.listingType === 'set' ? 'set' : 'individual';
    const pieceCountInput = Number(input.pieceCount != null ? input.pieceCount : doc.pieceCount);
    doc.pieceCount =
      listingType === 'set'
        ? Math.min(24, Math.max(2, Number.isFinite(pieceCountInput) ? pieceCountInput : 2))
        : 1;
    if (listingType !== 'set') {
      doc.perPiecePrice = 0;
      doc.alsoAvailableIndividually = false;
    }
  }
  if (input.alsoAvailableIndividually != null || input.listingType != null) {
    doc.alsoAvailableIndividually =
      doc.listingType === 'set' && Boolean(
        input.alsoAvailableIndividually != null
          ? input.alsoAvailableIndividually
          : doc.alsoAvailableIndividually,
      );
    if (!doc.alsoAvailableIndividually) {
      doc.perPiecePrice = 0;
    }
  }
  if (input.numericPerPiecePrice != null || input.perPiecePrice != null) {
    if (doc.listingType === 'set' && doc.alsoAvailableIndividually) {
      const raw =
        input.numericPerPiecePrice != null
          ? Number(input.numericPerPiecePrice)
          : Number(input.perPiecePrice);
      doc.perPiecePrice = Number.isFinite(raw) ? Math.max(0, raw) : 0;
    } else {
      doc.perPiecePrice = 0;
    }
  }
  if (input.stockQuantity != null) {
    doc.stockQuantity = input.stockQuantity;
    doc.stockStatus = stockStatusFromQuantity(input.stock, input.stockQuantity);
  } else if (input.stock != null) {
    doc.stockStatus = input.stock;
  }
  if (input.isFeatured != null) doc.isFeatured = input.isFeatured;
  if (input.isActive != null) doc.isActive = input.isActive;

  const { deleteFile } = require('./media.service');
  const overlay = resolveOverlay(input);
  if (overlay !== undefined) {
    const nextOverlayUrl = overlay?.url || '';
    const nextOverlayKey = input.overlayKey || overlay?.key || '';
    if (
      doc.overlayKey &&
      String(doc.overlayKey).startsWith('imagekit:') &&
      doc.overlayKey !== nextOverlayKey &&
      doc.overlayImage !== nextOverlayUrl
    ) {
      await deleteFile(doc.overlayKey).catch(() => null);
    }
    doc.overlayImage = nextOverlayUrl;
    doc.overlayKey = nextOverlayKey;
  } else if (input.overlayKey !== undefined) {
    // Allow fixing the ImageKit key without re-uploading the try-on URL
    doc.overlayKey = String(input.overlayKey || '').trim();
  }

  if (input.images !== undefined) {
    const removedKeys = (doc.images || [])
      .map((image) => image.key)
      .filter((key) => String(key || '').startsWith('imagekit:'));
    doc.images = imageDocs(input.images);
    const kept = new Set(doc.images.map((image) => image.key));
    await Promise.all(
      removedKeys
        .filter((key) => !kept.has(key))
        .map((key) => deleteFile(key).catch(() => null)),
    );
    doc.flatImageUrl = doc.images[0]?.url || '';
  } else if (input.image !== undefined || input.coverImageUrl !== undefined) {
    const primaryEntry = imageEntry(input.image) || imageEntry(input.coverImageUrl);
    const primary = primaryEntry?.url || '';
    if (primary) {
      doc.flatImageUrl = primary;
      if (!doc.images.length) {
        doc.images = imageDocs([primaryEntry]);
      } else {
        const currentPrimary = doc.images.find((image) => image.isPrimary) || doc.images[0];
        if (currentPrimary) currentPrimary.url = primary;
      }
    }
  }

  await doc.save();
  return { before, after: presentBangle(doc.toObject(), { admin: true }) };
}

async function softDelete(id) {
  const doc = await Bangle.findOne({ $or: [{ id }, { slug: id }], deletedAt: null });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  const before = presentBangle(doc.toObject(), { admin: true });
  doc.deletedAt = new Date();
  doc.isActive = false;
  await doc.save();
  return { before, after: presentBangle(doc.toObject(), { admin: true }) };
}

async function duplicateBangle(id) {
  const doc = await Bangle.findOne({ $or: [{ id }, { slug: id }] }).lean();
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  return createBangle({
    title: `${doc.title} Copy`,
    brand: doc.brand,
    slug: `${doc.slug}-copy-${randomToken(3).toLowerCase()}`,
    category: doc.category,
    motif: doc.motif,
    finish: doc.finish,
    material: doc.material,
    description: doc.description,
    productCode: doc.productCode,
    numericPrice: doc.price,
    numericMrp: doc.mrp,
    listingType: doc.listingType === 'set' ? 'set' : 'individual',
    pieceCount: doc.pieceCount,
    alsoAvailableIndividually: Boolean(doc.alsoAvailableIndividually),
    numericPerPiecePrice: doc.perPiecePrice,
    bandThickness: doc.bandThickness,
    thicknessPx: doc.thicknessPx,
    palette: doc.palette || {},
    stock: doc.stockStatus,
    stockQuantity: doc.stockQuantity,
    images: (doc.images || []).map((image) => ({ url: image.url, key: image.key || '' })),
    overlayImage: doc.overlayImage ? { url: doc.overlayImage, key: doc.overlayKey || '' } : '',
    isFeatured: false,
    isActive: false,
  });
}

async function bulkBangles({ ids, action }) {
  const updates = {
    activate: { isActive: true },
    deactivate: { isActive: false },
    feature: { isFeatured: true },
    unfeature: { isFeatured: false },
    delete: { deletedAt: new Date(), isActive: false },
  };
  const update = updates[action];
  if (!update) throw new ApiError(400, 'VALIDATION_ERROR', 'Unknown bulk action.');
  const result = await Bangle.updateMany({ id: { $in: ids } }, { $set: update });
  return { matched: result.matchedCount, modified: result.modifiedCount, action };
}

async function addImages(id, files) {
  const doc = await Bangle.findOne({ $or: [{ id }, { slug: id }], deletedAt: null });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  const before = presentBangle(doc.toObject(), { admin: true });
  const media = require('./media.service');
  const stored = [];
  let order = doc.images.length;
  try {
    for (const file of files) {
      const saved = await media.uploadFile(file.buffer, file.originalname, '/bangles', ['bangle']);
      stored.push(saved);
      doc.images.push({
        url: saved.url,
        key: saved.key,
        sortOrder: order,
        isPrimary: doc.images.length === 0 && order === 0,
      });
      order += 1;
    }
  } catch (error) {
    await Promise.all(stored.map((item) => media.deleteFile(item.fileId).catch(() => null)));
    throw error;
  }
  if (!doc.flatImageUrl && doc.images[0]) doc.flatImageUrl = doc.images[0].url;
  await doc.save();
  return { before, after: presentBangle(doc.toObject(), { admin: true }) };
}

async function addImageUrls(id, urls) {
  const doc = await Bangle.findOne({ $or: [{ id }, { slug: id }], deletedAt: null });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  const before = presentBangle(doc.toObject(), { admin: true });
  let order = doc.images.length;
  for (const entry of urls) {
    const parsed = imageEntry(entry);
    if (!parsed) continue;
    doc.images.push({
      url: parsed.url,
      key: parsed.key || '',
      sortOrder: order,
      isPrimary: doc.images.length === 0 && order === 0,
    });
    order += 1;
  }
  if (!doc.flatImageUrl && doc.images[0]) doc.flatImageUrl = doc.images[0].url;
  await doc.save();
  return { before, after: presentBangle(doc.toObject(), { admin: true }) };
}

async function reorderImages(id, order) {
  const doc = await Bangle.findOne({ $or: [{ id }, { slug: id }], deletedAt: null });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  const before = presentBangle(doc.toObject(), { admin: true });
  const explicitPrimary = order.some((entry) => entry.isPrimary);
  const byId = new Map(order.map((entry) => [entry.id, entry]));
  for (const image of doc.images) {
    const change = byId.get(String(image._id));
    if (change) {
      image.sortOrder = change.sortOrder;
      if (explicitPrimary) image.isPrimary = Boolean(change.isPrimary);
    }
  }
  doc.images.sort((a, b) => a.sortOrder - b.sortOrder);
  if (!doc.images.some((image) => image.isPrimary) && doc.images[0]) doc.images[0].isPrimary = true;
  const primary = doc.images.find((image) => image.isPrimary) || doc.images[0];
  if (primary) doc.flatImageUrl = primary.url;
  await doc.save();
  return { before, after: presentBangle(doc.toObject(), { admin: true }) };
}

async function deleteImage(id, imageId) {
  const doc = await Bangle.findOne({ $or: [{ id }, { slug: id }], deletedAt: null });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', `Bangle with ID '${id}' was not found.`);
  const target = doc.images.id(imageId);
  if (!target) throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Image not found.');
  const before = presentBangle(doc.toObject(), { admin: true });
  if (target.key && String(target.key).startsWith('imagekit:')) {
    const { deleteFile } = require('./media.service');
    await deleteFile(target.key).catch(() => null);
  }
  target.deleteOne();
  if (doc.images.length && !doc.images.some((image) => image.isPrimary)) doc.images[0].isPrimary = true;
  const primary = doc.images.find((image) => image.isPrimary) || doc.images[0];
  doc.flatImageUrl = primary ? primary.url : '';
  await doc.save();
  return { before, after: presentBangle(doc.toObject(), { admin: true }) };
}

module.exports = {
  listBangleCategories,
  createBangleCategory,
  updateBangleCategory,
  deleteBangleCategory,
  reorderBangleCategories,
  listBangles,
  getBangle,
  adminList,
  adminGet,
  createBangle,
  updateBangle,
  softDelete,
  duplicateBangle,
  bulkBangles,
  addImages,
  addImageUrls,
  reorderImages,
  deleteImage,
};
