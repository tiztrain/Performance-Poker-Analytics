// ---------- Leak tracker: run detectors, cost their spots, judge and rank them ----------
// Every file in ./detectors is a detector, picked up automatically (Vite's import.meta.glob), so
// adding a leak means adding one file. Each detector exports:
//   { id, title, costType: 'measured' | 'frequency', advice, find(hand) -> { street, index } | null }
// find returns at most one spot per hand: the first match.
//
// Results are worked out from the hands every time and never stored. Each spot has two figures,
// both "Measured cost vs folding" (cost.js): Actual, and Luck-adjusted, where an all-in's result
// is replaced by its expected value (luck.js). Confidence and ranking use the luck-adjusted one.

import { decisionCost, costPer100 } from './cost.js';
import { allInLuck } from './luck.js';
import { confidenceOf, meanAndSe } from './confidence.js';
import { LEAK_CONFIG } from './config.js';
import { handSortKey } from '../grouping.js';

const modules = import.meta.glob('./detectors/*.js', { eager: true });
export const DETECTORS = Object.values(modules)
  .map(m => m.default)
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

const byTime = (a, b) => (handSortKey(a) < handSortKey(b) ? -1 : handSortKey(a) > handSortKey(b) ? 1 : 0);
const sum = (xs, f) => xs.reduce((t, x) => t + f(x), 0);

// The spots one detector finds, each costed. `luck(hand)` returns { chips, adjusted }; tests can
// pass a stand-in.
export function findSpots(detector, hands, { luck = allInLuck } = {}) {
  const spots = [];
  for (const hand of hands) {
    const spot = detector.find(hand);
    if (!spot) continue;
    const cost = decisionCost(hand, spot.street, spot.index);
    if (!cost) continue;
    const l = luck(hand);
    spots.push({
      hand,
      handId: hand.id,
      street: spot.street,
      index: spot.index,
      action: hand.streets[spot.street][spot.index].action,
      actualBB: cost.bb,
      adjustedBB: (cost.chips - l.chips) / hand.bb,
      luckAdjusted: l.adjusted,
      handNetBB: hand.heroNetBB,
    });
  }
  // Biggest luck-adjusted loss first; wins are kept, since listing only losses would make
  // everything look like a leak.
  spots.sort((a, b) => a.adjustedBB - b.adjustedBB || byTime(a.hand, b.hand));
  return spots;
}

// One detector over the hands. `recentIds` is the set of hand IDs in the recent window: cost for
// ranking comes from those, confidence from every hand.
export function runDetector(detector, hands, { luck, recentIds = null, config = LEAK_CONFIG } = {}) {
  const spots = findSpots(detector, hands, { luck });
  const actualBB = sum(spots, s => s.actualBB);
  const adjustedBB = sum(spots, s => s.adjustedBB);
  const confidence = confidenceOf(
    spots.map(s => s.adjustedBB),
    config,
  );
  const recentSpots = recentIds ? spots.filter(s => recentIds.has(s.handId)) : spots;
  const recentHands = recentIds ? recentIds.size : hands.length;
  const recentCostPer100 = costPer100(
    sum(recentSpots, s => s.adjustedBB),
    recentHands,
  );
  const weight = config.weights[confidence.level] || 0;
  const history = compareWindows(spots, recentSpots, hands.length, recentHands, config);
  return {
    detector,
    spots,
    n: spots.length,
    actualBB,
    adjustedBB,
    wins: spots.filter(s => s.adjustedBB > 0).length,
    losses: spots.filter(s => s.adjustedBB < 0).length,
    costPer100: costPer100(adjustedBB, hands.length),
    actualCostPer100: costPer100(actualBB, hands.length),
    confidence,
    recentSpots: recentSpots.length,
    recentAdjustedBB: sum(recentSpots, s => s.adjustedBB),
    recentCostPer100,
    priority: !history.fixed && weight && recentCostPer100 > 0 ? recentCostPer100 * weight : 0,
    ...history,
  };
}

