// Calling a big bet with top pair when Hero hadn't bet or raised on that street: an all-in, a bet
// of at least 60% of the pot, or a call of 10bb or more.

import { firstPostflopSpot, heroAggressedBefore, heroFacingBet, heroPairClass, heroToCall } from '../spots.js';

// The bet or raise Hero is calling: the last one before `index` on this street, as a share of the
// pot before it, and whether it was all-in.
function lastBet(hand, street, index) {
  const acts = hand.streets[street];
  const contrib = {};
  let last = null;
  for (let i = 0; i < index; i++) {
    const a = acts[i];
    const before = contrib[a.player] || 0;
    if (a.action === 'raise') contrib[a.player] = a.to;
    else if (a.amount > 0) contrib[a.player] = before + a.amount;
    if ((a.action === 'bet' || a.action === 'raise') && a.player !== 'Hero') {
      const size = contrib[a.player] - before;
      last = { share: a.potBefore > 0 ? size / a.potBefore : 0, allin: !!a.allin };
    }
  }
  return last;
}

export default {
  id: 'topPairCallBigBet',
  title: 'Calling big bets with top pair',
  costType: 'measured',
  advice: 'Big bets into a player who has not shown strength are often strong: top pair is a bluff-catcher there.',
  find(hand) {
    return firstPostflopSpot(hand, (street, index, a) => {
      if (a.action !== 'call' || heroAggressedBefore(hand, street, index)) return false;
      if (!heroFacingBet(hand, street, index) || heroPairClass(hand, street) !== 'topPair') return false;
      const bet = lastBet(hand, street, index);
      if (!bet) return false;
      return bet.allin || a.allin || bet.share >= 0.6 || heroToCall(hand, street, index) >= 10 * hand.bb;
    });
  },
};
