import { describe, it, expect } from 'vitest';
import { parseHand } from '../src/engine/parser.js';
import { describeRule, madeHand, ruleDetector, validateRule } from '../src/engine/leaks/rules.js';
import weakCallOutsideBb from '../src/engine/leaks/detectors/weakCallOutsideBb.js';

// A 4-handed hand at 100/200, ante 25. Hero in seat 3 (CO), p4 on the button. Names are made up.
let nextId = 900000000950;
function hand(cards, body, { stack = '10,000' } = {}) {
  const names = ['p1', 'p2', 'Hero', 'p4'];
  return parseHand(
    [
      `CoinPoker Hand #${nextId++}: NLH (100/200/25) 2026/12/01 20:00:00 AEST`,
      `Tournament 'Test' '1' 4-max Seat #4 is the button`,
      ...names.map((n, i) => `Seat ${i + 1}: ${n} (${n === 'Hero' ? stack : '10,000'} in chips)`),
      ...names.map(n => `${n}: posts ante 25`),
      'p1: posts small blind 100',
      'p2: posts big blind 200',
      '*** HOLE CARDS ***',
      `Dealt to Hero [${cards}]`,
      ...body,
    ].join('\n'),
  );
}

const base = { title: 'A rule', advice: 'Fold more.', street: 'preflop', action: 'call' };

describe('validateRule', () => {
  it('accepts a good rule and keeps only known fields', () => {
    const { rule, errors } = validateRule({ ...base, raisesBefore: { min: 1, max: 1 }, cards: { pair: false } });
    expect(errors).toEqual([]);
    expect(rule).toEqual({ ...base, raisesBefore: { min: 1, max: 1 }, cards: { pair: false } });
  });

  it('rejects unknown fields, bad values and code-like input', () => {
    expect(validateRule({ ...base, run: 'alert(1)' }).errors).toContain('Unknown field run.');
    expect(validateRule({ ...base, street: 'showdown' }).rule).toBe(null);
    expect(validateRule({ ...base, positions: ['DEALER'] }).rule).toBe(null);
    expect(validateRule({ ...base, cards: { minHigh: 15 } }).rule).toBe(null);
    expect(validateRule({ ...base, stackBB: { min: 30, max: 10 } }).rule).toBe(null);
    expect(validateRule({ ...base, title: 'x'.repeat(81) }).rule).toBe(null);
    expect(validateRule('call everything').rule).toBe(null);
  });

  it('only measures postflop decisions facing a bet, since the cost is against folding', () => {
    expect(validateRule({ ...base, street: 'flop' }).rule).toBe(null);
    expect(validateRule({ ...base, street: 'flop', facingBet: true }).rule).not.toBe(null);
    expect(validateRule({ ...base, street: 'flop', facingBet: true, action: 'bet' }).rule).toBe(null);
    expect(validateRule({ ...base, made: ['topPair'] }).rule).toBe(null); // made is postflop only
  });
});

describe('ruleDetector', () => {
  const facingOpen = heroAction => ['p4: raises 400 to 600', 'p1: folds', 'p2: folds', `Hero: ${heroAction}`];

  it('matches what the built-in weak-call detector finds when written as a rule', () => {
    // Weak call outside the BB, narrowed to K/Q-high with a low card up to 9.
    const d = ruleDetector('ai-test', {
      ...base,
      raisesBefore: { min: 1, max: 1 },
      positions: ['CO'],
      cards: { pair: false, minHigh: 12, maxHigh: 13, maxLow: 9 },
    });
    const called = hand('Kd 8c', facingOpen('calls 600'));
    expect(d.find(called)).toEqual(weakCallOutsideBb.find(called));
    expect(d.find(hand('Kd 8c', facingOpen('folds')))).toBe(null);
    expect(d.chance(hand('Kd 8c', facingOpen('folds')))).toEqual({ street: 'preflop', index: 5 });
    expect(d.find(hand('Ad 8c', facingOpen('calls 600')))).toBe(null);
  });

  it('checks the stack in big blinds', () => {
    const d = ruleDetector('ai-short', { ...base, stackBB: { max: 20 } });
    expect(d.find(hand('Kd 8c', facingOpen('calls 600'), { stack: '3,000' }))).not.toBe(null); // 15bb
    expect(d.find(hand('Kd 8c', facingOpen('calls 600')))).toBe(null); // 50bb
  });

  it('finds a postflop call facing a big bet with a made hand', () => {
    const pre = ['p4: raises 400 to 600', 'p1: folds', 'p2: folds', 'Hero: calls 600'];
    const flop = bet => [...pre, '*** FLOP *** [Kc 9d 2h]', 'Hero: checks', `p4: bets ${bet}`, 'Hero: calls ' + bet];
    const d = ruleDetector('ai-flop', {
      ...base,
      street: 'postflop',
      facingBet: true,
      made: ['topPair'],
      betShare: { min: 0.6 },
      heroRaisedPreflop: false,
    });
    expect(d.find(hand('Ks 7d', flop(1200)))).toEqual({ street: 'flop', index: 2 }); // 1200 into 1450
    expect(d.find(hand('Ks 7d', flop(400)))).toBe(null); // small bet
    expect(d.find(hand('Qs 7d', flop(1200)))).toBe(null); // no pair
    expect(madeHand(hand('Qs 7d', flop(1200)), 'flop')).toBe('noPair');
    expect(madeHand(hand('Ks 9s', flop(1200)), 'flop')).toBe('twoPairPlus');
    expect(madeHand(hand('9s 7d', flop(1200)), 'flop')).toBe('otherPair');
  });

  it('tells heads-up from multiway', () => {
    const multi = ['p4: raises 400 to 600', 'p1: calls 500', 'p2: folds', 'Hero: calls 600'];
    const hu = ruleDetector('ai-hu', { ...base, players: 'headsUp' });
    const mw = ruleDetector('ai-mw', { ...base, players: 'multiway' });
    expect(hu.find(hand('Kd 8c', facingOpen('calls 600')))).not.toBe(null); // p4 and Hero left
    expect(mw.find(hand('Kd 8c', multi))).not.toBe(null);
    expect(hu.find(hand('Kd 8c', multi))).toBe(null);
  });
});

