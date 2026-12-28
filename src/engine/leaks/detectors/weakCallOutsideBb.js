// Calling a single raise before the flop, outside the big blind, with a weak hand: no pair, no
// ace, the lower card 9 or below, and either a king or queen high or offsuit.

import { heroFirstPreflopIndex, heroHoleCards, heroInBigBlind } from '../spots.js';

export default {
  id: 'weakCallOutsideBb',
  title: 'Calling raises with weak hands',
  costType: 'measured',
  advice: 'Fold K9, Q9 and low offsuit hands to a raise unless you are in the big blind.',
  find(hand) {
    const cards = heroHoleCards(hand);
    if (!cards || cards.pair || cards.hasAce || cards.low > 9) return null;
    const kingOrQueenHigh = cards.high === 13 || cards.high === 12;
    if (!kingOrQueenHigh && cards.suited) return null;
    if (heroInBigBlind(hand)) return null;
    const pre = hand.streets.preflop;
    const index = heroFirstPreflopIndex(hand);
    if (index === -1 || pre[index].action !== 'call') return null;
    const raises = pre.slice(0, index).filter(a => a.action === 'raise').length;
    if (raises !== 1) return null;
    return { street: 'preflop', index };
  },
};
