/**
 * @file seed-admin.js
 * @description One-shot script to seed the initial admin user into Redis.
 *
 * Run manually when setting up a new environment:
 *   node scripts/seed-admin.js
 *
 * Safe to run multiple times — skips if 'nikov' already exists.
 */

require('dotenv').config();

const UserService = require('../services/userService');
const logger = require('../utils/logger');

async function run() {
  logger.info('[Seed] Starting admin seed...');
  await UserService.seedAdmin();
  logger.info('[Seed] Done.');
  process.exit(0);
}

run().catch(err => {
  logger.error(`[Seed] Fatal error: ${err.message}`);
  process.exit(1);
});
