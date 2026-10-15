const logger = require('../../utils/logger');

/**
 * Threshold (in ELO points) to detect extreme ELO drop anomalies or Season Reset boundaries.
 * If ELO drops by more than 3000 points between consecutive matches or across
 * the ELO bridge, the change is recognized as a season reset or data anomaly rather than a real loss,
 * preventing phantom negative NET ELO cards (e.g. -39488).
 */
const ELO_ANOMALY_THRESHOLD_ELO = 3000;

/**
 * Calculates the ELO change (delta) between consecutive matches.
 * Mutates each entry's `change` and `raw` fields based on adjacency.
 *
 * Dual-path contract:
 *  - **Scraper path** (`hasManualDelta: true` + `manualDelta: number`): uses the
 *    pre-computed delta from the parser (scraperParser Format C). The `raw` display
 *    string (e.g. '×3') is preserved unchanged.
 *  - **API path**   (`hasManualDelta: true`, no `manualDelta`): falls back to the
 *    mathematical difference between adjacent ELO snapshots. The `raw` display
 *    string (e.g. '×4') is also preserved — only `change` is populated.
 *  - **Standard path** (`hasManualDelta: false`): computes diff and overwrites `raw`
 *    with the formatted delta string (e.g. '+50').
 *
 * @param {Array<Object>} allMatches - Flat array of all match entries, newest first.
 * @param {number|null}  [bridgeElo]  - Optional ELO of the day-before-yesterday end-of-day.
 *   Used to compute the delta of the absolute oldest match (whose prior state is unknown in the 2-day payload).
 *   Source: `history.find(d => d.date === dayBeforeYesterday)?.endElo`. See docs/history-persistence-policy.md §6.
 * @returns {void}
 * @private
 */
function computeEloDeltas(allMatches, bridgeElo) {
  for (let i = 0; i < allMatches.length - 1; i++) {
    const current = allMatches[i];
    const previous = allMatches[i + 1];

    const rawDiff = current.elo - previous.elo;
    // Anomaly / Season Reset Guard: If ELO drops by > 3000 points between matches, ignore cross-season / anomalous drop.
    const isAnomaly = (previous.elo - current.elo) > ELO_ANOMALY_THRESHOLD_ELO;
    const diff = isAnomaly ? 0 : rawDiff;

    if (isAnomaly) {
      logger.info(`[ScraperTransformer] ELO Anomaly Guard triggered between matches (${previous.elo} → ${current.elo}). Anomalous drop ignored.`);
    }

    if (current.hasManualDelta) {
      // Prefer pre-computed manualDelta (scraper path) but fall back
      // to the ELO diff when the adapter did not supply it (API path).
      current.change = current.manualDelta ?? diff;
      // Preserve raw display string (e.g. '×4') — do NOT overwrite
    } else {
      current.change = diff;
      current.raw = (diff >= 0 ? '+' : '') + diff;
    }
  }

  // When a bridge ELO is available (yesterday's confirmed end ELO, saved by playerService),
  // compute the oldest match delta instead of leaving it as 0.
  // See docs/history-persistence-policy.md — ELO Day Bridge mechanism.
  if (bridgeElo != null && allMatches.length > 0) {
    const oldest = allMatches[allMatches.length - 1];
    const rawDiff = oldest.elo - bridgeElo;
    // Anomaly / Season Reset Guard: If bridge ELO is > 3000 points higher than oldest match ELO,
    // the bridge belongs to a previous season or is anomalous. Nullify the drop.
    const isAnomaly = (bridgeElo - oldest.elo) > ELO_ANOMALY_THRESHOLD_ELO;
    const diff = isAnomaly ? 0 : rawDiff;

    if (isAnomaly) {
      logger.info(`[ScraperTransformer] ELO Anomaly Guard triggered on bridge ELO (${bridgeElo} → ${oldest.elo}). Anomalous bridge drop ignored.`);
    }

    if (oldest.hasManualDelta) {
      oldest.change = oldest.manualDelta ?? diff;
    } else {
      oldest.change = diff;
      oldest.raw = (diff >= 0 ? '+' : '') + diff;
    }
  }
}

