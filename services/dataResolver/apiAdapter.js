/**
 * apiAdapter.js — Oli Tracker API → DayBuckets Adapter
 *
 * Transforms the raw Oli Tracker JSON payload into the DayBuckets structure
 * expected by scraperTransformer.js. This is the bridge between two data
 * contracts: the external API shape and the internal processing engine.
 *
 * Key responsibilities:
 *   - Sort matches NEWEST FIRST (API returns OLDEST FIRST within each bucket)
 *   - Filter only 'ranked-br-combined' matches per bucket
 *   - Map division numbers to rank strings (with Unreal placement support)
 *   - Extract playlist type (solo/duo/squad/trio) from playlist_id
 *   - Generate UTC-aware day labels (Today / Yesterday / Apr 10)
 *   - Compute winRate from daily overall summary
 *
 * OUTPUT CONTRACT (consumed by scraperTransformer.transformPlayerData):
 *   { canonicalUsername, headerRank, headerElo, dayBuckets, url }
 *
 * DayBucket shape:
 *   { label, rank, winRate, wins, entries: [{ elo, kills, outlived, type, hasManualDelta, isGrouped }] }
 */

/** @private */
const DIVISION_MAP = {
  0: 'Bronze III', 1: 'Bronze II',  2: 'Bronze I',
  3: 'Silver III', 4: 'Silver II',  5: 'Silver I',
  6: 'Gold III',   7: 'Gold II',    8: 'Gold I',
  9: 'Platinum III', 10: 'Platinum II', 11: 'Platinum I',
  12: 'Diamond III', 13: 'Diamond II', 14: 'Diamond I',
  15: 'Elite', 16: 'Champion', 17: 'Unreal',
  21: 'Unreal' // Fortnite API changed Unreal from 17 to 21. Remove 17 once match_history is fully migrated.
};

/**
 * Derives a human-readable day label from a bucket's ISO date string (UTC).
 *
 * @param {string} dateStr - ISO 8601 date string (e.g., "2026-04-11T00:00:00+00:00").
 * @returns {string} 'Today', 'Yesterday', or formatted date like 'Apr 10'.
 * @private
 */
function getLabel(dateStr) {
  const bucketDate = dateStr.split('T')[0]; // YYYY-MM-DD
  const now = new Date();
  const todayStr = now.toISOString().split('T')[0];
  const yesterday = new Date(now);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayStr = yesterday.toISOString().split('T')[0];

  if (bucketDate === todayStr) return 'Today';
  if (bucketDate === yesterdayStr) return 'Yesterday';

  // Older days: "April 10" format
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/**
 * Maps ranked_data fields to a human-readable rank string.
 * Supports both division 17 (legacy) and division 21 (current Fortnite Unreal tier).
 * Remove division 17 handling once match_history is fully migrated.
 *
 * @param {{ division: number, unreal_placement: number|null }} rankedData
 * @returns {string|null} e.g. '#8 Unreal', 'Gold III', or null if no data.
 * @private
 */
function getRankString(rankedData) {
  if (!rankedData) return null;
  const { division, unreal_placement } = rankedData;
  if ((division === 21 || division === 17) && unreal_placement != null) {
    return `#${unreal_placement} Unreal`;
  }
  return DIVISION_MAP[division] ?? 'Unknown';
}

/**
 * Extracts the game mode type from a Fortnite playlist ID.
 *
 * @param {string} playlistId - e.g. 'playlist_nobuildbr_habanero_duo'
 * @returns {string} 'solo', 'duo', 'squad', 'trio', or 'solo' as fallback.
 * @private
 */
function getTypeFromPlaylist(playlistId) {
  const match = (playlistId || '').match(/(solo|duo|squad|trio)/i);
  return match ? match[1].toLowerCase() : 'solo';
}

/**
 * Main adapter function. Converts the raw Oli Tracker API payload into the
 * DayBuckets format consumed by scraperTransformer.transformPlayerData().
 *
 * @param {Object} payload - Raw API response from /api/stats/{epicId}.
 * @param {string} [url=''] - Source URL (passed through for provenance logging).
 * @returns {{ canonicalUsername: string, headerRank: string|null, headerElo: number, dayBuckets: Object[], url: string }}
 */
function adaptToDayBuckets(payload, url = '') {
  const { cached_username, ranked_stats, match_history } = payload;

  // Current rank and ELO from the top-level snapshot (most recent state)
  const rankedBrSnapshot = ranked_stats?.['ranked-br-combined'];
  const headerElo = rankedBrSnapshot?.elo ?? 0;
  const headerRank = rankedBrSnapshot
    ? getRankString({ division: rankedBrSnapshot.division, unreal_placement: rankedBrSnapshot.unreal_placement })
    : null;

  const dayBuckets = (match_history || []).map(bucket => {
    const label = getLabel(bucket.date);

    // Filter to ranked-br-combined only, then sort NEWEST FIRST
    // (API returns matches OLDEST FIRST within each bucket by last_modified)
    const rankedMatches = (bucket.matches || [])
      .filter(m => m.ranked_data?.ranking_id === 'ranked-br-combined')
      .sort((a, b) => b.last_modified - a.last_modified);

    if (rankedMatches.length === 0) {
      // Empty bucket: return with header-level rank/elo for label continuity
      return { label, rank: headerRank, winRate: '0%', wins: 0, entries: [] };
    }

    // Rank snapshot from the newest match in this bucket (post-sort index 0)
    const rank = getRankString(rankedMatches[0].ranked_data);

    // Win rate from the bucket's overall daily summary (all modes combined)
    const wins = bucket.overall?.wins ?? 0;
    const totalMatches = bucket.overall?.matches ?? rankedMatches.length;
    const winRate = totalMatches > 0
      ? `${((wins / totalMatches) * 100).toFixed(1)}%`
      : '0%';

    // Build entry array (NEWEST FIRST — required by scraperTransformer)
    const entries = rankedMatches.map(m => {
      const matchCount = m.matches ?? 1;
      const isGrouped  = matchCount > 1;
      return {
        elo:            m.ranked_data.elo,     // Absolute ELO post-session
        kills:          m.kills ?? 0,
        outlived:       m.outlived ?? 0,
        type:           getTypeFromPlaylist(m.playlist_id),
        // Grouped sessions pre-set raw so scraperTransformer renders ×N:+delta.
        // Individual entries leave raw undefined — computeEloDeltas fills it.
        hasManualDelta: isGrouped,
        isGrouped,
        raw:          isGrouped ? `×${matchCount}` : undefined,
        groupedCount: isGrouped ? matchCount : undefined
      };
    });

    return { label, rank, winRate, wins, entries };
  });

  return {
    canonicalUsername: cached_username,
    headerRank,
    headerElo,
    dayBuckets,
    url
  };
}

module.exports = { adaptToDayBuckets, DIVISION_MAP };
