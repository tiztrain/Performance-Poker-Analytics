// ---------- Leak tracker: shared helpers for detectors ----------
// Small questions detectors ask about a hand: Hero's hole cards as ranks, Hero's first real
// preflop action, and whether Hero faced a bet. Pure, like the rest of src/engine.

import { HAND_NAMES, bestHand, parseCard } from '../cards.js';
import { computeHandPositions } from '../positions.js';

export const POSTFLOP_STREETS = ['flop', 'turn', 'river'];
const PAIR = HAND_NAMES.indexOf('Pair');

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

// Chips each player had in on this street before action `index`.
export function streetTotalsBefore(hand, street, index) {
  const acts = hand.streets[street] || [];
  const totals = {};
  for (let i = 0; i < index; i++) {
    const a = acts[i];
    if (a.action === 'raise') totals[a.player] = a.to;
    else if (a.amount > 0) totals[a.player] = (totals[a.player] || 0) + a.amount;
  }
  return totals;
}

// True when someone else bet or raised on this street before Hero's action at `index`, and Hero
// hadn't put in as much as them yet: Hero is facing a bet.
export function heroFacingBet(hand, street, index) {
  const totals = streetTotalsBefore(hand, street, index);
  const hero = totals.Hero || 0;
  return Object.entries(totals).some(([p, v]) => p !== 'Hero' && v > hero);
}

// The chips Hero needs to call at `index`: the most anyone else has in on this street, less
// what Hero has in.
export function heroToCall(hand, street, index) {
  const totals = streetTotalsBefore(hand, street, index);
  const others = Object.entries(totals).filter(([p]) => p !== 'Hero');
  const most = others.length ? Math.max(...others.map(([, v]) => v)) : 0;
  return Math.max(0, most - (totals.Hero || 0));
}

// True when Hero bet or raised earlier on this street, before `index`.
export function heroAggressedBefore(hand, street, index) {
  return (hand.streets[street] || [])
    .slice(0, index)
    .some(a => a.player === 'Hero' && (a.action === 'bet' || a.action === 'raise'));
}

// Hero's made hand on `street`, from the hole cards and the board then:
//   'topPair': exactly one pair, made by a hole card pairing the highest board card
//   'onePair': exactly one pair that uses a hole card (a pocket pair, or a hole card pairing the
//              board); a pair only on the board doesn't count
//   null otherwise (no pair of Hero's own, or two pair or better)
export function heroPairClass(hand, street) {
  const board = boardOn(hand, street).filter(Boolean);
  if (!hand.heroCards || hand.heroCards.length !== 2 || board.length < 3) return null;
  const best = bestHand(hand.heroCards, board);
  if (!best || best.category !== PAIR) return null;
  const hole = hand.heroCards.map(parseCard).map(c => c.rank);
  const ranks = board.map(parseCard).map(c => c.rank);
  const pairsBoard = hole.filter(r => ranks.includes(r));
  const pocket = hole[0] === hole[1];
  if (!pocket && !pairsBoard.length) return null;
  if (!pocket && pairsBoard.includes(Math.max(...ranks))) return 'topPair';
  return 'onePair';
}

// The first postflop action of Hero's that `test(street, index, action)` accepts, as a spot.
export function firstPostflopSpot(hand, test) {
  for (const street of POSTFLOP_STREETS) {
    const acts = hand.streets[street] || [];
    for (let index = 0; index < acts.length; index++) {
      if (acts[index].player === 'Hero' && test(street, index, acts[index])) return { street, index };
    }
  }
  return null;
}
