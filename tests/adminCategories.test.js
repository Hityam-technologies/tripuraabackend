const request = require('supertest');
const { createApp } = require('../app');
const { createAdminSession, auth } = require('./helpers/authHelpers');
const { seedCategory, seedSaree } = require('./helpers/factories');
const { ensureAllCategory } = require('../services/catalog.service');

const app = createApp();

describe('admin categories', () => {
  test('protects a category that still has sarees, then reassigns and reorders', async () => {
    await seedCategory();
    await seedCategory({ id: 'bridal', label: 'Bridal', sortOrder: 2 });
    await seedSaree();
    const admin = await createAdminSession(app);
    const removed = await request(app).delete('/api/v1/admin/categories/sarees').set(auth(admin.token));
    expect(removed.status).toBe(200);
    const saree = await request(app).get('/api/v1/sarees/saree-1');
    expect(saree.status).toBe(200);
    expect(saree.body.data.category).toBe('sarees');
    expect(saree.body.data.numericPrice).toBe(28500);

    const created = await request(app).post('/api/v1/admin/categories').set(auth(admin.token)).send({ id: 'tissue', label: 'Tissue' });
    expect(created.status).toBe(201);
    const duplicate = await request(app).post('/api/v1/admin/categories').set(auth(admin.token)).send({ id: 'tissue', label: 'Tissue again' });
    expect(duplicate.status).toBe(409);

    const order = await request(app).put('/api/v1/admin/categories/reorder').set(auth(admin.token)).send({ order: ['tissue', 'bridal'] });
    expect(order.status).toBe(200);
    expect(order.body.data[0].id).toBe('tissue');
  });

  test('keeps All as the first story category with a photo, and refuses to delete it', async () => {
    const created = await ensureAllCategory();
    expect(created.id).toBe('all');
    expect(created.image).toMatch(/^https:\/\//);

    const admin = await createAdminSession(app);
    const listed = await request(app).get('/api/v1/categories');
    expect(listed.status).toBe(200);
    expect(listed.body.data[0].id).toBe('all');
    expect(listed.body.data[0].image).toBe(created.image);

    const removed = await request(app).delete('/api/v1/admin/categories/all').set(auth(admin.token));
    expect(removed.status).toBe(400);

    const sareeAttempt = await request(app).post('/api/v1/admin/sarees').set(auth(admin.token)).send({
      title: 'Should Stay Out Of All',
      category: 'all',
      numericPrice: 1000,
      image: 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?w=800',
    });
    expect(sareeAttempt.status).toBe(400);
  });
});
