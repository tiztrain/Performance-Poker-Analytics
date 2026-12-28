// Re-raising with one pair after Hero bet or raised on the same street and was raised.

import { firstPostflopSpot, heroAggressedBefore, heroFacingBet, heroPairClass } from '../spots.js';

export default {
  id: 'onePairReraise',
  title: 'Re-raising with one pair',
  costType: 'measured',
  advice: 'A raise of your bet usually beats one pair: call or fold rather than raising again.',
  find(hand) {
    return firstPostflopSpot(hand, (street, index, a) => {
      if (a.action !== 'raise' || !heroAggressedBefore(hand, street, index)) return false;
      if (!heroFacingBet(hand, street, index)) return false;
      const cls = heroPairClass(hand, street);
      return cls === 'topPair' || cls === 'onePair';
    });
  },
};
