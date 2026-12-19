const { connectDb, disconnectDb } = require('../config/db');
const { hashPassword } = require('../services/auth.service');
const Admin = require('../models/Admin');

async function addAdminAccount({ email, password, name = 'Tripuraa Admin' } = {}) {
  if (!email || !password) {
    throw new Error('Email and password are required.');
  }
  const normalized = email.trim().toLowerCase();
  const existing = await Admin.findOne({ email: normalized });
  if (existing) {
    throw new Error('An admin with that email already exists.');
  }
  const admin = await Admin.create({
    email: normalized,
    passwordHash: await hashPassword(password),
    name,
    role: 'super_admin',
    isActive: true,
  });
  return { id: String(admin._id), email: admin.email };
}

async function main() {
  const { loadEnv } = require('../config/env');
  loadEnv();
  await connectDb();
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME || 'Tripuraa Admin';
  if (!email || !password) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD before adding an admin.');
  }
  const result = await addAdminAccount({ email, password, name });
  console.log(`Admin ready: ${result.email}`);
  await disconnectDb();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { addAdminAccount };
