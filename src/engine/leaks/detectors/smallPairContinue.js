// Calling or raising a bet after the flop with 22-66 when it is an underpair: no set, and below
// the highest board card. The first such decision in the hand is the spot.

import { parseCard } from '../../cards.js';
import { POSTFLOP_STREETS, boardOn, heroFacingBet, heroHoleCards } from '../spots.js';

export default {
  id: 'smallPairContinue',
  title: 'Continuing with a small underpair',
  costType: 'measured',
  advice: 'With 22-66 below the top board card and no set, fold to a bet unless the price is very good.',
  find(hand) {
    const cards = heroHoleCards(hand);
    if (!cards || !cards.pair || cards.high > 6) return null;
    for (const street of POSTFLOP_STREETS) {
      const board = boardOn(hand, street).filter(Boolean).map(parseCard);
      if (board.length < 3) return null;
      if (board.some(c => c.rank === cards.high)) return null; // a set from here on
      const topBoard = Math.max(...board.map(c => c.rank));
      if (cards.high >= topBoard) continue;
      const acts = hand.streets[street];
      for (let index = 0; index < acts.length; index++) {
        const a = acts[index];
        if (a.player !== 'Hero') continue;
        if (a.action === 'fold') return null;
        if ((a.action === 'call' || a.action === 'raise') && heroFacingBet(hand, street, index)) {
          return { street, index };
        }
      }
    }
    return null;
  },
};
