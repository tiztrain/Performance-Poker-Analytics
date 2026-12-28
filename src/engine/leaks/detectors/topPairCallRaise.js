// Calling a raise with top pair after Hero bet or raised on the same street.

import { firstPostflopSpot, heroAggressedBefore, heroFacingBet, heroPairClass } from '../spots.js';

const situation = (hand, street, index) =>
  heroAggressedBefore(hand, street, index) &&
  heroFacingBet(hand, street, index) &&
  heroPairClass(hand, street) === 'topPair';

export default {
  id: 'topPairCallRaise',
  title: 'Calling a raise with top pair after betting',
  costType: 'measured',
  advice: 'When your bet with top pair gets raised, you are often beaten: fold more, especially on later streets.',
  // The spot came up: raised after betting top pair, whatever Hero did.
  chance(hand) {
    return firstPostflopSpot(hand, (street, index) => situation(hand, street, index));
  },
  find(hand) {
    return firstPostflopSpot(hand, (street, index, a) => a.action === 'call' && situation(hand, street, index));
  },
};
