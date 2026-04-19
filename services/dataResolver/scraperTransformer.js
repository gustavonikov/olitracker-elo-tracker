/**
 * ScraperTransformer
 * Pure business logic: receives raw parsed data and produces the final JSON
 * consumed by the API (days, chips, netChange, progression, etc.).
 * No I/O, no Cheerio, no HTTP — fully unit-testable.
 */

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
 * @returns {void}
 * @private
 */
function computeEloDeltas(allMatches) {
  for (let i = 0; i < allMatches.length - 1; i++) {
    const current = allMatches[i];
    const previous = allMatches[i + 1];

    const diff = current.elo - previous.elo;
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
function transformBucket(bucket, allMatches) {
  if (!bucket.entries || bucket.entries.length === 0) return null;

  const oldestMatch = allMatches[allMatches.length - 1];
  let netNum = 0;
  let netIsEstimated = false;

  for (const entry of bucket.entries) {
    const isAbsoluteOldest = (entry === oldestMatch);
    if (isAbsoluteOldest) {
      entry.change = 0;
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
    .map(e => buildChipString(e, e === oldestMatch))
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
 * @returns {{ username: string, days: Object[], progression: Object[], url: string, message?: string }} Final API response object.
 */
function transformPlayerData({ canonicalUsername, headerRank, headerElo, dayBuckets, url }) {
  const allMatches = dayBuckets.flatMap(b => b.entries);

  computeEloDeltas(allMatches);

  const filledBuckets = dayBuckets.filter(b => b.entries.length > 0);

  // No matches at all — return a minimal fallback with current status
  if (filledBuckets.length === 0) {
    const fallbackDay = {
      label: 'Live Session',
      rank: headerRank,
      currentElo: headerElo,
      entries: [],
      totalMatches: 0,
      netChange: '0',
      winRate: '0%'
    };
    return {
      username: canonicalUsername,
      days: [fallbackDay],
      message: 'No recent matches found, but showing current status.',
      url
    };
  }

  const days = dayBuckets
    .map(b => transformBucket(b, allMatches))
    .filter(Boolean);

  const progression = buildProgression(dayBuckets);
  const rawBuckets = filledBuckets; // Preserved for test compatibility (scraper.test.js)

  return { username: canonicalUsername, days, progression, url, rawBuckets };
}

module.exports = {
  transformPlayerData
};
