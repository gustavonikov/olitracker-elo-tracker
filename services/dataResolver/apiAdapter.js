/**
 * apiAdapter.js — Oli Tracker API → DayBuckets Adapter
 *
 * Transforms the raw Oli Tracker JSON payload into the DayBuckets structure
 * expected by scraperTransformer.js. This is the bridge between two data
 * contracts: the external API shape and the internal processing engine.
 *
 * Key responsibilities:
 *   - Sort matches NEWEST FIRST (API returns OLDEST FIRST within each bucket)
 *   - Filter only the mode's ranking_id matches per bucket ('ranked-br-combined' | 'ranked-blastberry-combined')
 *   - Map division numbers to rank strings (with Unreal placement support)
 *   - Extract playlist type (solo/duo/squad/trio) from playlist_id
 *   - Generate UTC-aware day labels (Today / Yesterday / Apr 10)
 *   - Compute winRate from ranked-only matches (filtered by the mode's ranking_id)
 *
 * OUTPUT CONTRACT (consumed by scraperTransformer.transformPlayerData):
 *   { canonicalUsername, headerRank, headerElo, dayBuckets, url }
 *
 * DayBucket shape:
 *   { label, rank, winRate, wins, entries: [{ elo, kills, outlived, type, hasManualDelta, isGrouped }] }
 */

const { getModeConfig } = require('../../config/rankedModes');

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
  const { division, unreal_placement, current_unreal_placement } = rankedData;
  const placement = unreal_placement ?? current_unreal_placement;
  if ((division === 21 || division === 17) && placement != null) {
    return `#${placement} Unreal`;
  }
  return DIVISION_MAP[division] ?? 'Unknown';
}

/** @private */
const MODE_LABEL = { solo: 'Solos', duo: 'Duos', squad: 'Squads', trio: 'Trios' };

/**
 * Resolves a full match type string from API match fields.
 * Combines result breakdown with game mode label.
 * Output is compatible with cardRenderer._getMatchStatusMeta().
 *
 * Uses EXCLUSIVE per-category counts derived from the cumulative API fields:
 *   victories = wins
 *   top10     = top_3_5_10 - wins        (top 10 but not a victory)
 *   top25     = top_6_12_25 - top_3_5_10 (top 25 but not top 10)
 *   defeats   = matches - top_6_12_25
 *
 * @param {number} wins     - `m.wins`       — victories in this session block.
 * @param {number} top310   - `m.top_3_5_10` — cumulative top 10 finishes (incl. wins).
 * @param {number} top625   - `m.top_6_12_25`— cumulative top 25 finishes (incl. top 10).
 * @param {number} matchCount - `m.matches`  — total matches in this block.
 * @param {string} playlistId - e.g. 'playlist_nobuildbr_habanero_duo'
 * @returns {string} e.g. 'Victory (Solos)', '1 Win · 1 Top 10 (Duos)', 'Defeat (Solos)'
 * @private
 */
function resolveMatchType(wins, top310, top625, matchCount, playlistId) {
  const rawMode = (playlistId || '').match(/(solo|duo|squad|trio)/i)?.[1]?.toLowerCase() || 'solo';
  const mode = MODE_LABEL[rawMode] || 'Solos';

  // Single match — straight mapping through the cumulative hierarchy
  if (matchCount === 1) {
    if (wins >= 1)  return `Victory (${mode})`;
    if (top310 >= 1) return `Top 10 (${mode})`;
    if (top625 >= 1) return `Top 25 (${mode})`;
    return `Defeat (${mode})`;
  }

  // Grouped block — compute exclusive per-category counts to avoid double-counting
  const victories = wins;
  const top10     = top310 - wins;
  const top25     = top625 - top310;
  const defeats   = matchCount - top625;

  const segments = [];
  if (victories > 0) segments.push(`${victories} ${victories === 1 ? 'Win' : 'Wins'}`);
  if (top10    > 0) segments.push(`${top10} Top 10`);
  if (top25    > 0) segments.push(`${top25} Top 25`);
  if (defeats  > 0) segments.push(`${defeats} ${defeats === 1 ? 'Defeat' : 'Defeats'}`);

  return segments.length > 0 ? `${segments.join(' · ')} (${mode})` : `Defeat (${mode})`;
}

