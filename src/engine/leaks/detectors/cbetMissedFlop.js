// How often Hero c-bets (bets the flop after making the last raise before it) when the flop gave
// Hero no pair, split by heads-up in position, heads-up out of position and multiway. A frequency,
// not a cost: a missed bet can't show what it would have won.

import { cbetChance } from '../../statChances.js';
import { hasPositionOn } from '../../positions.js';
import { heroHoleCards } from '../spots.js';
import { parseCard } from '../../cards.js';

const SPLITS = [
  { key: 'ip', label: 'Heads-up, in position' },
  { key: 'oop', label: 'Heads-up, out of position' },
  { key: 'multiway', label: 'Multiway' },
];

// True when neither hole card pairs the flop and Hero has no pocket pair.
function noPair(hand) {
  const cards = heroHoleCards(hand);
  if (!cards || cards.pair) return false;
  const flop = hand.board.flop.map(parseCard).map(c => c.rank);
  return !flop.includes(cards.high) && !flop.includes(cards.low);
}

// Players still in when the flop was dealt.
function flopPlayers(hand) {
  const folded = new Set(hand.streets.preflop.filter(a => a.action === 'fold').map(a => a.player));
  return hand.seats.map(s => s.name).filter(n => !folded.has(n));
}

export default {
  id: 'cbetMissedFlop',
  title: 'C-betting when the flop misses you',
  costType: 'frequency',
  advice: 'Heads-up, keep betting many flops that miss you, especially in position; check more multiway.',
  measure(hands) {
    const counts = Object.fromEntries(SPLITS.map(s => [s.key, { hits: 0, chances: 0 }]));
    for (const hand of hands) {
      const chance = cbetChance(hand);
      if (!chance || !noPair(hand)) continue;
      const players = flopPlayers(hand);
      let key = 'multiway';
      if (players.length === 2) {
        const ip = hasPositionOn(
          hand,
          'Hero',
          players.filter(p => p !== 'Hero'),
        );
        if (ip === null) continue;
        key = ip ? 'ip' : 'oop';
      }
      counts[key].chances++;
      if (chance.took) counts[key].hits++;
    }
    const all = SPLITS.reduce(
      (t, s) => ({ hits: t.hits + counts[s.key].hits, chances: t.chances + counts[s.key].chances }),
      { hits: 0, chances: 0 },
    );
    return [{ label: 'All, no pair', ...all }, ...SPLITS.map(s => ({ label: s.label, ...counts[s.key] }))].map(r => ({
      ...r,
      pct: r.chances ? (100 * r.hits) / r.chances : null,
      target: null,
    }));
  },
};
