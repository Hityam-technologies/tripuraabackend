const request = require('supertest');
const { createApp } = require('../app');
const Bangle = require('../models/Bangle');
const { createVerifiedUser, createAdminSession, auth } = require('./helpers/authHelpers');

const app = createApp();

async function catalog() {
  await Bangle.create([
    {
      id: 'bangle-kemp',
      slug: 'kemp-kada',
      title: 'Kemp Kada',
      category: 'kada',
      price: 2400,
      isActive: true,
    },
    {
      id: 'bangle-temple',
      slug: 'temple-bangle',
      title: 'Temple Bangle',
      category: 'temple',
      price: 1800,
      isActive: true,
    },
  ]);
}

describe('bangle studio', () => {
  test('saves a wrist look, counts the session, and shows it to the shop', async () => {
    await catalog();
    const shopper = await createVerifiedUser(app, { fullName: 'Meera Iyer', phone: '+91 9845012345' });
    const guest = await request(app).post('/api/v1/users/me/bangle-looks').send({
      stackIds: ['bangle-kemp'],
      skinToneId: 'wheatish',
    });
    expect(guest.status).toBe(401);

    const unknown = await request(app).post('/api/v1/users/me/bangle-looks').set(auth(shopper.token)).send({
      stackIds: ['missing-bangle'],
      skinToneId: 'wheatish',
    });
    expect(unknown.status).toBe(400);

    const saved = await request(app).post('/api/v1/users/me/bangle-looks').set(auth(shopper.token)).send({
      stackIds: ['bangle-kemp', 'bangle-temple'],
      skinToneId: 'wheatish',
    });
    expect(saved.status).toBe(201);
    expect(saved.body.data.look.title).toBe('Kemp Kada +1');
    expect(saved.body.data.look.bangles).toHaveLength(2);

    const again = await request(app).post('/api/v1/users/me/bangle-looks').set(auth(shopper.token)).send({
      stackIds: ['bangle-kemp', 'bangle-temple'],
      skinToneId: 'wheatish',
    });
    expect(again.status).toBe(200);
    expect(again.body.data.look.id).toBe(saved.body.data.look.id);

    const session = await request(app).post('/api/v1/users/me/bangle-studio/sessions').set(auth(shopper.token)).send({
      stackIds: ['bangle-kemp'],
      skinToneId: 'wheatish',
    });
    expect(session.status).toBe(201);

    const mine = await request(app).get('/api/v1/users/me/bangle-looks').set(auth(shopper.token));
    expect(mine.body.data.looks).toHaveLength(1);

    const admin = await createAdminSession(app);
    const overview = await request(app).get('/api/v1/admin/bangle-studio').set(auth(admin.token));
    expect(overview.status).toBe(200);
    expect(overview.body.data.totals.customers).toBe(1);
    expect(overview.body.data.totals.sessions).toBe(1);
    expect(overview.body.data.totals.looksSaved).toBe(1);
    expect(overview.body.data.totals.averageStack).toBe(2);
    expect(overview.body.data.popular[0].id).toBe('bangle-kemp');
    expect(overview.body.data.items[0].name).toBe('Meera Iyer');
    expect(overview.body.data.items[0].looksSaved).toBe(1);

    const detail = await request(app)
      .get(`/api/v1/admin/bangle-studio/users/${shopper.user.id}`)
      .set(auth(admin.token));
    expect(detail.status).toBe(200);
    expect(detail.body.data.looks[0].stackIds).toEqual(['bangle-kemp', 'bangle-temple']);

    const file = await request(app).get('/api/v1/admin/bangle-studio/export').set(auth(admin.token));
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/text\/csv/);
    expect(file.text).toContain('Meera Iyer');

    const removed = await request(app)
      .delete(`/api/v1/users/me/bangle-looks/${saved.body.data.look.id}`)
      .set(auth(shopper.token));
    expect(removed.status).toBe(200);
    const after = await request(app).get('/api/v1/admin/bangle-studio').set(auth(admin.token));
    expect(after.body.data.totals.looksSaved).toBe(0);
    expect(after.body.data.items[0].looksSaved).toBe(0);
  });
});
