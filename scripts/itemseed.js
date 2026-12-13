const fs = require('fs');
const path = require('path');
const { loadEnv } = require('../config/env');
const { connectDb, disconnectDb } = require('../config/db');
const Category = require('../models/Category');
const Saree = require('../models/Saree');
const catalog = require('../services/catalog.service');
const media = require('../services/media.service');

/**
 * Default item queue seeded when running `node scripts/itemseed.js`.
 * Replace or extend this list, or pass `--file <path/to/items.json>` and `--image <path/to/photo.jpg>`.
 */
const ITEMS = [
  {
    title: 'Dusty Pink • Beige Jamdani Diamond Saree',
    productCode: 'TSDPJDSR',
    codeParts: 'TS • DP • JD • SR',
    collectionLine: 'HERITAGE • ELEGANCE • HANDLOOM',
    description: 'Soft as morning light, woven with tiny diamond dreams.',
    features: [
      { key: 'Body', value: 'Half dusty pink, half beige-cream cotton-silk with small diamond butis' },
      { key: 'Border', value: 'Thin pink border with diamond motif and gold tassels' },
      { key: 'Pallu', value: 'Pink to beige zig-zag ikat temple edge' },
      { key: 'Blouse', value: 'Plain beige-cream blouse to match' },
    ],
    bookingTitle: 'Heritage Saree — Sangrahah Collection',
    codeLegend: 'Tripuraa Sangrahah • Dusty Pink • Jamdani Diamond • Saree',
    footerLine: 'Tripuraa Sangrahah • Heritage Sarees • Custom Lehenga for Girls',
    numericPrice: 0,
    isActive: true,
    localImages: [],
    images: [],
  },
  {
    title: 'Lavender Organza • Silver Sequin Saree',
    productCode: 'TSLVSQSR',
    codeParts: 'TS • LV • SQ • SR',
    collectionLine: 'HERITAGE • ELEGANCE • HANDLOOM',
    description: 'Lilac skies, silver stars, made for evenings that sparkle.',
    features: [
      { key: 'Body', value: 'Light lavender organza with honeycomb weave and small silver stone butis' },
      { key: 'Border', value: 'Heavy silver sequin, bead and thread embroidery with scalloped edge' },
      { key: 'Pallu', value: 'Lavender organza with soft floral print near corner' },
      { key: 'Blouse', value: 'Lavender sequin-work blouse' },
    ],
    bookingTitle: 'Heritage Saree — Sangrahah Collection',
    codeLegend: 'Tripuraa Sangrahah • Lavender • Sequin • Saree',
    footerLine: 'Tripuraa Sangrahah • Heritage Sarees • Custom Lehenga for Girls',
    numericPrice: 0,
    isActive: true,
    localImages: [],
    images: [],
  },
  {
    title: 'Navy Maroon • Peacock Kanchipuram Saree',
    productCode: 'TSNMPCSR',
    codeParts: 'TS • NM • PC • SR',
    collectionLine: 'HERITAGE • ELEGANCE • HANDLOOM',
    description: 'Deep as night, rich as a temple festival.',
    features: [
      { key: 'Body', value: 'Deep maroon-brown silk with dense gold small-diamond zari' },
      { key: 'Border', value: 'Wide gold zari with peacock and temple motifs' },
      { key: 'Pallu', value: 'Navy blue pallu with thin gold lines and gold peacock zari' },
      { key: 'Blouse', value: 'Navy blue blouse with gold zari border' },
    ],
    bookingTitle: 'Heritage Saree — Sangrahah Collection',
    codeLegend: 'Tripuraa Sangrahah • Navy Maroon • Peacock • Saree',
    footerLine: 'Tripuraa Sangrahah • Heritage Sarees • Custom Lehenga for Girls',
    numericPrice: 0,
    isActive: true,
    localImages: [],
    images: [],
  },
];

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function parseArgs(argv) {
  const args = {
    file: '',
    code: '',
    images: [],
    replaceImages: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if ((token === '--file' || token === '-f') && argv[i + 1]) {
      args.file = argv[i + 1];
      i += 1;
    } else if ((token === '--code' || token === '-c') && argv[i + 1]) {
      args.code = String(argv[i + 1]).trim();
      i += 1;
    } else if ((token === '--image' || token === '-i') && argv[i + 1]) {
      args.images.push(argv[i + 1]);
      i += 1;
    } else if (token === '--replace-images') {
      args.replaceImages = true;
    } else if (token === '--dry-run') {
      args.dryRun = true;
    }
  }
  return args;
}

function loadItemsFromFile(filePath) {
  const resolved = path.resolve(filePath);
  const raw = fs.readFileSync(resolved, 'utf8');
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map((entry) => ({
    ...entry,
    localImages: (entry.localImages || []).map((img) =>
      (path.isAbsolute(img) ? img : path.resolve(path.dirname(resolved), img))),
  }));
}

async function resolveDefaultCategory() {
  const firstActive = await Category.findOne({ isActive: true }).sort({ sortOrder: 1 }).lean();
  return firstActive?.id || 'sarees';
}

