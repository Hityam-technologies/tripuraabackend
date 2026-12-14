delete process.env.IMAGEKIT_PUBLIC_KEY;
delete process.env.IMAGEKIT_PRIVATE_KEY;
delete process.env.IMAGEKIT_URL_ENDPOINT;

const request = require('supertest');
const { resetEnvCache } = require('../config/env');

resetEnvCache();

const { createApp } = require('../app');
const { createAdminSession, auth } = require('./helpers/authHelpers');

const app = createApp();
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('catalog storage without ImageKit', () => {
  test('a saree photo uploads without ImageKit credentials', async () => {
    resetEnvCache();
    const admin = await createAdminSession(app);
    const response = await request(app)
      .post('/api/v1/media/upload/saree')
      .set(auth(admin.token))
      .attach('images', png, 'saree.png');
    expect(response.status).toBe(201);
    expect(response.body.data.images[0].key).toMatch(/^sarees\//);
    expect(response.body.data.images[0].url).toContain('/uploads/sarees/');
  });
});
