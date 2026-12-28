// Calling or raising a bet after the flop with 22-66 when it is an underpair: no set, below the
// highest board card, and no straight, flush or better made with a hole card (55 on 8-6-4-7 is a
// straight, not an underpair). Paired boards still count. The first such decision in the hand is
// the spot.

import { HAND_NAMES, bestHand, compareEval, parseCard } from '../../cards.js';
import { POSTFLOP_STREETS, boardOn, heroFacingBet, heroHoleCards } from '../spots.js';

const STRAIGHT = HAND_NAMES.indexOf('Straight');

// True when Hero's best five cards are a straight or better and beat what the board alone makes,
// so a hole card plays in it.
function madeStrongHand(heroCards, board) {
  const hero = bestHand(heroCards, board);
  if (!hero || hero.category < STRAIGHT) return false;
  const boardOnly = board.length === 5 ? bestHand([], board) : null;
  return !boardOnly || compareEval(hero, boardOnly) > 0;
}

const detector = {
  id: 'smallPairContinue',
  title: 'Continuing with a small underpair',
  costType: 'measured',
  advice: 'With 22-66 below the top board card and no set, fold to a bet unless the price is very good.',
  // The spot came up: Hero's first action facing a bet with the underpair, whatever it was.
  chance(hand) {
    const cards = heroHoleCards(hand);
    if (!cards || !cards.pair || cards.high > 6) return null;
    for (const street of POSTFLOP_STREETS) {
      const boardCards = boardOn(hand, street).filter(Boolean);
      const board = boardCards.map(parseCard);
      if (board.length < 3) return null;
      if (board.some(c => c.rank === cards.high)) return null; // a set from here on
      const topBoard = Math.max(...board.map(c => c.rank));
      if (cards.high >= topBoard) continue;
      if (madeStrongHand(hand.heroCards, boardCards)) return null; // made a straight or better
      const acts = hand.streets[street];
      for (let index = 0; index < acts.length; index++) {
        const a = acts[index];
        if (a.player === 'Hero' && heroFacingBet(hand, street, index)) return { street, index };
      }
    }
    return null;
  },
  find(hand) {
    const spot = detector.chance(hand);
    if (!spot) return null;
    const a = hand.streets[spot.street][spot.index].action;
    return a === 'call' || a === 'raise' ? spot : null;
  },
};

export default detector;
