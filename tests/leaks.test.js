import { describe, it, expect } from 'vitest';
import { parseHand } from '../src/engine/parser.js';
import { DETECTORS, findLeaks, runDetector } from '../src/engine/leaks/leaks.js';
import weakCallOutsideBb from '../src/engine/leaks/detectors/weakCallOutsideBb.js';
import smallPairContinue from '../src/engine/leaks/detectors/smallPairContinue.js';

// A 4-handed hand at 100/200, ante 25: p1 small blind, p2 big blind, Hero in seat 3, p4 on the
// button. Pass `heroSeat: 2` to put Hero in the big blind instead. Names are made up.
let nextId = 900000000700;
function hand(cards, body, { heroBB = false } = {}) {
  const names = heroBB ? ['p1', 'Hero', 'p3', 'p4'] : ['p1', 'p2', 'Hero', 'p4'];
  return parseHand(
    [
      `CoinPoker Hand #${nextId++}: NLH (100/200/25) 2026/12/01 20:00:00 AEST`,
      "Tournament 'Test' '1' 4-max Seat #4 is the button",
      ...names.map((n, i) => `Seat ${i + 1}: ${n} (10,000 in chips)`),
      ...names.map(n => `${n}: posts ante 25`),
      `${names[0]}: posts small blind 100`,
      `${names[1]}: posts big blind 200`,
      '*** HOLE CARDS ***',
      `Dealt to Hero [${cards}]`,
      ...body,
    ].join('\n'),
  );
}

// p4 opens and Hero calls, then folds to a flop bet. The detectors only read the order of the
// lines, so the seating doesn't have to match who acts first at a real table.
const callOpen = () => [
  'p4: raises 400 to 600',
  'p1: folds',
  'p2: folds',
  'Hero: calls 600',
  '*** FLOP *** [Ac 8d 3h]',
  'Hero: checks',
  'p4: bets 700',
  'Hero: folds',
  'p4: RETURN 700',
  'p4 collected 1,600 from pot',
  '*** SUMMARY ***',
  'Total pot 1,600',
];

describe('detectors', () => {
  it('are picked up from their folder, one file each', () => {
    expect(DETECTORS.map(d => d.id)).toEqual(['smallPairContinue', 'weakCallOutsideBb']);
    DETECTORS.forEach(d => {
      expect(typeof d.find).toBe('function');
      expect(d.costType).toBe('measured');
      expect(d.title && d.advice).toBeTruthy();
    });
  });
});

describe('weakCallOutsideBb', () => {
  it('finds calling one raise with K9 suited, Q7 suited and J8 offsuit outside the big blind', () => {
    for (const cards of ['Ks 9s', 'Qh 7h', 'Jd 8c']) {
      expect(weakCallOutsideBb.find(hand(cards, callOpen()))).toEqual({ street: 'preflop', index: 5 });
    }
  });

  it('leaves out pairs, aces, a lower card of ten or more, and suited jack-high or lower', () => {
    for (const cards of ['8s 8d', 'As 5d', 'Ks Td', 'Js 8s', '9h 7h']) {
      expect(weakCallOutsideBb.find(hand(cards, callOpen()))).toBe(null);
    }
  });

  it('leaves out the big blind, a re-raise faced, a limp and a raise', () => {
    const bb = hand('Jd 8c', ['p3: folds', 'p4: raises 400 to 600', 'p1: folds', 'Hero: calls 400'], { heroBB: true });
    expect(weakCallOutsideBb.find(bb)).toBe(null);
    const threeBet = hand('Jd 8c', [
      'p4: raises 400 to 600',
      'p1: raises 1,000 to 1,600',
      'p2: folds',
      'Hero: calls 1,600',
    ]);
    expect(weakCallOutsideBb.find(threeBet)).toBe(null);
    expect(weakCallOutsideBb.find(hand('Jd 8c', ['Hero: calls 200', 'p4: folds']))).toBe(null);
    expect(weakCallOutsideBb.find(hand('Jd 8c', ['p4: raises 400 to 600', 'Hero: raises 1,200 to 1,800']))).toBe(null);
  });
});

describe('smallPairContinue', () => {
  const pre = ['Hero: raises 300 to 500', 'p4: calls 500', 'p1: folds', 'p2: folds'];

  it('finds a call of a flop bet with an underpair', () => {
    const h = hand('5s 5d', [...pre, '*** FLOP *** [Kc 9d 2h]', 'p4: bets 600', 'Hero: calls 600']);
    expect(smallPairContinue.find(h)).toEqual({ street: 'flop', index: 1 });
  });

  it('finds the first continue once an overcard turns an overpair into an underpair', () => {
    const h = hand('6s 6d', [
      ...pre,
      '*** FLOP *** [5c 4d 2h]',
      'p4: bets 600',
      'Hero: calls 600',
      '*** TURN *** [5c 4d 2h] [Qs]',
      'p4: bets 1,200',
      'Hero: raises 2,400 to 3,600',
    ]);
    expect(smallPairContinue.find(h)).toEqual({ street: 'turn', index: 1 });
  });

  it('leaves out a set, 77 and up, folds, and betting when not facing a bet', () => {
    const flopBet = cards => hand(cards, [...pre, '*** FLOP *** [Kc 5d 2h]', 'p4: bets 600', 'Hero: calls 600']);
    expect(smallPairContinue.find(flopBet('5s 5c'))).toBe(null);
    expect(smallPairContinue.find(flopBet('7s 7c'))).toBe(null);
    expect(
      smallPairContinue.find(hand('4s 4d', [...pre, '*** FLOP *** [Kc 9d 2h]', 'p4: bets 600', 'Hero: folds'])),
    ).toBe(null);
    expect(
      smallPairContinue.find(hand('4s 4d', [...pre, '*** FLOP *** [Kc 9d 2h]', 'p4: checks', 'Hero: bets 600'])),
    ).toBe(null);
  });
});

describe('runDetector', () => {
  it('costs each spot from the decision, keeps wins, and lists the biggest loss first', () => {
    const lost = hand('Ks 9s', callOpen()); // called 600, folded the flop: -3bb from the call
    const won = hand('Qh 7h', [
      'p4: raises 400 to 600',
      'p1: folds',
      'p2: folds',
      'Hero: calls 600',
      '*** FLOP *** [Qc 8d 3h]',
      'Hero: bets 700',
      'p4: folds',
      'Hero: RETURN 700',
      'Hero collected 1,600 from pot',
      '*** SUMMARY ***',
      'Total pot 1,600',
    ]);
    const other = hand('As Ad', ['p4: folds', 'p1: folds', 'p2: folds', 'Hero: folds']);
    const r = runDetector(weakCallOutsideBb, [won, other, lost]);
    expect(r.n).toBe(2);
    expect(r.spots.map(s => s.handId)).toEqual([lost.id, won.id]);
    expect(r.spots[0].costBB).toBeCloseTo(-3);
    expect(r.spots[1].costBB).toBeCloseTo(5); // 1,600 back for 600 in
    expect(r.totalBB).toBeCloseTo(2);
    expect(r).toMatchObject({ wins: 1, losses: 1 });
    expect(r.costPer100).toBeCloseTo((-100 * 2) / 3);
    expect(findLeaks([won, other, lost]).map(x => x.detector.id)).toEqual(['smallPairContinue', 'weakCallOutsideBb']);
  });
});
