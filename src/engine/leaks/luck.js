// ---------- Leak tracker: taking all-in luck out of a spot's result ----------
// When Hero was all-in before the river and every remaining player's cards were shown, the
// cards still to come decided the pot, not the decision. Replacing what Hero actually collected
// with Hero's equity share of each pot (expected value: the average over every runout) removes
// that luck. This reuses the All-in EV tab's maths (engine/allInEv.js): flop and turn all-ins
// enumerate every runout exactly; preflop ones use a fixed-seed sample of 20,000 boards, so the
// figure is the same every time.
//
// Multiway all-ins with every hand shown are adjusted too (side pots are handled), not only
// heads-up ones; an all-in where an opponent's cards weren't shown can't be adjusted and keeps
// its actual result.

import { allInEv } from '../allInEv.js';

// Chips of luck in the hand: positive when Hero ran above expectation. 0 when there is nothing
// to adjust. `adjusted` says whether an adjustment was made.
export function allInLuck(hand, options) {
  const r = allInEv(hand, options);
  if (!r || r.skipped) return { chips: 0, adjusted: false };
  return { chips: r.luck, adjusted: true, exact: r.exact };
}
