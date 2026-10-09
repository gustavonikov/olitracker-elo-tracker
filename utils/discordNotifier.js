/**
 * discordNotifier.js — Discord Webhook Alert Utility
 *
 * Fire-and-forget notifier for critical outages and API failures.
 * Sends formatted alerts to a Discord channel via Webhook.
 * Fails silently to never interrupt request execution flow.
 *
 * Configuration: DISCORD_ALERT_WEBHOOK_URL in environment variables.
 */

const logger = require('./logger');

const OWNER_MENTION = '<@338942517917515780>';
const ALERT_COOLDOWN_MS = 60000; // 60s throttle per key to prevent spam bursts
const alertCooldowns = new Map();

/**
 * Sends a POST to the Discord webhook.
 *
 * @param {string} content - Markdown content for the Discord message.
 * @returns {Promise<void>}
 * @private
 */
async function _sendWebhook(content) {
  const webhookUrl = process.env.DISCORD_ALERT_WEBHOOK_URL;
  if (!webhookUrl) {
    logger.warn('[DiscordNotifier] DISCORD_ALERT_WEBHOOK_URL not set. Skipping alert.');
    return;
  }

  const url = webhookUrl.trim();
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      signal: AbortSignal.timeout(3000)
    });
  } catch (err) {
    const cause = err.cause ? ` (${err.cause.message || err.cause.code || err.cause})` : '';
    logger.error(`[DiscordNotifier] Failed to send alert: ${err.message}${cause}`);
  }
}

/**
 * Sends an alert when the Oli Tracker API encounters a critical error (5xx, 429, 403, timeout).
 * Fire-and-forget: never throws, throttled by identifier+status+step.
 *
 * @param {Object} params - Failure context.
 * @param {string} params.identifier - Username or Epic ID.
 * @param {number|string} params.status - Upstream HTTP status code.
 * @param {string} params.step - Execution step ('stats', 'search').
 * @param {string} [params.detail] - Error message or response body excerpt.
 * @returns {Promise<void>}
 */
async function notifyApiFailure({ identifier, status, step, detail = '' }) {
  const throttleKey = `${step}:${status}:${identifier}`;
  const now = Date.now();
  const lastSent = alertCooldowns.get(throttleKey) || 0;

  if (now - lastSent < ALERT_COOLDOWN_MS) {
    logger.debug(`[DiscordNotifier] Throttled alert for key ${throttleKey}`);
    return;
  }
  alertCooldowns.set(throttleKey, now);

  const detailLine = detail ? `\n> **Detail:** \`${detail.slice(0, 300)}\`` : '';
  const content = [
    `${OWNER_MENTION} 🚨 **Oli Tracker API Error**`,
    `> **Target:** \`${identifier}\``,
    `> **Step:** \`${step}\``,
    `> **Status:** \`${status || 'Network/Timeout'}\`${detailLine}`,
    `> **Time:** <t:${Math.floor(now / 1000)}:T>`
  ].join('\n');

  return _sendWebhook(content);
}

module.exports = {
  notifyApiFailure
};
