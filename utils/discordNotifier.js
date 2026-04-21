/**
 * discordNotifier.js — Discord Webhook Alert Utility
 *
 * Fire-and-forget notifier for Cloudflare block events.
 * Sends a formatted alert to a Discord channel via Webhook.
 * Fails silently to never interrupt the scraper's execution flow.
 *
 * Configuration: DISCORD_ALERT_WEBHOOK_URL in environment variables.
 */

const logger = require('./logger');

const OWNER_MENTION = '<@338942517917515780>';

/**
 * Sends a Cloudflare block alert to the configured Discord Webhook.
 * This function is fire-and-forget: it never throws, never awaits by the caller.
 *
 * @param {Object} context - Alert context.
 * @param {string} context.username - The player username that triggered the block.
 * @param {string} context.reason - The detection reason (e.g. 'redirect', 'title', 'body').
 * @param {string} [context.detail] - Optional extra detail (e.g. page title or status code).
 * @returns {Promise<void>}
 */
async function notifyCloudflareBlock({ username, reason, detail = '' }) {
  const webhookUrl = process.env.DISCORD_ALERT_WEBHOOK_URL;

  if (!webhookUrl) {
    logger.warn('[DiscordNotifier] DISCORD_ALERT_WEBHOOK_URL not set. Skipping alert.');
    return;
  }

  const detailLine = detail ? `\n> **Detail:** ${detail}` : '';
  const content = [
    `${OWNER_MENTION} 🚨 **Cloudflare Block Detected**`,
    `> **Player:** \`${username}\``,
    `> **Reason:** \`${reason}\`${detailLine}`,
    `> **Time:** <t:${Math.floor(Date.now() / 1000)}:T>`
  ].join('\n');

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content })
    });
  } catch (err) {
    logger.error('[DiscordNotifier] Failed to send alert.', err.message);
  }
}

module.exports = { notifyCloudflareBlock };
