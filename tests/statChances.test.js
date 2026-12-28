import { describe, it, expect } from 'vitest';
import { parseHand } from '../src/engine/parser.js';
import { computeStats } from '../src/engine/stats.js';
import { cbetChance, foldToCbetChance, heroChipsBehind, threeBetChance } from '../src/engine/statChances.js';

// A 4-handed hand at 100/200, ante 25. Seat 1 (p1) is the small blind, seat 2 (p2) the big blind,
// Hero in seat 3, p4 on the button. Player IDs are made up, like src/sample-hand.js.
function hand(preflop, flop = [], { heroStack = 10000, blinds } = {}) {
  const blindLines = blinds || ['p1: posts small blind 100', 'p2: posts big blind 200'];
  const lines = [
    'CoinPoker Hand #900000000500: NLH (100/200/25) 2026/12/01 20:00:00 AEST',
    "Tournament 'Test' '1' 4-max Seat #4 is the button",
    'Seat 1: p1 (10,000 in chips)',
    'Seat 2: p2 (10,000 in chips)',
    `Seat 3: Hero (${heroStack.toLocaleString('en-US')} in chips)`,
    'Seat 4: p4 (10,000 in chips)',
    'p1: posts ante 25',
    'p2: posts ante 25',
    'Hero: posts ante 25',
    'p4: posts ante 25',
    ...blindLines,
    '*** HOLE CARDS ***',
    'Dealt to Hero [As Kd]',
    ...preflop,
  ];
  if (flop) lines.push('*** FLOP *** [7c 4d 2h]', ...flop);
  lines.push('*** SUMMARY ***', 'Total pot 1,000');
  return parseHand(lines.join('\n'));
}

describe('3-bet chances', () => {
  it('counts facing one raise with chips to re-raise, and the re-raise itself', () => {
    const h = hand(['p4: raises 300 to 500', 'p1: folds', 'p2: folds', 'Hero: raises 900 to 1,400'], null);
    expect(threeBetChance(h)).toEqual({ took: true, index: 5 });
    expect(computeStats([h]).raw).toMatchObject({ threeBetOpps: 1, threeBets: 1 });
  });

  it('does not count a hand where Hero folded before anyone raised', () => {
    const h = hand(['Hero: folds', 'p4: raises 300 to 500', 'p1: folds', 'p2: folds'], null);
    expect(threeBetChance(h)).toBe(null);
    expect(computeStats([h]).raw.threeBetOpps).toBe(0);
  });

  it('does not count facing a raise and a re-raise (a 4-bet spot), nor call it a 3-bet', () => {
    const h = hand(
      ['p4: raises 300 to 500', 'p1: raises 1,000 to 1,500', 'p2: folds', 'Hero: raises 2,000 to 3,500'],
      null,
    );
    expect(threeBetChance(h)).toBe(null);
    const stats = computeStats([h]).raw;
    expect(stats.threeBetOpps).toBe(0);
    expect(stats.threeBets).toBe(0);
  });

  it('does not count a re-raise made after Hero first called (that is a later decision)', () => {
    const h = hand(
      [
        'p4: raises 300 to 500',
        'p1: folds',
        'p2: folds',
        'Hero: calls 500',
        'p4: raises 1,000 to 1,500',
        'Hero: raises 2,000 to 3,500',
      ],
      null,
    );
    expect(threeBetChance(h)).toEqual({ took: false, index: 5 });
  });

  it('does not count an open Hero can only call because calling puts Hero all-in', () => {
    const h = hand(['p4: raises 1,000 to 1,200', 'p1: folds', 'p2: folds', 'Hero: ALLIN 1,000'], null, {
      heroStack: 1025,
    });
    expect(heroChipsBehind(h, 'preflop', 5)).toBe(1000);
    expect(threeBetChance(h)).toBe(null);
  });

  it('does not count an all-in open', () => {
    const h = hand(['p4: ALLIN 9,975', 'p1: folds', 'p2: folds', 'Hero: folds'], null);
    expect(threeBetChance(h)).toBe(null);
  });

  // Leak tracker spec, section 8: a 3-bet chance needs the amount to call to be less than Hero's stack.
  it("does not count an open where the amount to call equals Hero's whole stack", () => {
    // 1,025 starting chips less the 25 ante leaves 1,000 behind; calling the 1,000 open uses it all.
    const h = hand(['p4: raises 800 to 1,000', 'p1: folds', 'p2: folds', 'Hero: folds'], null, { heroStack: 1025 });
    expect(threeBetChance(h)).toBe(null);
  });

  it('counts an open where Hero has one chip more than the amount to call', () => {
    const h = hand(['p4: raises 800 to 1,000', 'p1: folds', 'p2: folds', 'Hero: folds'], null, { heroStack: 1026 });
    expect(threeBetChance(h)).toEqual({ took: false, index: 5 });
  });

  it('counts the big blind already posted toward what Hero has in, so it is a chance with chips to spare', () => {
    // Hero in the big blind with 1,125: 900 behind after ante and blind. The open to 1,000 costs
    // 800 more, so Hero can still re-raise.
    const h = hand(['p4: raises 800 to 1,000', 'p1: folds', 'Hero: raises 900 to 1,100'], null, {
      heroStack: 1125,
      blinds: ['p1: posts small blind 100', 'Hero: posts big blind 200'],
    });
    expect(threeBetChance(h)).toEqual({ took: true, index: 4 });
  });

  it('counts a limp followed by a re-raise over the raise', () => {
    const h = hand(
      ['Hero: calls 200', 'p4: raises 400 to 600', 'p1: folds', 'p2: folds', 'Hero: raises 1,200 to 1,800'],
      null,
    );
    expect(threeBetChance(h)).toEqual({ took: true, index: 6 });
  });
});

