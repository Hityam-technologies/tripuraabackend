jest.mock('../config/imagekit', () => ({
  getImageKit: jest.fn(),
  assertImageKitConfigured: jest.fn(),
}));

process.env.IMAGEKIT_PUBLIC_KEY = 'public_test';
process.env.IMAGEKIT_PRIVATE_KEY = 'private_test';
process.env.IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/test';

const request = require('supertest');
const { resetEnvCache } = require('../config/env');

resetEnvCache();

const { createApp } = require('../app');
const imagekit = require('../config/imagekit');
const AuditLog = require('../models/AuditLog');
const BangleCategory = require('../models/BangleCategory');
const Category = require('../models/Category');
const { ensureBanglesSetup } = require('../services/catalog.service');
const { createVerifiedUser, createAdminSession, auth } = require('./helpers/authHelpers');

const app = createApp();
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const upload = jest.fn();
const deleteFile = jest.fn();
const moveFile = jest.fn();
const url = jest.fn();

describe('bangles catalog, R2 /bangles folder & full commerce flow', () => {
  beforeEach(() => {
    let count = 0;
    upload.mockReset();
    upload.mockImplementation(async ({ fileName, folder }) => {
      count += 1;
      return {
        fileId: `bfile${String(count).padStart(4, '0')}`,
        name: fileName,
        url: `https://ik.imagekit.io/test${folder}/${fileName}`,
        thumbnailUrl: `https://ik.imagekit.io/test/thumb${folder}/${fileName}`,
      };
    });
    deleteFile.mockReset();
    deleteFile.mockResolvedValue({});
    moveFile.mockReset();
    moveFile.mockResolvedValue({});
    url.mockReset();
    url.mockImplementation(({ path, src, transformation }) => {
      const base = src || `https://ik.imagekit.io/test${path}`;
      return `${base}?tr=${transformation?.[0]?.width || 'auto'}`;
    });
    imagekit.getImageKit.mockReturnValue({
      upload,
      deleteFile,
      moveFile,
      url,
      getAuthenticationParameters: () => ({ token: 't', expire: 1, signature: 's' }),
    });
  });

  test('uploads bangle photos to the bangles folder and cleans up replaced images', async () => {
    const customer = await createVerifiedUser(app);
    const blocked = await request(app)
      .post('/api/v1/media/upload/bangle')
      .set(auth(customer.token))
      .attach('images', png, 'bangle.png');
    expect(blocked.status).toBe(403);

    const admin = await createAdminSession(app);
    const multi = await request(app)
      .post('/api/v1/media/upload/bangle')
      .set(auth(admin.token))
      .attach('images', png, 'one.png')
      .attach('images', png, 'two.png');
    expect(multi.status).toBe(201);
    expect(multi.body.data.images).toHaveLength(2);
    expect(multi.body.data.images[0].url).toContain('/uploads/bangles/');
    expect(multi.body.data.images[0].key).toMatch(/^bangles\//);
    expect(upload).not.toHaveBeenCalled();

    const single = await request(app)
      .post('/api/v1/media/upload/image')
      .query({ folder: 'bangles' })
      .set(auth(admin.token))
      .attach('image', png, 'overlay.png');
    expect(single.status).toBe(201);
    expect(single.body.data.url).toContain('/uploads/bangles/');
    expect(single.body.data.key).toMatch(/^bangles\//);

    const created = await request(app)
      .post('/api/v1/admin/bangles')
      .set(auth(admin.token))
      .send({
        title: 'Temple Gold Kada',
        category: 'kada',
        motif: 'temple',
        bandThickness: 'kada',
        numericPrice: 6500,
        images: [multi.body.data.images[0]],
        overlayImage: single.body.data.url,
        stockQuantity: 3,
      });
    expect(created.status).toBe(201);
    const bangleId = created.body.data.id;

    const { LocalStorage } = require('../services/storage/local.storage');
    const removed = jest.spyOn(LocalStorage.prototype, 'delete');
    try {
      const updated = await request(app)
        .put(`/api/v1/admin/bangles/${bangleId}`)
        .set(auth(admin.token))
        .send({ images: [multi.body.data.images[1]] });
      expect(updated.status).toBe(200);
      expect(removed).toHaveBeenCalledWith(multi.body.data.images[0].key);
    } finally {
      removed.mockRestore();
    }
  });

  test('supports admin bangle CRUD, bangle categories, public filtering, wishlist, cart, order, enquiry & billing', async () => {
    const admin = await createAdminSession(app);
    const customer = await createVerifiedUser(app);

    const catRes = await request(app)
      .post('/api/v1/admin/bangle-categories')
      .set(auth(admin.token))
      .send({ id: 'kada', label: 'Kada', icon: 'ellipse-outline', isActive: true });
    expect(catRes.status).toBe(201);

    await request(app)
      .post('/api/v1/admin/bangle-categories')
      .set(auth(admin.token))
      .send({ id: 'kundan', label: 'Kundan', icon: 'diamond-outline', isActive: true });

    const created = await request(app)
      .post('/api/v1/admin/bangles')
      .set(auth(admin.token))
      .send({
        title: 'Lakshmi Nakshi Kada',
        category: 'kada',
        motif: 'temple',
        bandThickness: 'kada',
        thicknessPx: 14,
        numericPrice: 8500,
        productCode: 'TSLKBGL',
        material: 'Temple Gold Finish',
        description: 'Hand-carved temple nakshi kada.',
        stockQuantity: 2,
        images: [{ url: 'https://ik.imagekit.io/test/bangles/kada.jpg' }],
        overlayImage: 'https://ik.imagekit.io/test/bangles/kada-strip.png',
        isFeatured: true,
        isActive: true,
      });
    expect(created.status).toBe(201);
    const kadaId = created.body.data.id;
    expect(kadaId).toMatch(/^bangle-/);

    const oosRes = await request(app)
      .post('/api/v1/admin/bangles')
      .set(auth(admin.token))
      .send({
        title: 'Royal Kundan Pair',
        category: 'kundan',
        motif: 'kundan',
        numericPrice: 4200,
        stockQuantity: 0,
        isActive: true,
      });
    expect(oosRes.status).toBe(201);
    const oosId = oosRes.body.data.id;

    // Public catalog endpoints
    const pubCats = await request(app).get('/api/v1/bangle-categories');
    expect(pubCats.status).toBe(200);
    expect(pubCats.body.data.map((c) => c.id)).toEqual(['kada', 'kundan']);

    const filtered = await request(app).get('/api/v1/bangles?category=kada&search=Nakshi');
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.items.map((b) => b.id)).toEqual([kadaId]);
    expect(filtered.body.data.items[0].productType).toBe('bangle');
    expect(filtered.body.data.items[0].image).toContain('f-jpg');
    expect(filtered.body.data.items[0].overlayImage).toBe('https://ik.imagekit.io/test/bangles/kada-strip.png');

    const detail = await request(app).get(`/api/v1/bangles/${kadaId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.productCode).toBe('TSLKBGL');

    // Wishlist works for bangles
    const wishAdd = await request(app)
      .post(`/api/v1/users/me/wishlist/${kadaId}`)
      .set(auth(customer.token));
    expect(wishAdd.status).toBe(201);
    expect(wishAdd.body.data.productType).toBe('bangle');

    const wishList = await request(app)
      .get('/api/v1/users/me/wishlist')
      .set(auth(customer.token));
    expect(wishList.status).toBe(200);
    expect(wishList.body.data.bangleIds).toEqual([kadaId]);

    // Cart + out-of-stock guard + checkout order
    const oosCart = await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: oosId, quantity: 1 });
    expect(oosCart.status).toBe(409);

    const addCart = await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: kadaId, quantity: 1 });
    expect(addCart.status).toBe(200);
    expect(addCart.body.data.items[0].productType).toBe('bangle');
    expect(addCart.body.data.subtotal).toBe(8500);

    const orderRes = await request(app)
      .post('/api/v1/orders')
      .set(auth(customer.token))
      .send({
        paymentMethod: 'COD',
        shippingAddress: {
          fullName: 'Asha Rao',
          phone: '+91 9876543210',
          addressLine1: 'Plot 12, Banjara Hills',
          city: 'Hyderabad',
          state: 'Telangana',
          postalCode: '500034',
        },
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.data.items[0].productId).toBe(kadaId);
    expect(orderRes.body.data.items[0].productType).toBe('bangle');
    expect(orderRes.body.data.totalAmount).toBe(8500);

    // Enquiries work for bangles
    const enqRes = await request(app)
      .post('/api/v1/orders/enquiry')
      .set(auth(customer.token))
      .send({ sareeId: kadaId, message: 'Do you have bridal pairing options?' });
    expect(enqRes.status).toBe(201);
    expect(enqRes.body.data.sareeTitle).toBe('Lakshmi Nakshi Kada');

    // Admin user detail includes wishlisted bangles and bangle enquiry titles
    await ensureBanglesSetup();
    const userDetail = await request(app)
      .get(`/api/v1/admin/users/${customer.user.id}`)
      .set(auth(admin.token));
    expect(userDetail.status).toBe(200);
    expect(userDetail.body.data.wishlistCount).toBe(1);
    expect(userDetail.body.data.wishlistSarees[0].id).toBe(kadaId);
    expect(userDetail.body.data.wishlistSarees[0].productType).toBe('bangle');
    expect(userDetail.body.data.enquiries[0].title).toBe('Lakshmi Nakshi Kada');

    // Dashboard stats count bangles and include Bangles category breakdown
    const dashStats = await request(app)
      .get('/api/v1/admin/dashboard/stats')
      .set(auth(admin.token));
    expect(dashStats.status).toBe(200);
    expect(dashStats.body.data.counts.totalBangles).toBeGreaterThanOrEqual(2);
    const banglesBreakdown = dashStats.body.data.trends.categoryBreakdown.find(
      (entry) => entry.category === 'Bangles',
    );
    expect(banglesBreakdown).toBeTruthy();
    expect(banglesBreakdown.count).toBeGreaterThanOrEqual(2);
    expect(banglesBreakdown.value).toBeGreaterThanOrEqual(12700);

    // Duplicate + bulk deactivate + delete audit trail
    const dup = await request(app)
      .post(`/api/v1/admin/bangles/${kadaId}/duplicate`)
      .set(auth(admin.token));
    expect(dup.status).toBe(201);
    expect(dup.body.data.isActive).toBe(false);

    const bulk = await request(app)
      .post('/api/v1/admin/bangles/bulk')
      .set(auth(admin.token))
      .send({ ids: [kadaId], action: 'deactivate' });
    expect(bulk.status).toBe(200);
    expect((await request(app).get(`/api/v1/bangles/${kadaId}`)).status).toBe(404);
    expect(await AuditLog.countDocuments({ resource: 'bangle' })).toBeGreaterThan(0);

    // Admin setup helper seeds category/bangleCategories only once and preserves subsequent deletion
    await ensureBanglesSetup();
    expect(await Category.findOne({ id: 'bangles' })).toBeTruthy();
    expect(await BangleCategory.countDocuments()).toBeGreaterThanOrEqual(2);
    await Category.deleteOne({ id: 'bangles' });
    await ensureBanglesSetup();
    expect(await Category.findOne({ id: 'bangles' })).toBeNull();
  });

  test('set listings expose per-piece option and separate cart lines by purchaseMode', async () => {
    const admin = await createAdminSession(app);
    const customer = await createVerifiedUser(app);

    await request(app)
      .post('/api/v1/admin/bangle-categories')
      .set(auth(admin.token))
      .send({ id: 'bridal', label: 'Bridal', icon: 'sparkles-outline', isActive: true });

    const created = await request(app)
      .post('/api/v1/admin/bangles')
      .set(auth(admin.token))
      .send({
        title: 'Bridal Stack Set',
        category: 'bridal',
        motif: 'kundan',
        listingType: 'set',
        pieceCount: 4,
        numericPrice: 12000,
        alsoAvailableIndividually: true,
        perPiecePrice: 3200,
        stockQuantity: 5,
        isActive: true,
      });
    expect(created.status).toBe(201);
    const setId = created.body.data.id;
    expect(created.body.data.listingType).toBe('set');
    expect(created.body.data.alsoAvailableIndividually).toBe(true);
    expect(created.body.data.numericPerPiecePrice).toBe(3200);

    const detail = await request(app).get(`/api/v1/bangles/${setId}`);
    expect(detail.body.data.pieceCount).toBe(4);
    expect(detail.body.data.alsoAvailableIndividually).toBe(true);

    const setCart = await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: setId, quantity: 1, purchaseMode: 'set' });
    expect(setCart.status).toBe(200);
    expect(setCart.body.data.subtotal).toBe(12000);
    expect(setCart.body.data.items[0].purchaseMode).toBe('set');

    const pieceCart = await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: setId, quantity: 2, purchaseMode: 'piece' });
    expect(pieceCart.status).toBe(200);
    expect(pieceCart.body.data.subtotal).toBe(18400);
    expect(pieceCart.body.data.items).toHaveLength(2);
    const modes = pieceCart.body.data.items.map((item) => item.purchaseMode).sort();
    expect(modes).toEqual(['piece', 'set']);

    const rejectPieceOnly = await request(app)
      .post('/api/v1/cart/items')
      .set(auth(customer.token))
      .send({ productId: setId, quantity: 1, purchaseMode: 'piece' });
    expect(rejectPieceOnly.body.data.items.find((i) => i.purchaseMode === 'piece').quantity).toBe(3);

    const updated = await request(app)
      .put(`/api/v1/admin/bangles/${setId}`)
      .set(auth(admin.token))
      .send({ listingType: 'individual', numericPrice: 3500 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.listingType).toBe('individual');
    expect(updated.body.data.alsoAvailableIndividually).toBe(false);
    expect(updated.body.data.numericPerPiecePrice).toBe(0);
  });
});
