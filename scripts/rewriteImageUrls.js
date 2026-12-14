const mongoose = require('mongoose');
const { connectDb, disconnectDb } = require('../config/db');

// Public Cloudflare R2 host. The folder and file name from each ImageKit link are kept.
const PUBLIC_BASE = 'https://pub-53f78a1bde774eb78ce15709728541a6.r2.dev';

// Audit rows remember what an admin changed. Leave that history alone.
const SKIP = new Set(['auditlogs']);

function toR2Url(url) {
  const value = typeof url === 'string' ? url.trim() : '';
  if (!value || !/^https?:\/\/ik\.imagekit\.io\//i.test(value)) return value;
  try {
    const parsed = new URL(value);
    const parts = parsed.pathname.split('/').filter(Boolean);
    // First piece is the ImageKit account id, not a folder in the bucket.
    parts.shift();
    if (!parts.length) return value;
    return `${PUBLIC_BASE.replace(/\/+$/, '')}/${parts.join('/')}`;
  } catch {
    return value;
  }
}

function isSpecial(value) {
  return Boolean(value && (value instanceof Date || value._bsontype || Buffer.isBuffer(value)));
}

function collectUpdates(value, path, updates) {
  if (typeof value === 'string') {
    const next = toR2Url(value);
    if (next !== value) updates.push({ path, from: value, to: next });
    return;
  }
  if (isSpecial(value)) return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectUpdates(item, path ? `${path}.${index}` : String(index), updates));
    return;
  }
  if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, child]) => {
      if (!path && key === '_id') return;
      collectUpdates(child, path ? `${path}.${key}` : key, updates);
    });
  }
}

async function main() {
  const apply = process.argv.includes('--apply');

  await connectDb({ retries: 1 });
  const listed = await mongoose.connection.db.listCollections().toArray();
  const names = listed
    .map((item) => item.name)
    .filter((name) => !name.startsWith('system.') && !SKIP.has(name))
    .sort();

  let documents = 0;
  let urls = 0;
  const samples = [];

  for (const name of names) {
    const collection = mongoose.connection.db.collection(name);
    // A text search misses URLs nested inside arrays, so each document is read once.
    const docs = collection.find({});
    let collectionDocs = 0;
    let collectionUrls = 0;
    for await (const doc of docs) {
      const updates = [];
      collectUpdates(doc, '', updates);
      if (!updates.length) continue;
      collectionDocs += 1;
      collectionUrls += updates.length;
      updates.forEach((update) => {
        if (samples.length < 5) samples.push({ collection: name, ...update });
      });
      if (apply) {
        const $set = Object.fromEntries(updates.map((update) => [update.path, update.to]));
        await collection.updateOne({ _id: doc._id }, { $set });
      }
    }
    if (collectionDocs) {
      documents += collectionDocs;
      urls += collectionUrls;
      console.log(`${name}: ${collectionDocs} documents, ${collectionUrls} links`);
    }
  }

  console.log(apply ? 'Updated.' : 'Preview only. Run with --apply to write these changes.');
  console.log(`Documents: ${documents}`);
  console.log(`Links: ${urls}`);
  samples.forEach((sample) => {
    console.log(`\n${sample.collection} ${sample.path}`);
    console.log(`  from ${sample.from}`);
    console.log(`  to   ${sample.to}`);
  });
  if (!urls) console.log('No ImageKit links were found.');
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDb().catch(() => {});
  });
