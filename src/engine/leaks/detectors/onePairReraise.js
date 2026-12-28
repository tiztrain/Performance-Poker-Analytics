// Re-raising with one pair after Hero bet or raised on the same street and was raised.

import { firstPostflopSpot, heroAggressedBefore, heroFacingBet, heroPairClass } from '../spots.js';

function situation(hand, street, index) {
  if (!heroAggressedBefore(hand, street, index) || !heroFacingBet(hand, street, index)) return false;
  const cls = heroPairClass(hand, street);
  return cls === 'topPair' || cls === 'onePair';
}

export default {
  id: 'onePairReraise',
  title: 'Re-raising with one pair',
  costType: 'measured',
  advice: 'A raise of your bet usually beats one pair: call or fold rather than raising again.',
  // The spot came up: raised after betting one pair, whatever Hero did.
  chance(hand) {
    return firstPostflopSpot(hand, (street, index) => situation(hand, street, index));
  },
  find(hand) {
    return firstPostflopSpot(hand, (street, index, a) => a.action === 'raise' && situation(hand, street, index));
  },
};
