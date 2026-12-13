const { ApiError } = require('../utils/ApiError');
const { pageMeta } = require('../utils/pagination');
const Bangle = require('../models/Bangle');
const BangleStudioLook = require('../models/BangleStudioLook');
const BangleStudioEvent = require('../models/BangleStudioEvent');
const BangleStudioSummary = require('../models/BangleStudioSummary');

function signatureOf(skinToneId, stackIds) {
  return `${skinToneId}|${stackIds.join(',')}`;
}

function leadTitle(rows, stackIds) {
  const first = rows.find((row) => row.id === stackIds[0]);
  if (!first) return 'Wrist stack';
  if (stackIds.length === 1) {
    if (first.listingType === 'set') {
      const n = Number(first.pieceCount) || 2;
      return `${first.title} (set of ${n})`;
    }
    return first.title;
  }
  return `${first.title} +${stackIds.length - 1}`;
}

/**
 * Accept either legacy stackIds or full slots with optional wrist placement.
 */
function normalizeSlots(input) {
  if (Array.isArray(input.slots) && input.slots.length > 0) {
    return input.slots.slice(0, 9).map((slot) => {
      const next = { bangleId: String(slot.bangleId) };
      if (slot.wearMode === 'piece' || slot.wearMode === 'set') {
        next.wearMode = slot.wearMode;
      }
      if (typeof slot.wristX === 'number' && Number.isFinite(slot.wristX)) {
        next.wristX = slot.wristX;
      }
      if (typeof slot.wristY === 'number' && Number.isFinite(slot.wristY)) {
        next.wristY = slot.wristY;
      }
      return next;
    });
  }
  return (input.stackIds || []).slice(0, 9).map((id) => ({ bangleId: String(id) }));
}

async function loadStack(stackIds) {
  const rows = await Bangle.find({ id: { $in: stackIds }, deletedAt: null, isActive: true }).lean();
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (stackIds.some((id) => !byId.has(id))) {
    throw new ApiError(400, 'UNKNOWN_BANGLE', 'One of these bangles is not in the catalog.');
  }
  return stackIds.map((id) => byId.get(id));
}

function briefBangle(row) {
  const image = [...(row.images || [])].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))[0];
  const listingType = row.listingType === 'set' ? 'set' : 'individual';
  const pieceCountRaw = Number(row.pieceCount);
  const pieceCount =
    listingType === 'set'
      ? Math.min(24, Math.max(2, Number.isFinite(pieceCountRaw) ? pieceCountRaw : 2))
      : 1;
  const alsoAvailableIndividually =
    listingType === 'set' && Boolean(row.alsoAvailableIndividually);
  return {
    id: row.id,
    title: row.title,
    category: row.category || '',
    numericPrice: Number(row.price) || 0,
    image: image?.url || row.flatImageUrl || '',
    overlayImage: row.overlayImage || '',
    listingType,
    isSet: listingType === 'set',
    pieceCount,
    alsoAvailableIndividually,
    numericPerPiecePrice:
      alsoAvailableIndividually ? Number(row.perPiecePrice) || 0 : 0,
  };
}

function presentLook(doc, rows) {
  const byId = new Map((rows || []).map((row) => [row.id, row]));
  const stackIds = doc.stackIds || [];
  const slots = Array.isArray(doc.slots) && doc.slots.length
    ? doc.slots
    : stackIds.map((id) => ({ bangleId: id }));
  return {
    id: String(doc._id),
    signature: doc.signature,
    title: doc.title,
    stackIds,
    slots,
    skinToneId: doc.skinToneId,
    createdAt: doc.createdAt,
    bangles: stackIds.map((id) => byId.get(id)).filter(Boolean).map(briefBangle),
  };
}

async function presentLooks(docs) {
  const ids = [...new Set(docs.flatMap((doc) => doc.stackIds || []))];
  const rows = ids.length ? await Bangle.find({ id: { $in: ids } }).lean() : [];
  return docs.map((doc) => presentLook(doc, rows));
}

async function rememberCustomer(user, extra) {
  await BangleStudioSummary.findOneAndUpdate(
    { userId: user._id },
    {
      $setOnInsert: { userId: user._id },
      $set: {
        name: user.fullName || '',
        phone: user.phone || '',
        email: user.email || '',
        ...extra.set,
      },
      ...(extra.inc ? { $inc: extra.inc } : {}),
    },
    { upsert: true },
  );
}

async function listLooks(user) {
  const docs = await BangleStudioLook.find({ userId: user._id }).sort({ createdAt: -1 }).limit(40);
  return { looks: await presentLooks(docs) };
}

async function saveLook(user, input) {
  const slots = normalizeSlots(input);
  const stackIds = slots.map((slot) => slot.bangleId);
  const rows = await loadStack(stackIds);
  const signature = signatureOf(input.skinToneId, stackIds);
  const existing = await BangleStudioLook.findOne({ userId: user._id, signature });
  if (existing) {
    // Refresh placement if the same set of bangles is saved again
    existing.slots = slots;
    existing.stackIds = stackIds;
    existing.skinToneId = input.skinToneId || existing.skinToneId;
    if (input.title) existing.title = input.title;
    await existing.save();
    return { created: false, look: presentLook(existing, rows) };
  }
  const title = input.title || leadTitle(rows, stackIds);
  const doc = await BangleStudioLook.create({
    userId: user._id,
    signature,
    title,
    stackIds,
    slots,
    skinToneId: input.skinToneId,
  });
  await BangleStudioEvent.create({
    userId: user._id,
    type: 'save',
    stackIds,
    slots,
    stackSize: stackIds.length,
    skinToneId: input.skinToneId,
    category: rows[0]?.category || '',
  });
  await rememberCustomer(user, {
    set: {
      lastVisitAt: new Date(),
      lastStackSize: stackIds.length,
      favoriteCategory: rows[0]?.category || '',
    },
    inc: { looksSaved: 1 },
  });
  return { created: true, look: presentLook(doc, rows) };
}

