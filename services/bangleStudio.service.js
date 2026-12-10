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
  if (stackIds.length === 1) return first.title;
  return `${first.title} +${stackIds.length - 1}`;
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
  return {
    id: row.id,
    title: row.title,
    category: row.category || '',
    numericPrice: Number(row.price) || 0,
    image: image?.url || row.flatImageUrl || '',
  };
}

function presentLook(doc, rows) {
  const byId = new Map((rows || []).map((row) => [row.id, row]));
  return {
    id: String(doc._id),
    signature: doc.signature,
    title: doc.title,
    stackIds: doc.stackIds,
    skinToneId: doc.skinToneId,
    createdAt: doc.createdAt,
    bangles: (doc.stackIds || []).map((id) => byId.get(id)).filter(Boolean).map(briefBangle),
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
  const rows = await loadStack(input.stackIds);
  const signature = signatureOf(input.skinToneId, input.stackIds);
  const existing = await BangleStudioLook.findOne({ userId: user._id, signature });
  if (existing) {
    return { created: false, look: presentLook(existing, rows) };
  }
  const title = input.title || leadTitle(rows, input.stackIds);
  const doc = await BangleStudioLook.create({
    userId: user._id,
    signature,
    title,
    stackIds: input.stackIds,
    skinToneId: input.skinToneId,
  });
  await BangleStudioEvent.create({
    userId: user._id,
    type: 'save',
    stackIds: input.stackIds,
    stackSize: input.stackIds.length,
    skinToneId: input.skinToneId,
    category: rows[0]?.category || '',
  });
  await rememberCustomer(user, {
    set: {
      lastVisitAt: new Date(),
      lastStackSize: input.stackIds.length,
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
  const rows = await loadStack(input.stackIds);
  await BangleStudioEvent.create({
    userId: user._id,
    type: 'session',
    stackIds: input.stackIds,
    stackSize: input.stackIds.length,
    skinToneId: input.skinToneId,
    category: rows[0]?.category || '',
  });
  await rememberCustomer(user, {
    set: {
      lastVisitAt: new Date(),
      lastStackSize: input.stackIds.length,
      favoriteCategory: rows[0]?.category || '',
    },
    inc: { sessions: 1 },
  });
  return { recorded: true, stackSize: input.stackIds.length };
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
