const request = require('supertest');
const { createApp } = require('../app');
const Admin = require('../models/Admin');
const User = require('../models/User');
const { hashPassword } = require('../services/auth.service');
const { createAdminSession, createVerifiedUser, auth } = require('./helpers/authHelpers');
const { CSRF_HEADER } = require('../config/constants');

const app = createApp();

function csrf(req) {
  return req.set(CSRF_HEADER, 'XMLHttpRequest').set('Origin', 'http://localhost:5173');
}

describe('admin sessions and extra accounts', () => {
  test('there is no public admin registration', async () => {
    const response = await request(app).post('/api/v1/admin/auth/register').send({
      email: 'new-admin@tripuraa.test',
      password: 'Admin@1234',
    });
    expect(response.status).toBe(401);
    expect(await Admin.countDocuments()).toBe(0);
  });

  test('an admin added in the database can sign in with full access', async () => {
    await createAdminSession(app);
    await Admin.create({
      email: 'second@tripuraa.test',
      passwordHash: await hashPassword('Second@1234'),
      name: 'Second Admin',
      role: 'super_admin',
      isActive: true,
    });

    const login = await request(app).post('/api/v1/admin/auth/login').send({
      email: 'second@tripuraa.test',
      password: 'Second@1234',
    });
    expect(login.status).toBe(200);
    expect(login.body.data.user.role).toBe('super_admin');

    const catalog = await request(app).get('/api/v1/admin/sarees').set(auth(login.body.data.token));
    expect(catalog.status).toBe(200);

    const staff = await request(app).get('/api/v1/admin/staff').set(auth(login.body.data.token));
    expect(staff.status).toBe(404);
  });

  test('a disabled admin cannot sign in or keep using a token', async () => {
    const admin = await createAdminSession(app);
    await Admin.updateOne({ email: admin.email }, { isActive: false });

    const blocked = await request(app).get('/api/v1/admin/auth/me').set(auth(admin.token));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ACCOUNT_DISABLED');

    const login = await request(app).post('/api/v1/admin/auth/login').send({
      email: admin.email,
      password: admin.password,
    });
    expect(login.status).toBe(401);
    expect(login.body.error.message).toBe('Invalid email or password.');
  });

  test('admin sessions can be listed, revoked, and signed out everywhere', async () => {
    const admin = await createAdminSession(app);
    const listed = await request(app).get('/api/v1/admin/auth/sessions').set(auth(admin.token)).set('Cookie', admin.cookies);
    expect(listed.status).toBe(200);
    expect(listed.body.data.length).toBeGreaterThan(0);
    expect(listed.body.data[0].current).toBe(true);
    expect(listed.body.data[0].tokenHash).toBeUndefined();

    const activity = await request(app).get('/api/v1/admin/auth/activity').set(auth(admin.token));
    expect(activity.status).toBe(200);
    expect(activity.body.data.some((row) => row.action === 'LOGIN')).toBe(true);

    const revoked = await csrf(
      request(app)
        .delete(`/api/v1/admin/auth/sessions/${listed.body.data[0].id}`)
        .set(auth(admin.token)),
    );
    expect(revoked.status).toBe(200);

    const refresh = await csrf(
      request(app).post('/api/v1/admin/auth/refresh').set('Cookie', admin.cookies),
    );
    expect(refresh.status).toBe(401);

    const again = await createAdminSession(app, { email: admin.email, resetPassword: true, password: admin.password });
    const all = await csrf(
      request(app).post('/api/v1/admin/auth/logout-all').set(auth(again.token)).set('Cookie', again.cookies),
    );
    expect(all.status).toBe(200);
    const after = await csrf(
      request(app).post('/api/v1/admin/auth/refresh').set('Cookie', again.cookies),
    );
    expect(after.status).toBe(401);
  });

  test('customer sessions stay in the JSON body and can be revoked without changing login', async () => {
    const customer = await createVerifiedUser(app);
    expect(customer.refreshToken).toBeTruthy();
    const listed = await request(app).get('/api/v1/auth/sessions').set(auth(customer.token));
    expect(listed.status).toBe(200);
    expect(listed.body.data[0].id).toBeTruthy();

    const revoked = await request(app)
      .delete(`/api/v1/auth/sessions/${listed.body.data[0].id}`)
      .set(auth(customer.token));
    expect(revoked.status).toBe(200);

    const refresh = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: customer.refreshToken });
    expect(refresh.status).toBe(401);
  });

  test('a signed-in admin can read and adjust a customer wallet', async () => {
    const customer = await createVerifiedUser(app);
    const owner = await createAdminSession(app);
    const history = await request(app)
      .get(`/api/v1/admin/users/${customer.user.id}/wallet`)
      .set(auth(owner.token));
    expect(history.status).toBe(200);
    expect(history.body.data.balance).toBe(0);

    const credited = await request(app)
      .post(`/api/v1/admin/users/${customer.user.id}/wallet`)
      .set(auth(owner.token))
      .send({ amount: 150, reason: 'Goodwill credit' });
    expect(credited.status).toBe(200);
    expect(credited.body.data.balance).toBe(150);

    const saved = await User.findById(customer.user.id);
    expect(saved.walletBalance).toBe(150);
  });
});
