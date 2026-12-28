// Calling a single raise from the big blind with a low offsuit hand: no pair, the higher card
// jack or below, the lower card 9 or below.

import { heroFirstPreflopIndex, heroHoleCards, heroInBigBlind } from '../spots.js';

const detector = {
  id: 'bbCallLowOffsuit',
  title: 'Calling low offsuit hands in the big blind',
  costType: 'measured',
  advice: 'Fold low offsuit hands to a raise unless the price is excellent.',
  // The spot came up: this hand, facing one raise with Hero's first action, whatever Hero did.
  chance(hand) {
    const cards = heroHoleCards(hand);
    if (!cards || cards.pair || cards.suited || cards.high > 11 || cards.low > 9) return null;
    if (!heroInBigBlind(hand)) return null;
    const pre = hand.streets.preflop;
    const index = heroFirstPreflopIndex(hand);
    if (index === -1) return null;
    if (pre.slice(0, index).filter(a => a.action === 'raise').length !== 1) return null;
    return { street: 'preflop', index };
  },
  find(hand) {
    const spot = detector.chance(hand);
    return spot && hand.streets.preflop[spot.index].action === 'call' ? spot : null;
  },
};

export default detector;
