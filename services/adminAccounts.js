const Admin = require('../models/Admin');
const { logger } = require('../config/logger');

async function ensureAdminAccounts() {
  const indexes = await Admin.collection.indexes().catch(() => []);
  const singleton = indexes.find((index) => index.key && index.key.singleton === 1);
  // A sparse index lets an extra admin, added in the database, exist beside the first account.
  if (singleton && !singleton.sparse) {
    await Admin.collection.dropIndex(singleton.name);
  }
  await Admin.syncIndexes();
  const result = await Admin.updateMany(
    {},
    { $set: { role: 'super_admin' } },
  );
  await Admin.updateMany(
    { isActive: { $exists: false } },
    { $set: { isActive: true } },
  );
  if (result.modifiedCount) {
    logger.info('admin accounts set to super admin', { count: result.modifiedCount });
  }
}

module.exports = { ensureAdminAccounts };
