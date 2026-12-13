const { formatInr } = require('./price');

// The phone image loader trusts the .jpg ending. ImageKit otherwise answers
// with a WebP file, and the card stays blank. Ask for a JPEG the phone can draw.
function catalogImageUrl(url, admin) {
  if (admin || typeof url !== 'string' || !/^https?:\/\/ik\.imagekit\.io\//.test(url)) return url || '';
  if (/[?&]tr=[^#]*f-jpg/.test(url)) return url;
  if (/[?&]tr=/.test(url)) return url.replace(/([?&]tr=)/, '$1f-jpg,');
  const join = url.includes('?') ? '&' : '?';
  return `${url}${join}tr=f-jpg,w-900,c-at_max,q-80`;
}

function cleanFeatures(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => ({
      key: String(item?.key || '').trim().slice(0, 80),
      value: String(item?.value || '').trim().slice(0, 500),
    }))
    .filter((item) => item.key && item.value)
    .slice(0, 40);
}

function legacyLinesFromFeatures(features) {
  const find = (name) => {
    const found = features.find((item) => item.key.toLowerCase() === name);
    return found ? found.value : '';
  };
  return {
    body: find('body'),
    border: find('border'),
    pallu: find('pallu'),
    blouse: find('blouse'),
  };
}

function featuresForRead(doc) {
  const stored = cleanFeatures(doc.features);
  if (stored.length) return stored;
  return cleanFeatures([
    { key: 'Body', value: doc.body },
    { key: 'Border', value: doc.border },
    { key: 'Pallu', value: doc.pallu },
    { key: 'Blouse', value: doc.blouse },
  ]);
}

function presentSaree(doc, { admin = false } = {}) {
  const images = [...(doc.images || [])].sort((a, b) => {
    if (Boolean(a.isPrimary) !== Boolean(b.isPrimary)) return a.isPrimary ? -1 : 1;
    return (a.sortOrder || 0) - (b.sortOrder || 0);
  });
  const primary = images.find((image) => image.isPrimary) || images[0];
  const imageUrl = catalogImageUrl(primary?.url || doc.flatImageUrl || '', admin);
  const payload = {
    id: doc.id,
    slug: doc.slug,
    brand: doc.brand,
    title: doc.title,
    price: formatInr(doc.price),
    numericPrice: doc.price,
    mrp: Number(doc.mrp) > Number(doc.price) ? formatInr(doc.mrp) : '',
    numericMrp: Number(doc.mrp) || 0,
    category: doc.category,
    weave: doc.weave,
    fabric: doc.fabric,
    zari: doc.zari,
    origin: doc.origin,
    colorTheme: doc.colorTheme,
    description: doc.description,
    productCode: doc.productCode || '',
    codeParts: doc.codeParts || '',
    collectionLine: doc.collectionLine || '',
    body: doc.body || '',
    border: doc.border || '',
    pallu: doc.pallu || '',
    blouse: doc.blouse || '',
    features: featuresForRead(doc),
    bookingTitle: doc.bookingTitle || '',
    codeLegend: doc.codeLegend || '',
    footerLine: doc.footerLine || '',
    stock: doc.stockStatus,
    stockQuantity: doc.stockQuantity,
    images: images.map((image) => ({
      id: String(image._id),
      url: catalogImageUrl(image.url, admin),
      key: admin ? (image.key || '') : undefined,
      sortOrder: image.sortOrder,
      isPrimary: Boolean(image.isPrimary),
    })),
    image: imageUrl,
    tryOnImage: catalogImageUrl(doc.defaultTryOnImageUrl || primary?.url || doc.flatImageUrl || '', admin) || imageUrl,
    isFeatured: doc.isFeatured,
    isActive: doc.isActive,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
  if (admin) payload.deletedAt = doc.deletedAt || null;
  return payload;
}

function presentCategory(doc) {
  return {
    id: doc.id,
    label: doc.label,
    image: doc.coverImageUrl,
    coverImageUrl: doc.coverImageUrl,
    sortOrder: doc.sortOrder,
    order: doc.sortOrder,
    isActive: doc.isActive,
  };
}

function presentBangle(doc, { admin = false } = {}) {
  const images = [...(doc.images || [])].sort((a, b) => {
    if (Boolean(a.isPrimary) !== Boolean(b.isPrimary)) return a.isPrimary ? -1 : 1;
    return (a.sortOrder || 0) - (b.sortOrder || 0);
  });
  const primary = images.find((image) => image.isPrimary) || images[0];
  const imageUrl = catalogImageUrl(primary?.url || doc.flatImageUrl || '', admin);
  const priceNum = Number(doc.price) || 0;
  const mrpNum = Number(doc.mrp) || 0;
  const overlayUrl = doc.overlayImage || '';
  const stockQty = doc.stockQuantity == null ? 1 : Number(doc.stockQuantity);
  const listingType = doc.listingType === 'set' ? 'set' : 'individual';
  const pieceCountRaw = Number(doc.pieceCount);
  const pieceCount =
    listingType === 'set'
      ? Math.min(24, Math.max(2, Number.isFinite(pieceCountRaw) && pieceCountRaw >= 2 ? pieceCountRaw : 2))
      : 1;
  const alsoAvailableIndividually =
    listingType === 'set' && Boolean(doc.alsoAvailableIndividually);
  const perPieceNum =
    alsoAvailableIndividually && Number(doc.perPiecePrice) > 0
      ? Number(doc.perPiecePrice)
      : 0;
  const payload = {
    id: doc.id,
    slug: doc.slug,
    brand: doc.brand || 'Tripuraa Sangrahah',
    title: doc.title,
    productType: 'bangle',
    listingType,
    isSet: listingType === 'set',
    pieceCount,
    alsoAvailableIndividually,
    price: priceNum > 0 ? formatInr(priceNum) : '',
    numericPrice: priceNum,
    mrp: mrpNum > priceNum ? formatInr(mrpNum) : '',
    numericMrp: mrpNum,
    perPiecePrice: perPieceNum > 0 ? formatInr(perPieceNum) : '',
    numericPerPiecePrice: perPieceNum,
    category: doc.category || 'kada',
    motif: doc.motif || 'temple',
    finish: doc.finish || '',
    material: doc.material || '',
    description: doc.description || '',
    productCode: doc.productCode || '',
    bandThickness: doc.bandThickness || 'medium',
    thicknessPx: Number(doc.thicknessPx) || 10.5,
    palette: doc.palette || {},
    stock: doc.stockStatus || (stockQty <= 0 ? 'Out of Stock' : stockQty <= 2 ? `${stockQty} Left in Stock` : 'In Stock'),
    stockQuantity: stockQty,
    inStock: Boolean(doc.isActive !== false && stockQty > 0),
    images: images.map((image) => ({
      id: String(image._id),
      url: catalogImageUrl(image.url, admin),
      key: admin ? (image.key || '') : undefined,
      sortOrder: image.sortOrder,
      isPrimary: Boolean(image.isPrimary),
    })),
    image: imageUrl,
    coverImageUrl: imageUrl,
    overlayImage: overlayUrl,
    tryOnOverlayUrl: overlayUrl,
    overlayKey: admin ? (doc.overlayKey || '') : undefined,
    isFeatured: Boolean(doc.isFeatured),
    isActive: doc.isActive !== false,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
  if (admin) payload.deletedAt = doc.deletedAt || null;
  return payload;
}

function presentBangleCategory(doc, itemCount = null) {
  const slug = doc.slug || doc.id;
  return {
    id: doc.id,
    slug,
    label: doc.label,
    icon: doc.icon || 'ellipse-outline',
    image: doc.coverImageUrl || '',
    coverImageUrl: doc.coverImageUrl || '',
    sortOrder: doc.sortOrder ?? 0,
    order: doc.sortOrder ?? 0,
    isActive: doc.isActive !== false,
    ...(itemCount != null ? { itemCount } : {}),
  };
}

module.exports = {
  presentSaree,
  presentCategory,
  presentBangle,
  presentBangleCategory,
  cleanFeatures,
  legacyLinesFromFeatures,
};