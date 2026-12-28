// ---------- Leak tracker: a leak's cost over time ----------
// One point per day of play (by tournament start, as elsewhere): the luck-adjusted cost per 100
// hands over a rolling window of the last `windowHands` hands up to the end of that day, with the
// number of spots in the window. A single day has too few spots to judge, so the window pools
// many days; a leak that comes up rarely still moves in steps, which is why the spot count is
// shown beside each point. Losses are negative, like the Leaks table's "Cost per 100 hands".

import { groupByTournament, groupStartDate, handSortKey } from '../grouping.js';
import { LEAK_CONFIG } from './config.js';

const byTime = (a, b) => (handSortKey(a) < handSortKey(b) ? -1 : handSortKey(a) > handSortKey(b) ? 1 : 0);

// The day of play each hand belongs to: its tournament's start date.
export function handDays(hands) {
  const day = new Map();
  groupByTournament(hands).forEach(g => {
    const d = groupStartDate(g);
    g.hands.forEach(h => day.set(h.id, d));
  });
  return day;
}

// `spots` is a runDetector result's spots (each with handId and adjustedBB).
// Returns [{ date, costPer100, spots, hands }], oldest first; days before the window first fills
// are left out, so every point covers the same number of hands.
export function leakProgress(spots, hands, { windowHands = LEAK_CONFIG.progressWindow, days = null } = {}) {
  const sorted = hands.slice().sort(byTime);
  if (sorted.length < windowHands) return [];
  const dayOf = days || handDays(hands);
  const result = new Map(spots.map(s => [s.handId, s.adjustedBB]));
  // Running totals, so each window is a subtraction rather than a re-count.
  const bb = [0];
  const count = [0];
  sorted.forEach((h, i) => {
    const r = result.get(h.id);
    bb.push(bb[i] + (r === undefined ? 0 : r));
    count.push(count[i] + (r === undefined ? 0 : 1));
  });
  // The last hand of each day, in time order.
  const lastIndex = new Map();
  sorted.forEach((h, i) => lastIndex.set(dayOf.get(h.id), i));
  return [...lastIndex.entries()]
    .sort((a, b) => a[1] - b[1])
    .filter(([, end]) => end + 1 >= windowHands)
    .map(([date, end]) => {
      const from = end + 1 - windowHands;
      return {
        date,
        costPer100: (100 * (bb[end + 1] - bb[from])) / windowHands,
        spots: count[end + 1] - count[from],
        hands: windowHands,
      };
    });
}