describe('describeRule', () => {
  it('says what a rule checks in plain words', () => {
    expect(
      describeRule({
        ...base,
        raisesBefore: { min: 1, max: 1 },
        positions: ['CO', 'BTN'],
        cards: { pair: false, maxHigh: 13, maxLow: 9 },
      }),
    ).toBe(
      'Calling before the flop, facing one raise, from CO, BTN, with no pocket pair, high card at most K, low card at most 9.',
    );
  });
});

describe('heroBetFirst and heroBetShare', () => {
  // Hero bets the river, Villain raises, Hero calls: "calling a raise after a small bet".
  const pre = ['p4: raises 400 to 600', 'p1: folds', 'p2: folds', 'Hero: calls 600'];
  const board = [
    '*** FLOP *** [Kc 9d 2h]',
    'Hero: checks',
    'p4: checks',
    '*** TURN *** [Kc 9d 2h] [5s]',
    'Hero: checks',
    'p4: checks',
  ];
  const river = heroBet => [
    ...pre,
    ...board,
    '*** RIVER *** [Kc 9d 2h 5s] [3c]',
    `Hero: bets ${heroBet}`,
    'p4: raises 3,000 to 3,000',
    'Hero: calls ' + (3000 - heroBet),
  ];
  const rule = {
    ...base,
    street: 'river',
    facingBet: true,
    heroBetShare: { max: 0.3 },
    made: ['topPair'],
  };
  it('matches a call of a raise only after Hero’s own small bet', () => {
    const d = ruleDetector('ai-small-bet', validateRule(rule).rule);
    expect(d.find(hand('Ks 7d', river(300)))).toEqual({ street: 'river', index: 2 }); // 300 into 1450
    expect(d.find(hand('Ks 7d', river(1000)))).toBe(null); // a big bet
    const facingFirst = [
      ...pre,
      ...board,
      '*** RIVER *** [Kc 9d 2h 5s] [3c]',
      'Hero: checks',
      'p4: bets 1,000',
      'Hero: calls 1,000',
    ];
    expect(d.find(hand('Ks 7d', facingFirst))).toBe(null); // no bet of Hero's first
    const noBet = ruleDetector(
      'ai-no-bet',
      validateRule({ ...rule, heroBetShare: undefined, heroBetFirst: false }).rule,
    );
    expect(noBet.find(hand('Ks 7d', facingFirst))).not.toBe(null);
  });

  it('describes it, and the bet size is postflop only', () => {
    expect(describeRule(rule)).toMatch(/after you bet at most 0.3× the pot on that street/);
    expect(validateRule({ ...base, heroBetShare: { max: 0.3 } }).rule).toBe(null);
  });
});

describe('later preflop decisions', () => {
  // Hero opens, p4 3-bets, Hero calls: Hero's second preflop decision.
  const openCall3bet = [
    'Hero: raises 300 to 500',
    'p4: raises 1,000 to 1,500',
    'p1: folds',
    'p2: folds',
    'Hero: calls 1,000',
  ];
  const rule = { ...base, raisesBefore: { min: 2, max: 2 }, cards: { pair: false, suited: false } };
  it('counts calling a 3-bet after opening, with Hero’s open among the raises', () => {
    const d = ruleDetector('ai-3bet', validateRule(rule).rule);
    expect(d.find(hand('Qd Jc', openCall3bet))).toEqual({ street: 'preflop', index: 6 });
    const opened = ruleDetector('ai-opened', validateRule({ ...rule, heroBetFirst: true }).rule);
    expect(opened.find(hand('Qd Jc', openCall3bet))).not.toBe(null);
    const cold = ruleDetector('ai-cold', validateRule({ ...rule, heroBetFirst: false }).rule);
    expect(cold.find(hand('Qd Jc', openCall3bet))).toBe(null);
    expect(describeRule({ ...rule, heroBetFirst: true })).toMatch(/facing a 3-bet, .*after you raised first/);
  });
});
