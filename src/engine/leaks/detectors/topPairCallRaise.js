// Calling a raise with top pair after Hero bet or raised on the same street.

import { firstPostflopSpot, heroAggressedBefore, heroFacingBet, heroPairClass } from '../spots.js';

export default {
  id: 'topPairCallRaise',
  title: 'Calling a raise with top pair after betting',
  costType: 'measured',
  advice: 'When your bet with top pair gets raised, you are often beaten: fold more, especially on later streets.',
  find(hand) {
    return firstPostflopSpot(
      hand,
      (street, index, a) =>
        a.action === 'call' &&
        heroAggressedBefore(hand, street, index) &&
        heroFacingBet(hand, street, index) &&
        heroPairClass(hand, street) === 'topPair',
    );
  },
};
