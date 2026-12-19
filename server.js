const { loadEnv, getEnv } = require('./config/env');
const { connectDb, disconnectDb } = require('./config/db');
const { logger } = require('./config/logger');
const { createApp } = require('./app');

let server;

async function start() {
  loadEnv();
  await connectDb();
  const { moveLegacyAddressesOntoCustomers } = require('./services/commerce.service');
  await moveLegacyAddressesOntoCustomers().catch((error) => logger.warn('address move skipped', { message: error.message }));
  const { ensureBanglesSetup, ensureAllCategory } = require('./services/catalog.service');
  await ensureAllCategory().catch((error) => logger.warn('all category setup skipped', { message: error.message }));
  await ensureBanglesSetup().catch((error) => logger.warn('bangles category setup skipped', { message: error.message }));
  const { purgeExpiredRenders } = require('./services/tryon/tryOn.service');
  await purgeExpiredRenders().catch((error) => logger.warn('render retention skipped', { message: error.message }));
  const { ensureAdminAccounts } = require('./services/adminAccounts');
  await ensureAdminAccounts().catch((error) => logger.warn('admin account migration skipped', { message: error.message }));
  const app = createApp();
  const env = getEnv();
  server = app.listen(env.PORT, () => {
    logger.info('server listening', { port: env.PORT });
  });

  const shutdown = async (signal) => {
    logger.info('shutdown started', { signal });
    const runner = app.get('jobRunner');
    if (runner) await runner.stop();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDb();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (require.main === module) {
  start().catch((error) => {
    logger.error('server failed to start', { message: error.message });
    process.exit(1);
  });
}

module.exports = { start };