describe('c-bet chances', () => {
  const pre = ['Hero: raises 300 to 500', 'p4: folds', 'p1: folds', 'p2: calls 300'];

  it('counts a flop checked to the preflop raiser, and the bet', () => {
    expect(cbetChance(hand(pre, ['p2: checks', 'Hero: bets 600']))).toEqual({ took: true, index: 1 });
    expect(cbetChance(hand(pre, ['p2: checks', 'Hero: checks']))).toEqual({ took: false, index: 1 });
  });

  it('does not count a flop where someone bet before Hero', () => {
    const h = hand(pre, ['p2: bets 600', 'Hero: calls 600']);
    expect(cbetChance(h)).toBe(null);
    expect(computeStats([h]).raw.cbetOpps).toBe(0);
  });

  it('does not count a hand where Hero was all-in before the flop', () => {
    const h = hand(['Hero: ALLIN 2,975', 'p4: folds', 'p1: folds', 'p2: calls 2,775'], [], { heroStack: 3000 });
    expect(cbetChance(h)).toBe(null);
    expect(computeStats([h]).raw.cbetOpps).toBe(0);
  });

  // Leak tracker spec, section 8: a c-bet chance needs Hero to act on the flop.
  it('does not count a flop where Hero had no action because the caller was all-in', () => {
    const h = hand(['Hero: raises 300 to 500', 'p4: folds', 'p1: folds', 'p2: ALLIN 9,775'], [], {});
    expect(cbetChance(h)).toBe(null);
    expect(computeStats([h]).raw.cbetOpps).toBe(0);
  });

  it('does not count a hand where Hero raised but someone else raised last', () => {
    const h = hand(
      ['Hero: raises 300 to 500', 'p4: raises 1,000 to 1,500', 'p1: folds', 'p2: folds', 'Hero: calls 1,000'],
      ['Hero: checks', 'p4: bets 1,000', 'Hero: folds'],
    );
    expect(cbetChance(h)).toBe(null);
    expect(computeStats([h]).raw.cbetOpps).toBe(0);
  });
});

describe('fold to c-bet chances', () => {
  const pre = ['p4: raises 300 to 500', 'p1: folds', 'p2: folds', 'Hero: calls 500'];
  // In this table Hero acts after p4 preflop; on the flop the order is Hero then p4.

  it('counts the preflop raiser betting into Hero, and the fold', () => {
    expect(foldToCbetChance(hand(pre, ['Hero: checks', 'p4: bets 600', 'Hero: folds']))).toEqual({
      took: true,
      index: 2,
    });
    expect(foldToCbetChance(hand(pre, ['Hero: checks', 'p4: bets 600', 'Hero: calls 600']))).toEqual({
      took: false,
      index: 2,
    });
  });

  it('does not count a flop bet from someone who was not the last preflop raiser', () => {
    const multi = hand(
      ['p4: raises 300 to 500', 'p1: folds', 'p2: calls 300', 'Hero: calls 500'],
      ['p2: bets 600', 'Hero: folds', 'p4: folds'],
    );
    expect(foldToCbetChance(multi)).toBe(null);
    expect(computeStats([multi]).raw.facedCbetOpps).toBe(0);
  });

  it('does not count a c-bet that was raised before Hero acted', () => {
    const h = hand(
      ['p4: raises 300 to 500', 'p1: folds', 'p2: calls 300', 'Hero: calls 500'],
      ['p2: checks', 'Hero: checks', 'p4: bets 600', 'p2: raises 1,400 to 2,000', 'Hero: folds'],
    );
    expect(foldToCbetChance(h)).toBe(null);
  });

  it('does not count a hand where Hero was all-in before the flop', () => {
    const h = hand(
      ['p4: raises 300 to 500', 'p1: calls 400', 'p2: folds', 'Hero: ALLIN 475'],
      ['p1: checks', 'p4: bets 600', 'p1: folds'],
      {
        heroStack: 500,
      },
    );
    expect(foldToCbetChance(h)).toBe(null);
    expect(computeStats([h]).raw.facedCbetOpps).toBe(0);
  });
});
