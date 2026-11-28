const request = require('supertest');
const { createApp } = require('../app');
const { createAdminSession, auth } = require('./helpers/authHelpers');
const { seedCategory, seedSaree } = require('./helpers/factories');
const { createStaff } = require('../services/billing.service');
const BillingServiceItem = require('../models/BillingServiceItem');
const Saree = require('../models/Saree');

const app = createApp();

async function cashier(pin = '246810') {
  await createStaff({
    name: 'Counter Cashier',
    role: 'Cashier',
    register: 'Counter 01',
    phone: '9845011223',
    pin,
  });
  const response = await request(app).post('/api/v1/billing/auth/pin').send({ pin });
  return response.body.data;
}

function bill(token, body) {
  return request(app).post('/api/v1/billing/invoices').set(auth(token)).send(body);
}

describe('billing register', () => {
  test('keeps the billing PIN separate from the admin sign-in', async () => {
    const admin = await createAdminSession(app);
    const session = await cashier();
    expect(session.token).toBeTruthy();
    expect(session.staff.name).toBe('Counter Cashier');
    expect(session.staff.pin).toBeUndefined();

    const wrong = await request(app).post('/api/v1/billing/auth/pin').send({ pin: '000000' });
    expect(wrong.status).toBe(401);

    const adminOnRegister = await request(app).get('/api/v1/billing/settings').set(auth(admin.token));
    expect(adminOnRegister.status).toBe(403);

    const cashierOnAdmin = await request(app).get('/api/v1/admin/sarees').set(auth(session.token));
    expect(cashierOnAdmin.status).toBe(403);

    const locked = await request(app).post('/api/v1/billing/auth/logout').set(auth(session.token));
    expect(locked.status).toBe(200);
    const after = await request(app).get('/api/v1/billing/settings').set(auth(session.token));
    expect(after.status).toBe(401);
  });

  test('an admin opens the register without a PIN and can see the sarees', async () => {
    await seedCategory();
    await seedSaree({ stockQuantity: 2, price: 10000 });
    const admin = await createAdminSession(app);

    const direct = await request(app).get('/api/v1/billing/products').set(auth(admin.token));
    expect(direct.status).toBe(403);

    const opened = await request(app).post('/api/v1/admin/billing/session').set(auth(admin.token));
    expect(opened.status).toBe(200);
    expect(opened.body.data.token).toBeTruthy();
    expect(opened.body.data.staff.name).toBeTruthy();
    expect(opened.body.data.staff.pin).toBeUndefined();

    const products = await request(app).get('/api/v1/billing/products').set(auth(opened.body.data.token));
    expect(products.status).toBe(200);
    expect(products.body.data.products.some((item) => item.id === 'saree-1')).toBe(true);

    const again = await request(app).post('/api/v1/admin/billing/session').set(auth(admin.token));
    expect(again.status).toBe(200);
    expect(again.body.data.staff.id).toBe(opened.body.data.staff.id);
  });

  test('sells stock once, keeps the tax snapshot, and hides a sold-out saree', async () => {
    await seedCategory();
    await seedSaree({ stockQuantity: 1, price: 10500, mrp: 12000 });
    await BillingServiceItem.create({ id: 'srv-1', name: 'Finishing Service', price: 350 });
    const admin = await createAdminSession(app);
    const raised = await request(app).put('/api/v1/admin/system-config').set(auth(admin.token)).send({ gstRate: 12 });
    expect(raised.body.data.gstRate).toBe(12);

    const session = await cashier('135790');
    const payload = {
      customer: { name: 'Ananya Deshmukh', phone: '9823456789', city: 'Hyderabad', isWalkIn: false },
      items: [{ sareeId: 'saree-1', quantity: 1 }],
      services: [{ id: 'srv-1' }],
      payment: { mode: 'upi', referenceId: 'UPI123456' },
      idempotencyKey: 'sale-key-0001',
    };
    const first = await bill(session.token, payload);
    expect(first.status).toBe(200);
    expect(first.body.data.invoice.pricing.gstRate).toBe(12);
    expect(first.body.data.invoice.pricing.grandTotal).toBe(10850);
    expect(first.body.data.invoice.items[0].price).toBe(10500);

    const repeat = await bill(session.token, payload);
    expect(repeat.body.data.invoice.invoiceNumber).toBe(first.body.data.invoice.invoiceNumber);
    const stock = await Saree.findOne({ id: 'saree-1' });
    expect(stock.stockQuantity).toBe(1);

    const stillListed = await request(app).get('/api/v1/sarees');
    expect(stillListed.body.data.items.find((item) => item.id === 'saree-1')).toBeTruthy();

    const lowered = await request(app).put('/api/v1/admin/system-config').set(auth(admin.token)).send({ gstRate: 5 });
    expect(lowered.body.data.gstRate).toBe(5);
    const stored = await request(app).get(`/api/v1/billing/invoices/${first.body.data.invoice.id}`).set(auth(session.token));
    expect(stored.body.data.invoice.pricing.gstRate).toBe(12);

    const again = await bill(session.token, { ...payload, idempotencyKey: 'sale-key-0002' });
    expect(again.status).toBe(200);

    const returned = await request(app)
      .post(`/api/v1/billing/invoices/${first.body.data.invoice.id}/return`)
      .set(auth(session.token))
      .send({ reason: 'Size exchange' });
    expect(returned.status).toBe(200);
    expect((await Saree.findOne({ id: 'saree-1' })).stockQuantity).toBe(1);
    const twice = await request(app)
      .post(`/api/v1/billing/invoices/${first.body.data.invoice.id}/return`)
      .set(auth(session.token))
      .send({ reason: 'Size exchange' });
    expect(twice.status).toBe(409);

    const visible = await request(app).get('/api/v1/sarees');
    expect(visible.body.data.items.map((item) => item.id)).toContain('saree-1');
  });

  test('rejects a short payment and an empty bill', async () => {
    await seedSaree({ stockQuantity: 2, price: 1000, mrp: 1000 });
    const session = await cashier('112233');
    const empty = await bill(session.token, {
      customer: { name: 'Walk-in Guest', isWalkIn: true },
      items: [],
      payment: { mode: 'cash', amountReceived: 1000 },
      idempotencyKey: 'empty-bill-01',
    });
    expect(empty.status).toBe(400);

    const short = await bill(session.token, {
      customer: { name: 'Walk-in Guest', isWalkIn: true },
      items: [{ sareeId: 'saree-1', quantity: 1 }],
      payment: { mode: 'cash', amountReceived: 10 },
      idempotencyKey: 'short-bill-01',
    });
    expect(short.status).toBe(400);
    expect((await Saree.findOne({ id: 'saree-1' })).stockQuantity).toBe(2);
  });

  test('the counter and the app share one customer for the same phone', async () => {
    const { createVerifiedUser } = require('./helpers/authHelpers');
    const User = require('../models/User');
    const session = await cashier('908172');
    const created = await request(app).post('/api/v1/billing/customers').set(auth(session.token)).send({
      name: 'Meera Iyer',
      phone: '9845099001',
      city: 'Agartala',
      address: '12 Lake Road',
    });
    expect(created.status).toBe(200);
    expect(created.body.data.customer.visitsCount).toBe(0);

    const shopper = await createVerifiedUser(app, {
      fullName: 'Meera Iyer',
      phone: '+91 9845099001',
    });
    expect(shopper.verified.status).toBe(200);

    const found = await request(app)
      .get('/api/v1/billing/customers/lookup')
      .set(auth(session.token))
      .query({ phone: '9845099001' });
    expect(found.status).toBe(200);
    expect(found.body.data.found).toBe(true);
    expect(found.body.data.customer.name).toBe('Meera Iyer');
    expect(found.body.data.customer.email).toBe(shopper.email);
    expect(found.body.data.customer.city).toBe('Agartala');
    expect(found.body.data.customer.address).toContain('12 Lake Road');

    const saved = await User.findOne({ email: shopper.email });
    expect(saved.address.addressLine1).toBe('12 Lake Road');
    expect(saved.address.city).toBe('Agartala');

    const listed = await request(app)
      .get('/api/v1/billing/customers')
      .set(auth(session.token))
      .query({ search: 'Meera' });
    expect(listed.status).toBe(200);
    expect(listed.body.data.customers.filter((row) => row.phone === '9845099001')).toHaveLength(1);

    const renamed = await request(app).post('/api/v1/billing/customers').set(auth(session.token)).send({
      name: 'Meera Nair',
      phone: '9845099001',
      city: 'Agartala',
      address: '12 Lake Road',
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.customer.name).toBe('Meera Nair');
    expect((await User.findOne({ email: shopper.email })).fullName).toBe('Meera Nair');
  });
});