/**
 * Builds the chip string representation for a single match entry.
 * Format: `RAW|kills|outlived|type`
 * For grouped entries with known delta: `×N:+DELTA|kills|outlived|type`
 *
 * @param {Object} entry - A raw match entry.
 * @param {boolean} isAbsoluteOldest - Whether this is the very first known match.
 * @returns {string} The formatted chip string.
 * @private
 */
function buildChipString(entry, isAbsoluteOldest) {
  const type = entry.type || '';
  if (entry.hasManualDelta) {
    const known = !isAbsoluteOldest;
    const changeStr = known
      ? (entry.change >= 0 ? `+${entry.change}` : `${entry.change}`)
      : '';
    const base = known ? `${entry.raw}:${changeStr}` : (entry.raw ?? '');
    return `${base}|${entry.kills ?? ''}|${entry.outlived ?? ''}|${type}`;
  }
  return `${entry.raw ?? ''}|${entry.kills ?? ''}|${entry.outlived ?? ''}|${type}`;
}

/**
 * Counts the total number of matches represented by a chip string array.
 * Grouped chips (×N) count as N matches.
 *
 * @param {string[]} chips - Array of chip strings.
 * @returns {number} Total match count.
 * @private
 */
function countTotalMatches(chips) {
  return chips.reduce((count, chip) => {
    if (chip.startsWith('×')) {
      const colonIdx = chip.indexOf(':');
      const nStr = colonIdx >= 0 ? chip.slice(1, colonIdx) : chip.slice(1);
      return count + parseInt(nStr, 10);
    }
    return count + 1;
  }, 0);
}

/**
 * Transforms a single raw day bucket into the final day object for the API.
 *
 * @param {Object} bucket - Raw day bucket from the parser.
 * @param {Array<Object>} allMatches - Flat array of all matches (for oldest-entry detection).
 * @returns {Object|null} Processed day object or null if empty.
 * @private
 */
function transformBucket(bucket, allMatches, hasBridge) {
  // No ranked entries for this day: player didn't play.
  // Emit a minimal +0 card so the season grid shows the gap instead of hiding it.
  // applyDayUpdate already guards against matches === 0, so this never affects history or AVG calculations.
  if (!bucket.entries || bucket.entries.length === 0) {
    return {
      label: bucket.label,
      rank: bucket.rank,
      winRate: '0%',
      wins: 0,
      entries: [],
      netChange: '+0',
      netIsEstimated: false,
      netIsApiCorrupted: false,
      currentElo: bucket.headerElo ?? null,
      totalMatches: 0,
      totalKills: 0,
      avgKills: '0.00'
    };
  }

  const oldestMatch = allMatches[allMatches.length - 1];
  let netNum = 0;
  let netIsEstimated = false;

  for (const entry of bucket.entries) {
    const isAbsoluteOldest = (entry === oldestMatch);
    if (isAbsoluteOldest && !hasBridge) {
      // No bridge: oldest match delta is unknown — force 0 to avoid phantom gains.
      entry.change = 0;
      if (entry.isGrouped) netIsEstimated = true;
    } else if (isAbsoluteOldest && hasBridge) {
      // Bridge available: delta already computed by computeEloDeltas — preserve it.
      if (entry.isGrouped) netIsEstimated = true;
    }
    netNum += entry.change;
  }

  // apiNetChange === null means the API explicitly signals corrupted/missing data for this day.
  // NOTE: We do NOT use bucket.apiNetChange as the netNum override anymore.
  // The Oli API sets `start` to the ELO *after* the first match of the day, silently
  // dropping that match's delta from the `change` field. The math fallback above
  // (summing per-match deltas) is correct and must be the single source of truth.
  const netIsApiCorrupted = bucket.apiNetChange === null;

  const chips = bucket.entries
    .map(e => buildChipString(e, e === oldestMatch && !hasBridge))
    .filter(Boolean);

  const computedTotal = countTotalMatches(chips);
  const totalKills = bucket.entries.reduce((s, e) => s + (e.kills || 0), 0);
  const avgKills = computedTotal > 0
    ? (totalKills / computedTotal).toFixed(2)
    : '0.00';

  return {
    label: bucket.label,
    rank: bucket.rank,
    winRate: bucket.winRate,
    wins: bucket.wins ?? null,
    entries: chips,
    netChange: netNum >= 0 ? `+${netNum}` : `${netNum}`,
    netIsEstimated,
    netIsApiCorrupted,
    apiNetStart:  bucket.apiNetStart  ?? null,
    apiNetEnd:    bucket.apiNetEnd    ?? null,
    currentElo: bucket.entries[0].elo,
    totalMatches: computedTotal,
    totalKills,
    avgKills
  };
}

