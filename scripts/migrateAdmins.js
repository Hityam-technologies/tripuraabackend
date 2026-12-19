const { loadEnv } = require('../config/env');
const { connectDb, disconnectDb } = require('../config/db');
const { ensureAdminAccounts } = require('../services/adminAccounts');

async function main() {
  loadEnv();
  await connectDb();
  await ensureAdminAccounts();
  console.log('Admin accounts updated. Existing records were kept.');
  await disconnectDb();
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { main };