async function deleteLook(user, lookId) {
  const doc = await BangleStudioLook.findOne({ _id: lookId, userId: user._id });
  if (!doc) throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'That wrist look was not found.');
  await doc.deleteOne();
  await BangleStudioEvent.create({
    userId: user._id,
    type: 'unsave',
    stackIds: doc.stackIds,
    slots: doc.slots || [],
    stackSize: doc.stackIds.length,
    skinToneId: doc.skinToneId,
  });
  const summary = await BangleStudioSummary.findOne({ userId: user._id });
  if (summary && summary.looksSaved > 0) {
    summary.looksSaved -= 1;
    summary.name = user.fullName || summary.name;
    summary.phone = user.phone || summary.phone;
    summary.email = user.email || summary.email;
    await summary.save();
  }
  return { deleted: true };
}

async function recordSession(user, input) {
  const slots = normalizeSlots(input);
  const stackIds = slots.map((slot) => slot.bangleId);
  const rows = await loadStack(stackIds);
  await BangleStudioEvent.create({
    userId: user._id,
    type: 'session',
    stackIds,
    slots,
    stackSize: stackIds.length,
    skinToneId: input.skinToneId,
    category: rows[0]?.category || '',
  });
  await rememberCustomer(user, {
    set: {
      lastVisitAt: new Date(),
      lastStackSize: stackIds.length,
      favoriteCategory: rows[0]?.category || '',
    },
    inc: { sessions: 1 },
  });
  return { recorded: true, stackSize: stackIds.length };
}

function presentSummary(row) {
  return {
    userId: String(row.userId),
    name: row.name || 'Customer',
    phone: row.phone || '',
    email: row.email || '',
    sessions: row.sessions || 0,
    looksSaved: row.looksSaved || 0,
    lastStackSize: row.lastStackSize || 0,
    favoriteCategory: row.favoriteCategory || '',
    lastVisitAt: row.lastVisitAt || null,
  };
}

function summaryFilter(search) {
  if (!search) return {};
  const term = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    $or: ['name', 'phone', 'email'].map((field) => ({ [field]: { $regex: term, $options: 'i' } })),
  };
}

async function totals() {
  const [customers, sessions, looks, stack] = await Promise.all([
    BangleStudioSummary.countDocuments(),
    BangleStudioEvent.countDocuments({ type: 'session' }),
    BangleStudioLook.countDocuments(),
    BangleStudioLook.aggregate([
      { $group: { _id: null, size: { $avg: { $size: '$stackIds' } } } },
    ]),
  ]);
  const averageStack = stack[0]?.size ? Math.round(stack[0].size * 10) / 10 : 0;
  return { customers, sessions, looksSaved: looks, averageStack };
}

async function popularBangles() {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const ranked = await BangleStudioEvent.aggregate([
    { $match: { type: { $in: ['session', 'save'] }, createdAt: { $gte: since } } },
    { $unwind: '$stackIds' },
    { $group: { _id: '$stackIds', timesStacked: { $sum: 1 } } },
    { $sort: { timesStacked: -1 } },
    { $limit: 6 },
  ]);
  if (!ranked.length) return [];
  const rows = await Bangle.find({ id: { $in: ranked.map((row) => row._id) } }).lean();
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ranked.map((row) => ({
    id: row._id,
    title: byId.get(row._id)?.title || row._id,
    category: byId.get(row._id)?.category || '',
    listingType: byId.get(row._id)?.listingType === 'set' ? 'set' : 'individual',
    pieceCount: byId.get(row._id)?.pieceCount || 1,
    timesStacked: row.timesStacked,
  }));
}

async function adminOverview(query) {
  const filter = summaryFilter(query.search);
  const page = query.page;
  const limit = query.limit;
  const [rows, total, headline, popular] = await Promise.all([
    BangleStudioSummary.find(filter).sort({ lastVisitAt: -1 }).skip((page - 1) * limit).limit(limit),
    BangleStudioSummary.countDocuments(filter),
    totals(),
    popularBangles(),
  ]);
  return {
    totals: headline,
    popular,
    items: rows.map(presentSummary),
    ...pageMeta(page, limit, total),
  };
}

async function adminCustomer(userId) {
  const summary = await BangleStudioSummary.findOne({ userId });
  if (!summary) throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'This customer has not used the bangle studio.');
  const looks = await BangleStudioLook.find({ userId }).sort({ createdAt: -1 }).limit(20);
  return { summary: presentSummary(summary), looks: await presentLooks(looks) };
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

async function exportCsv(query) {
  const rows = await BangleStudioSummary.find(summaryFilter(query.search)).sort({ lastVisitAt: -1 }).limit(1000);
  const header = ['Name', 'Phone', 'Email', 'Sessions', 'Looks saved', 'Last stack', 'Last visit'];
  const lines = rows.map((row) => [
    row.name,
    row.phone,
    row.email,
    row.sessions || 0,
    row.looksSaved || 0,
    row.lastStackSize || 0,
    row.lastVisitAt ? new Date(row.lastVisitAt).toISOString() : '',
  ].map(csvCell).join(','));
  return [header.join(','), ...lines].join('\n');
}

module.exports = {
  listLooks,
  saveLook,
  deleteLook,
  recordSession,
  adminOverview,
  adminCustomer,
  exportCsv,
};
