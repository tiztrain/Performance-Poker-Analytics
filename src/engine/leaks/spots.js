// ---------- Leak tracker: shared helpers for detectors ----------
// Small questions detectors ask about a hand: Hero's hole cards as ranks, Hero's first real
// preflop action, and whether Hero faced a bet. Pure, like the rest of src/engine.

import { parseCard } from '../cards.js';
import { computeHandPositions } from '../positions.js';

export const POSTFLOP_STREETS = ['flop', 'turn', 'river'];

// Hero's hole cards as { high, low, pair, suited, hasAce }, ranks 2..14. Null without two cards.
export function heroHoleCards(hand) {
  if (!hand.heroCards || hand.heroCards.length !== 2) return null;
  const [a, b] = hand.heroCards.map(parseCard);
  const high = Math.max(a.rank, b.rank);
  const low = Math.min(a.rank, b.rank);
  return { high, low, pair: high === low, suited: a.suit === b.suit, hasAce: high === 14 };
}

export function heroInBigBlind(hand) {
  return computeHandPositions(hand).get('Hero') === 'BB';
}

// Index of Hero's first preflop action that isn't posting a blind, or -1.
export function heroFirstPreflopIndex(hand) {
  return hand.streets.preflop.findIndex(a => a.player === 'Hero' && a.action !== 'post');
}

// The board as it stood on `street`.
export function boardOn(hand, street) {
  if (street === 'flop') return hand.board.flop;
  if (street === 'turn') return [...hand.board.flop, hand.board.turn];
  if (street === 'river') return [...hand.board.flop, hand.board.turn, hand.board.river];
  return [];
}

// True when someone else bet or raised on this street before Hero's action at `index`, and Hero
// hadn't put in as much as them yet: Hero is facing a bet.
export function heroFacingBet(hand, street, index) {
  const acts = hand.streets[street] || [];
  const totals = {};
  for (let i = 0; i < index; i++) {
    const a = acts[i];
    if (a.action === 'raise') totals[a.player] = a.to;
    else if (a.amount > 0) totals[a.player] = (totals[a.player] || 0) + a.amount;
  }
  const hero = totals.Hero || 0;
  return Object.entries(totals).some(([p, v]) => p !== 'Hero' && v > hero);
}