/**
 * Main adapter function. Converts the raw Oli Tracker API payload into the
 * DayBuckets format consumed by scraperTransformer.transformPlayerData().
 *
 * @param {Object} payload - Raw API response from /api/stats/{epicId}.
 * @param {string} [url=''] - Source URL (passed through for provenance logging).
 * @param {string} [mode='br'] - Ranked mode key ('br' | 'reload'). Resolves ranking_id and snapshot key via config/rankedModes.js.
 * @returns {{ canonicalUsername: string, headerRank: string|null, headerElo: number, dayBuckets: Object[], url: string }}
 */
function adaptToDayBuckets(payload, url = '', mode = 'br') {
  const { cached_username, cached_avatar, ranked_stats, match_history } = payload;
  const { rankingId, snapshotKey } = getModeConfig(mode);

  // Current rank and ELO from the top-level snapshot (most recent state)
  const rankedBrSnapshot = ranked_stats?.[snapshotKey];
  const headerElo = rankedBrSnapshot?.elo ?? 0;
  // Oli only computes ELO for ~top 1000. Outside it, elo is null and the overlay
  // falls back to the division promotion progress (0-100) as the display value.
  const promotionProgression = rankedBrSnapshot?.promotion_progression ?? null;
  const headerRank = rankedBrSnapshot
    ? getRankString(rankedBrSnapshot)
    : null;

  const dayBuckets = (match_history || []).map(bucket => {
    const label = getLabel(bucket.date);

    // Filter to the mode's ranking_id only, then sort NEWEST FIRST
    // (API returns matches OLDEST FIRST within each bucket by last_modified)
    const rankedMatches = (bucket.matches || [])
      .filter(match => match.ranked_data?.ranking_id === rankingId)
      .sort((a, b) => b.last_modified - a.last_modified);

    if (rankedMatches.length === 0) {
      // Empty bucket: return with header-level rank/elo for label continuity.
      // headerElo is essential here — transformBucket uses it as currentElo,
      // which playerService then uses for Threat/Next rank diff calculations.
      return { label, rank: headerRank, winRate: '0%', wins: 0, entries: [], headerElo };
    }

    // Rank snapshot from the newest match in this bucket (post-sort index 0)
    const rank = getRankString(rankedMatches[0].ranked_data);

    // Win rate derived from ranked-only matches (mode ranking_id filter already applied).
    // bucket.overall aggregates ALL modes (casual + ranked + unranked) and must NOT be used here.
    const wins = rankedMatches.reduce((sum, match) => sum + (match.wins ?? 0), 0);
    const totalMatches = rankedMatches.reduce((sum, match) => sum + (match.matches ?? 1), 0);
    const winRate = totalMatches > 0
      ? `${((wins / totalMatches) * 100).toFixed(1)}%`
      : '0%';

    // Build entry array (NEWEST FIRST — required by scraperTransformer)
    const entries = rankedMatches.map(match => {
      const matchCount = match.matches ?? 1;
      const isGrouped  = matchCount > 1;
      return {
        elo:            match.ranked_data.elo,     // Absolute ELO post-session
        kills:          match.kills ?? 0,
        outlived:       match.outlived ?? 0,
        type:           resolveMatchType(match.wins ?? 0, match.top_3_5_10 ?? 0, match.top_6_12_25 ?? 0, matchCount, match.playlist_id),
        // Grouped sessions pre-set raw so scraperTransformer renders ×N:+delta.
        // Individual entries leave raw undefined — computeEloDeltas fills it.
        hasManualDelta: isGrouped,
        isGrouped,
        raw:          isGrouped ? `×${matchCount}` : undefined,
        groupedCount: isGrouped ? matchCount : undefined
      };
    });

    const rankedBrElo = bucket.elo?.[rankingId];

    return {
      label, rank, winRate, wins, entries,
      apiNetChange: rankedBrElo?.change,
      apiNetStart: rankedBrElo?.start ?? null,
      apiNetEnd: rankedBrElo?.end ?? null
    };
  });

  return {
    canonicalUsername: cached_username,
    avatar: cached_avatar ?? null,
    headerRank,
    headerElo,
    promotionProgression,
    dayBuckets,
    url
  };
}

module.exports = { adaptToDayBuckets, DIVISION_MAP };
