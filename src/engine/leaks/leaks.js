// ---------- Leak tracker: run detectors and cost their spots ----------
// Every file in ./detectors is a detector, picked up automatically (Vite's import.meta.glob), so
// adding a leak means adding one file. Each detector exports:
//   { id, title, costType: 'measured' | 'frequency', advice, find(hand) -> { street, index } | null }
// find returns at most one spot per hand: the first match.
//
// Results are worked out from the hands every time and never stored. Costs here are the
// "Measured cost vs folding" from cost.js and are NOT yet adjusted for all-in luck.

import { decisionCost, costPer100 } from './cost.js';
import { handSortKey } from '../grouping.js';

const modules = import.meta.glob('./detectors/*.js', { eager: true });
export const DETECTORS = Object.values(modules)
  .map(m => m.default)
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

// One detector over a list of hands. Spots are sorted biggest loss first; wins are kept, since
// listing only losses would make everything look like a leak.
export function runDetector(detector, hands) {
  const spots = [];
  for (const hand of hands) {
    const spot = detector.find(hand);
    if (!spot) continue;
    const cost = decisionCost(hand, spot.street, spot.index);
    if (!cost) continue;
    spots.push({
      hand,
      handId: hand.id,
      street: spot.street,
      index: spot.index,
      action: hand.streets[spot.street][spot.index].action,
      costBB: cost.bb,
      handNetBB: hand.heroNetBB,
    });
  }
  spots.sort((a, b) => a.costBB - b.costBB || (handSortKey(a.hand) < handSortKey(b.hand) ? -1 : 1));
  const totalBB = spots.reduce((sum, s) => sum + s.costBB, 0);
  return {
    detector,
    spots,
    n: spots.length,
    totalBB,
    meanBB: spots.length ? totalBB / spots.length : null,
    wins: spots.filter(s => s.costBB > 0).length,
    losses: spots.filter(s => s.costBB < 0).length,
    costPer100: costPer100(totalBB, hands.length),
  };
}

// Every measured detector over the hands, in detector order.
export function findLeaks(hands, detectors = DETECTORS) {
  return detectors.filter(d => d.costType === 'measured').map(d => runDetector(d, hands));
}
