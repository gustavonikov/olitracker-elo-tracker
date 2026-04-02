/**
 * scraper.js — Compatibility shim (root)
 *
 * The real implementation lives in services/scraper/index.js.
 * This shim preserves all existing require('../scraper') calls
 * (tests, external references) without changes.
 */
module.exports = require('./services/scraper');
