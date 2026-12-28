// Hero's c-bet % (the same count as the stat panel) against the target range for the format.

import { cbetChance } from '../../statChances.js';

export default {
  id: 'cbetOverall',
  title: 'C-bet overall',
  costType: 'frequency',
  advice: 'Bring your c-bet into the target range: bet more flops if you are under it, fewer if over.',
  measure(hands, { targets = {} } = {}) {
    let hits = 0;
    let chances = 0;
    for (const hand of hands) {
      const chance = cbetChance(hand);
      if (!chance) continue;
      chances++;
      if (chance.took) hits++;
    }
    const pct = chances ? (100 * hits) / chances : null;
    const target = targets.cbet || null;
    let gap = null;
    if (target && pct !== null) gap = pct < target.min ? pct - target.min : pct > target.max ? pct - target.max : 0;
    return [{ label: 'C-bet', hits, chances, pct, target, gap }];
  },
};