// The recent window against the hands before it.
//   fixed: the leak was Possible or Likely before, and the recent spots average break-even or
//          better (with enough of them). Worked out afresh each time, so a leak that comes back
//          leaves the Fixed list by itself.
//   trend: 'improving' or 'worse' when cost per 100 hands changed by more than the set share,
//          'noChange' when it didn't, null when either window has too few spots (or there is no
//          earlier window, as with "All hands").
function compareWindows(spots, recentSpots, allHands, recentHands, config) {
  const recentSet = new Set(recentSpots);
  const before = spots.filter(s => !recentSet.has(s));
  const beforeHands = allHands - recentHands;
  const beforeConfidence =
    beforeHands > 0
      ? confidenceOf(
          before.map(s => s.adjustedBB),
          config,
        )
      : null;
  const recentMean = meanAndSe(recentSpots.map(s => s.adjustedBB)).mean;
  const fixed =
    !!beforeConfidence &&
    (beforeConfidence.level === 'possible' || beforeConfidence.level === 'likely') &&
    recentSpots.length >= config.fixedMinRecentSpots &&
    recentMean >= 0;
  let trend = null;
  const beforeCostPer100 =
    beforeHands > 0
      ? costPer100(
          sum(before, s => s.adjustedBB),
          beforeHands,
        )
      : null;
  const recentCost = costPer100(
    sum(recentSpots, s => s.adjustedBB),
    recentHands,
  );
  if (
    beforeCostPer100 !== null &&
    before.length >= config.trendMinSpots &&
    recentSpots.length >= config.trendMinSpots
  ) {
    const change = recentCost - beforeCostPer100;
    if (beforeCostPer100 !== 0 && Math.abs(change) > config.trendChange * Math.abs(beforeCostPer100)) {
      trend = change < 0 ? 'improving' : 'worse';
    } else trend = 'noChange';
  }
  return { fixed, trend, beforeSpots: before.length, beforeCostPer100, beforeConfidence };
}

// The IDs of the last `n` hands by time (all of them when n is 0 or more than there are).
export function recentHandIds(hands, n) {
  const sorted = hands.slice().sort(byTime);
  return new Set((n > 0 ? sorted.slice(-n) : sorted).map(h => h.id));
}

// Every measured detector over the hands, split the way the page shows them:
//   priorities: up to config.maxPriorities leaks with a recent loss, highest priority first
//   others:     the rest with enough spots that are still losing (lower priority, or no recent loss)
//   fixed:      losing before the recent window, break-even or better in it
//   biggestCost: up to config.maxBiggest leaks by recent cost per 100 hands alone
//   notALeak:   enough spots and the average result is break-even or better
//   collecting: fewer than config.minSpots spots
//   frequency:  the frequency detectors' rows ("cost not measurable"), never ranked with the rest
// `all` has every measured result in detector order. `targets` are the format's stat targets.
export function findLeaks(
  hands,
  { detectors = DETECTORS, luck, recentHands = LEAK_CONFIG.recentHands, config = LEAK_CONFIG, targets = {} } = {},
) {
  const recentIds = recentHandIds(hands, recentHands);
  const all = detectors
    .filter(d => d.costType === 'measured')
    .map(d => runDetector(d, hands, { luck, recentIds, config }));
  const ranked = all.filter(r => r.priority > 0).sort((a, b) => b.priority - a.priority);
  const priorities = ranked.slice(0, config.maxPriorities);
  const level = l => r => !r.fixed && r.confidence.level === l;
  return {
    all,
    priorities,
    others: all.filter(
      r => !r.fixed && !priorities.includes(r) && !['collecting', 'notALeak'].includes(r.confidence.level),
    ),
    fixed: all.filter(r => r.fixed),
    // The top leaks by recent bb lost alone, whatever the confidence: what is costing the most
    // right now, before asking how sure the app is.
    biggestCost: all
      .filter(r => r.recentCostPer100 > 0)
      .sort((a, b) => b.recentCostPer100 - a.recentCostPer100)
      .slice(0, config.maxBiggest),
    notALeak: all.filter(level('notALeak')),
    collecting: all.filter(level('collecting')),
    frequency: detectors
      .filter(d => d.costType === 'frequency')
      .map(d => ({ detector: d, rows: d.measure(hands, { targets }) })),
    recentHands: recentIds.size,
  };
}