async function uploadLocalImages(imagePaths) {
  const uploaded = [];
  for (const rawPath of imagePaths) {
    const resolved = path.resolve(rawPath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Image file not found: ${resolved}`);
    }
    const buffer = await fs.promises.readFile(resolved);
    const saved = await media.uploadFile(buffer, path.basename(resolved), '/sarees', ['saree']);
    uploaded.push({ url: saved.url, key: saved.key || '' });
  }
  return uploaded;
}

function normalizePrice(value, fallback = 0) {
  if (value === '' || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

async function upsertSareeItem(rawItem, { defaultCategory, replaceImages = false, dryRun = false }) {
  if (!rawItem?.title || !String(rawItem.title).trim()) {
    throw new Error('Each item requires a non-empty "title".');
  }

  const title = String(rawItem.title).trim();
  const slug = rawItem.slug ? slugify(rawItem.slug) : slugify(title);
  const productCode = String(rawItem.productCode || '').trim();

  const existing = await Saree.findOne({
    $or: [
      { slug },
      ...(productCode ? [{ productCode }] : []),
    ],
  });

  const localImages = Array.isArray(rawItem.localImages) ? rawItem.localImages.filter(Boolean) : [];
  const providedUrls = Array.isArray(rawItem.images) ? rawItem.images.filter(Boolean) : [];

  let nextImages;
  if (existing && !replaceImages && existing.images?.length && !providedUrls.length) {
    // Reuse already-stored images on re-runs unless replacement is explicitly requested
    nextImages = undefined;
  } else if (providedUrls.length || localImages.length) {
    if (dryRun) {
      nextImages = [
        ...providedUrls,
        ...localImages.map((p) => ({ url: `dry-run://${path.basename(p)}`, key: '' })),
      ];
    } else {
      const uploadedLocal = await uploadLocalImages(localImages);
      nextImages = [...uploadedLocal, ...providedUrls];
    }
  }

  const numericPrice = normalizePrice(rawItem.numericPrice ?? rawItem.price, 0);
  const numericMrp = normalizePrice(rawItem.numericMrp ?? rawItem.mrp, 0);

  const payload = {
    title,
    slug,
    brand: rawItem.brand || 'Tripuraa Sangrahah',
    category: rawItem.category || existing?.category || defaultCategory,
    numericPrice,
    numericMrp,
    weave: rawItem.weave ?? existing?.weave ?? '',
    fabric: rawItem.fabric ?? existing?.fabric ?? '',
    zari: rawItem.zari ?? existing?.zari ?? '',
    origin: rawItem.origin ?? existing?.origin ?? '',
    colorTheme: rawItem.colorTheme ?? existing?.colorTheme ?? '',
    description: rawItem.description ?? rawItem.story ?? '',
    productCode,
    codeParts: rawItem.codeParts || '',
    collectionLine: rawItem.collectionLine || '',
    features: Array.isArray(rawItem.features) ? rawItem.features : [],
    bookingTitle: rawItem.bookingTitle || '',
    codeLegend: rawItem.codeLegend || '',
    footerLine: rawItem.footerLine || '',
    stock: rawItem.stock || existing?.stockStatus || 'In Stock',
    stockQuantity: rawItem.stockQuantity ?? existing?.stockQuantity ?? 1,
    isFeatured: rawItem.isFeatured ?? existing?.isFeatured ?? false,
    isActive: rawItem.isActive !== false,
    ...(nextImages ? { images: nextImages, image: nextImages[0] } : {}),
  };

  if (dryRun) {
    return {
      action: existing ? 'would-update' : 'would-create',
      saree: { ...payload, id: existing?.id || 'dry-run' },
    };
  }

  if (existing) {
    if (existing.deletedAt) {
      existing.deletedAt = null;
      await existing.save();
    }
    const updated = await catalog.updateSaree(existing.id, payload);
    return { action: 'updated', saree: updated.after };
  }

  const created = await catalog.createSaree(payload);
  return { action: 'created', saree: created };
}

async function runItemSeed(options = {}) {
  const args = options.argv ? parseArgs(options.argv) : options;
  let baseItems = args.file ? loadItemsFromFile(args.file) : ITEMS.map((item) => ({ ...item }));

  if (args.code) {
    const needle = String(args.code).trim().toLowerCase();
    baseItems = baseItems.filter((item) => String(item.productCode || '').trim().toLowerCase() === needle);
    if (!baseItems.length) {
      throw new Error(`No item found with productCode "${args.code}".`);
    }
  }

  if (args.images?.length && baseItems.length > 0) {
    if (baseItems.length > 1) {
      throw new Error('Pass --code <productCode> (or a single-item --file) when attaching --image.');
    }
    baseItems[0] = {
      ...baseItems[0],
      localImages: [...(baseItems[0].localImages || []), ...args.images],
    };
  }

  const defaultCategory = await resolveDefaultCategory();
  const results = [];

  for (const item of baseItems) {
    const res = await upsertSareeItem(item, {
      defaultCategory,
      replaceImages: Boolean(args.replaceImages),
      dryRun: Boolean(args.dryRun),
    });
    results.push(res);
  }

  return results;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  loadEnv();
  await connectDb();
  try {
    const results = await runItemSeed(args);
    for (const { action, saree } of results) {
      console.log(
        `[${action}] id=${saree.id} code=${saree.productCode || '-'} slug=${saree.slug} price=${saree.price || saree.numericPrice} image=${saree.image || 'none'}`,
      );
    }
  } finally {
    await disconnectDb();
  }
}

if (require.main === module) {
  main()
    .then(() => {
      process.exit(0);
    })
    .catch((error) => {
      console.error('itemseed failed:', error.message);
      process.exit(1);
    });
}

module.exports = {
  ITEMS,
  parseArgs,
  runItemSeed,
  upsertSareeItem,
};
