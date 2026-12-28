import { describe, it, expect } from 'vitest';
import { parseHand } from '../src/engine/parser.js';
import { costPer100, decisionCost } from '../src/engine/leaks/cost.js';

// A 4-handed hand at 100/200, ante 25. p1 small blind, p2 big blind, Hero in seat 3, p4 on the
// button. Player names are made up, like src/sample-hand.js.
function hand(body, stacks = {}) {
  const stack = name => (stacks[name] || 10000).toLocaleString('en-US');
  return parseHand(
    [
      'CoinPoker Hand #900000000600: NLH (100/200/25) 2026/12/01 20:00:00 AEST',
      "Tournament 'Test' '1' 4-max Seat #4 is the button",
      `Seat 1: p1 (${stack('p1')} in chips)`,
      `Seat 2: p2 (${stack('p2')} in chips)`,
      `Seat 3: Hero (${stack('Hero')} in chips)`,
      `Seat 4: p4 (${stack('p4')} in chips)`,
      'p1: posts ante 25',
      'p2: posts ante 25',
      'Hero: posts ante 25',
      'p4: posts ante 25',
      'p1: posts small blind 100',
      'p2: posts big blind 200',
      '*** HOLE CARDS ***',
      'Dealt to Hero [9s 9d]',
      ...body,
    ].join('\n'),
  );
}

describe('decisionCost', () => {
  it('can be positive when the whole hand lost: money in before the decision is not counted', () => {
    // p2 is all-in preflop for 1,000 and wins the main pot. Hero and p4 build a side pot on the
    // flop, and Hero's flop call wins it. Hero lost 525 on the hand, but the call itself put in
    // 500 and got 1,000 back.
    const h = hand(
      [
        'p4: raises 400 to 600',
        'p1: folds',
        'p2: ALLIN 800',
        'Hero: calls 1,000',
        'p4: calls 400',
        '*** FLOP *** [Kc 7d 2h]',
        'p4: bets 500',
        'Hero: calls 500',
        '*** TURN *** [Kc 7d 2h] [3s]',
        'p4: checks',
        'Hero: checks',
        '*** RIVER *** [Kc 7d 2h 3s] [4c]',
        'p4: checks',
        'Hero: checks',
        '*** SHOWDOWN ***',
        'p2: shows [Kd Qd] (a pair of Kings)',
        'Hero: shows [9s 9d] (a pair of Nines)',
        'p4: shows [8c 8d] (a pair of Eights)',
        'Hero collected 1,000 from side pot',
        'p2 collected 3,200 from main pot',
        '*** SUMMARY ***',
        'Total pot 4,200',
      ],
      { p2: 1025 },
    );
    expect(h.heroNetBB).toBeCloseTo(-2.625); // 1,000 back less 1,525 in
    const flopCall = decisionCost(h, 'flop', 1);
    expect(flopCall.bb).toBeCloseTo(2.5); // 1,000 back less 500 in
    expect(Math.sign(flopCall.bb)).not.toBe(Math.sign(h.heroNetBB));
    // Measured from the preflop call instead, the 1,000 call counts too.
    expect(decisionCost(h, 'preflop', 5).bb).toBeCloseTo(-2.5);
  });

  it('counts a raise as only the chips it added, and takes off an uncalled amount handed back', () => {
    // Hero raises to 600 and p4 re-raises to 1,800; Hero shoves, p4 folds and Hero gets back the
    // part of the shove p4 never matched.
    const h = hand([
      'p4: folds',
      'p1: folds',
      'Hero: raises 400 to 600',
      'p2: raises 1,200 to 1,800',
      'Hero: ALLIN 9,375',
      'p2: folds',
      'Hero: RETURN 8,175',
      'Hero collected 3,800 from pot',
      '*** SUMMARY ***',
      'Total pot 3,800',
    ]);
    // The shove: 9,375 in, 8,175 back, so 1,200 really in; 3,800 collected.
    expect(decisionCost(h, 'preflop', 6).chips).toBe(2600);
    // The open: 600 + 1,200 in from there; 3,800 collected.
    expect(decisionCost(h, 'preflop', 4).chips).toBe(2000);
    expect(h.heroNetChips).toBe(1975);
  });

  it('is zero for a fold and null for an action that is not Hero’s', () => {
    const h = hand([
      'p4: raises 400 to 600',
      'p1: folds',
      'p2: folds',
      'Hero: folds',
      'p4: RETURN 400',
      'p4 collected 700 from pot',
      '*** SUMMARY ***',
      'Total pot 700',
    ]);
    expect(decisionCost(h, 'preflop', 5)).toMatchObject({ chips: 0, bb: 0 });
    expect(decisionCost(h, 'preflop', 2)).toBe(null);
  });
});

describe('costPer100', () => {
  it('turns a total into bb lost per 100 hands', () => {
    expect(costPer100(-19, 1000)).toBeCloseTo(1.9);
    expect(costPer100(5, 100)).toBe(-5);
    expect(costPer100(5, 0)).toBe(null);
  });
});