/**
 * Builds the ELO progression array used by the chart component.
 * Iterates all buckets from oldest to newest.
 *
 * @param {Array<Object>} dayBuckets - Raw day buckets from the parser (newest first).
 * @returns {Array<{ elo: number, label: string, kills: number|null, matchCount: number, delta: number }>} Progression for charts.
 * @private
 */
function buildProgression(dayBuckets) {
  const progression = [];
  let cumulativeMatches = 0;

  for (let i = dayBuckets.length - 1; i >= 0; i--) {
    const bucket = dayBuckets[i];
    if (!bucket.entries || bucket.entries.length === 0) continue;

    for (let j = bucket.entries.length - 1; j >= 0; j--) {
      const entry = bucket.entries[j];
      if (entry.elo == null) continue;

      const count = entry.hasManualDelta ? (entry.groupedCount || 1) : 1;
      cumulativeMatches += count;
      progression.push({
        elo: entry.elo,
        label: `${bucket.label} • ${entry.isGrouped ? 'Group' : 'Match'}`,
        kills: entry.kills,
        matchCount: cumulativeMatches,
        delta: count
      });
    }
  }

  return progression;
}

/**
 * Transforms raw parsed player data into the final API response shape.
 * Main entry point for data transformation.
 *
 * @param {Object} parsed - Output from `parsePlayerPage`.
 * @param {string} parsed.canonicalUsername - Resolved username.
 * @param {string|null} parsed.headerRank - Current rank from header.
 * @param {number|null} parsed.headerElo - Current ELO from header.
 * @param {Array<Object>} parsed.dayBuckets - Raw day buckets.
 * @param {string} parsed.url - Original source URL.
 * @param {Object}  [options]           - Optional transformation options.
 * @param {number|null} [options.bridgeElo] - ELO bridge from day-before-yesterday history entry.
 *   Injected by `playerService` for non-overlay requests. See docs/history-persistence-policy.md §6.
 * @returns {{ username: string, days: Object[], progression: Object[], url: string, message?: string }} Final API response object.
 */
function transformPlayerData({ canonicalUsername, avatar = null, headerRank, headerElo, promotionProgression = null, dayBuckets, url }, { bridgeElo } = {}) {
  const allMatches = dayBuckets.flatMap(b => b.entries);
  const hasBridge = bridgeElo != null;

  computeEloDeltas(allMatches, bridgeElo);

  const filledBuckets = dayBuckets.filter(b => b.entries.length > 0);

  // No matches at all — return a minimal fallback with current status
  if (filledBuckets.length === 0) {
    const fallbackDay = {
      label: 'Live Session',
      rank: headerRank,
      currentElo: headerElo,
      entries: [],
      totalMatches: 0,
      netChange: '+0',
      winRate: '0%'
    };
    return {
      username: canonicalUsername,
      avatar,
      headerElo: headerElo ?? null,
      promotionProgression: promotionProgression ?? null,
      days: [fallbackDay],
      message: 'No recent matches found, but showing current status.',
      url
    };
  }

  const days = dayBuckets
    .map(b => transformBucket(b, allMatches, hasBridge))
    .filter(Boolean);

  const progression = buildProgression(dayBuckets);
  const rawBuckets = filledBuckets; // Preserved for test compatibility (scraper.test.js)

  // headerElo = ranked_stats.elo (real-time snapshot from Oli API).
  // headerRank = ranked_stats.rank (real-time rank from Oli API).
  // Both propagated for simplified layout — normal layout uses days[0] for netChange consistency.
  return { username: canonicalUsername, avatar, headerElo: headerElo ?? null, headerRank: headerRank ?? null, promotionProgression: promotionProgression ?? null, days, progression, url, rawBuckets };
}

module.exports = {
  transformPlayerData
};
