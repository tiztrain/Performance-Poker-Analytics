import { describe, it, expect } from 'vitest';
import { parseHand } from '../src/engine/parser.js';
import { DETECTORS, findLeaks, runDetector } from '../src/engine/leaks/leaks.js';
import { confidenceOf, meanAndSe } from '../src/engine/leaks/confidence.js';
import weakCallOutsideBb from '../src/engine/leaks/detectors/weakCallOutsideBb.js';
import smallPairContinue from '../src/engine/leaks/detectors/smallPairContinue.js';
import bbCallLowOffsuit from '../src/engine/leaks/detectors/bbCallLowOffsuit.js';
import topPairCallRaise from '../src/engine/leaks/detectors/topPairCallRaise.js';
import topPairCallBigBet from '../src/engine/leaks/detectors/topPairCallBigBet.js';
import onePairReraise from '../src/engine/leaks/detectors/onePairReraise.js';
import cbetMissedFlop from '../src/engine/leaks/detectors/cbetMissedFlop.js';
import cbetOverall from '../src/engine/leaks/detectors/cbetOverall.js';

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
    expect(DETECTORS.map(d => d.id)).toEqual([
      'bbCallLowOffsuit',
      'cbetMissedFlop',
      'cbetOverall',
      'onePairReraise',
      'smallPairContinue',
      'topPairCallBigBet',
      'topPairCallRaise',
      'weakCallOutsideBb',
    ]);
    DETECTORS.forEach(d => {
      expect(d.title && d.advice).toBeTruthy();
      if (d.costType === 'measured') expect(typeof d.find).toBe('function');
      else expect(typeof d.measure).toBe('function');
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

  it('leaves out a straight or flush made with a hole card, but keeps paired boards', () => {
    // 55 on 8-6-4, then a 7 on the turn makes a straight: the turn call is not an underpair spot.
    const straight = hand('5s 5d', [
      ...pre,
      '*** FLOP *** [8c 6d 4h]',
      'p4: checks',
      'Hero: checks',
      '*** TURN *** [8c 6d 4h] [7s]',
      'p4: bets 1,000',
      'Hero: calls 1,000',
    ]);
    expect(smallPairContinue.find(straight)).toBe(null);
    // 44 with the four of spades, and the turn brings a fourth spade: a flush.
    const flush = hand('4s 4d', [
      ...pre,
      '*** FLOP *** [Ks 9s 2s]',
      'p4: checks',
      'Hero: checks',
      '*** TURN *** [Ks 9s 2s] [Js]',
      'p4: bets 1,000',
      'Hero: calls 1,000',
    ]);
    expect(smallPairContinue.find(flush)).toBe(null);
    // 55 on K-K-8: two pair using the board's pair, still an underpair spot.
    const paired = hand('5s 5d', [...pre, '*** FLOP *** [Kc Kd 8h]', 'p4: bets 600', 'Hero: calls 600']);
    expect(smallPairContinue.find(paired)).toEqual({ street: 'flop', index: 1 });
  });

  it('still counts a board straight that Hero’s cards do not improve', () => {
    const boardStraight = hand('3s 3d', [
      ...pre,
      '*** FLOP *** [Tc 9d 8h]',
      'p4: checks',
      'Hero: checks',
      '*** TURN *** [Tc 9d 8h] [7s]',
      'p4: checks',
      'Hero: checks',
      '*** RIVER *** [Tc 9d 8h 7s] [6c]',
      'p4: bets 1,000',
      'Hero: calls 1,000',
    ]);
    expect(smallPairContinue.find(boardStraight)).toEqual({ street: 'river', index: 1 });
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
    expect(r.spots[0].actualBB).toBeCloseTo(-3);
    expect(r.spots[1].actualBB).toBeCloseTo(5); // 1,600 back for 600 in
    expect(r.spots[1].adjustedBB).toBeCloseTo(5); // no all-in, nothing to adjust
    expect(r.adjustedBB).toBeCloseTo(2);
    expect(r).toMatchObject({ wins: 1, losses: 1 });
    expect(r.costPer100).toBeCloseTo((-100 * 2) / 3);
    expect(r.confidence.level).toBe('collecting');
    expect(findLeaks([won, other, lost]).all.map(x => x.detector.id)).toContain('weakCallOutsideBb');
  });
});

describe('luck adjustment', () => {
  // Hero calls an open with K9s, flops a flush draw and gets it in against a shown overpair.
  // The flush comes on the river, so Hero wins: actual result from the call is large, but with
  // the luck taken out the call is worth Hero's equity share of the pot.
  function flopAllIn(river) {
    const won = river === '2s';
    return hand('Ks 9s', [
      'p4: raises 400 to 600',
      'p1: folds',
      'p2: folds',
      'Hero: calls 600',
      '*** FLOP *** [As 7s 3d]',
      'Hero: checks',
      'p4: bets 700',
      'Hero: ALLIN 9,375',
      'p4: calls 8,675',
      '*** TURN *** [As 7s 3d] [Jc]',
      `*** RIVER *** [As 7s 3d Jc] [${river}]`,
      '*** SHOWDOWN ***',
      'Hero: shows [Ks 9s] (a flush, Ace high)',
      'p4: shows [Ah Ad] (three of a kind, Aces)',
      won ? 'Hero collected 20,350 from pot' : 'p4 collected 20,350 from pot',
      '*** SUMMARY ***',
      'Total pot 20,350',
    ]);
  }

  it('replaces an all-in’s actual result with its expected value, so winning and losing runouts match', () => {
    const win = runDetector(weakCallOutsideBb, [flopAllIn('2s')]).spots[0];
    const lose = runDetector(weakCallOutsideBb, [flopAllIn('2c')]).spots[0];
    expect(win.luckAdjusted).toBe(true);
    expect(win.actualBB).toBeCloseTo((20350 - 9975) / 200);
    expect(lose.actualBB).toBeCloseTo(-9975 / 200);
    // Same decision, same cards before the river: the same luck-adjusted figure either way.
    expect(win.adjustedBB).toBeCloseTo(lose.adjustedBB, 6);
    expect(win.adjustedBB).toBeGreaterThan(lose.actualBB);
    expect(win.adjustedBB).toBeLessThan(win.actualBB);
  });
});

describe('confidence', () => {
  const fill = (n, f) => Array.from({ length: n }, (_, i) => f(i));

  it('labels by spots, sign and standard errors', () => {
    expect(confidenceOf(fill(19, () => -5)).level).toBe('collecting');
    expect(confidenceOf(fill(20, i => (i % 2 ? 3 : -1))).level).toBe('notALeak');
    // Mean -1, sd about 10.3: se about 2.3, so the loss is under one standard error.
    expect(confidenceOf(fill(20, i => (i % 2 ? 9 : -11))).level).toBe('unproven');
    // Mean -1, se about 0.69: about 1.45 standard errors.
    expect(confidenceOf(fill(20, i => (i % 2 ? 2 : -4))).level).toBe('possible');
    // Mean -1, se about 0.23: over two standard errors.
    expect(confidenceOf(fill(20, i => (i % 2 ? 0 : -2))).level).toBe('likely');
  });

  it('works out the mean and standard error', () => {
    const s = meanAndSe([1, 2, 3, 4]);
    expect(s.mean).toBe(2.5);
    expect(s.se).toBeCloseTo(Math.sqrt(5 / 3) / 2);
  });
});

describe('ranking', () => {
  // Stand-in detectors that pick hands by their position in the list, with a stand-in for the
  // result of each spot, so the ranking rules can be tested without building real hands.
  const hands = Array.from({ length: 100 }, () =>
    hand('7c 2d', ['p4: folds', 'p1: folds', 'p2: folds', 'Hero: folds']),
  ).map((h, i) => ({
    ...h,
    timeStr: '20:' + String(Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0'),
  }));
  const results = new Map(); // handId -> bb result of the spot
  function detector(id, pick, value) {
    return {
      id,
      title: id,
      costType: 'measured',
      advice: '',
      find(h) {
        const i = hands.indexOf(h);
        if (!pick(i)) return null;
        results.set(id + h.id, value(i));
        return { street: 'preflop', index: 5 };
      },
    };
  }
  // The real cost of a fold is 0, so these tests feed in the result through the luck stand-in:
  // a spot's luck-adjusted figure is its cost (0) minus the luck.
  let current = null;
  const luck = h => ({ chips: -results.get(current + h.id) * h.bb, adjusted: true });
  function run(detectors, recentHands) {
    return findLeaks(hands, {
      detectors: detectors.map(d => ({ ...d, find: h => ((current = d.id), d.find(h)) })),
      luck,
      recentHands,
    });
  }

  it('ranks by recent cost times confidence weight, and sorts leaks into their sections', () => {
    const r = run(
      [
        detector(
          'likelyBig',
          i => i < 40,
          i => (i % 2 ? -1 : -3),
        ), // mean -2, tight: likely
        detector(
          'possibleSmall',
          i => i < 40,
          i => (i % 2 ? 3 : -5),
        ), // mean -1, about 1.6 standard errors: possible
        detector(
          'fine',
          i => i < 40,
          () => 1,
        ),
        detector(
          'few',
          i => i < 5,
          () => -10,
        ),
      ],
      0,
    );
    expect(r.priorities.map(x => x.detector.id)).toEqual(['likelyBig', 'possibleSmall']);
    expect(r.priorities[0].priority).toBeCloseTo(((100 * 80) / 100) * 1.0); // 80bb lost over 100 hands
    expect(r.priorities[1].priority).toBeCloseTo(((100 * 40) / 100) * 0.6);
    expect(r.notALeak.map(x => x.detector.id)).toEqual(['fine']);
    expect(r.collecting.map(x => x.detector.id)).toEqual(['few']);
    expect(r.others).toEqual([]);
    // Biggest cost ignores confidence: the 5-spot leak losing 50bb beats the 40bb one.
    expect(r.biggestCost.map(x => x.detector.id)).toEqual(['likelyBig', 'few', 'possibleSmall']);
    expect(r.biggestCost[1].recentAdjustedBB).toBeCloseTo(-50);
  });

  it('moves a leak that lost before the recent window and breaks even in it to Fixed', () => {
    // Lost in the first 60 hands, then broke even in the last 40.
    const fixedLater = detector(
      'fixedLater',
      () => true,
      i => (i < 60 ? (i % 2 ? -1 : -3) : 0),
    );
    const r = run([fixedLater], 40);
    expect(r.recentHands).toBe(40);
    const leak = r.all[0];
    expect(leak.confidence.level).not.toBe('notALeak'); // all hands still show the loss
    expect(leak.recentSpots).toBe(40);
    expect(leak.recentCostPer100).toBeCloseTo(0);
    expect(r.priorities).toEqual([]);
    expect(leak.fixed).toBe(true);
    expect(r.fixed.map(x => x.detector.id)).toEqual(['fixedLater']);
    expect(r.others).toEqual([]);
  });

  it('keeps a leak out of Fixed, and reopens it, unless the recent window has enough break-even spots', () => {
    // Too few recent spots (5) to call it fixed, though they broke even.
    const few = detector(
      'few',
      i => i < 60 || i >= 95,
      i => (i < 60 ? (i % 2 ? -1 : -3) : 0),
    );
    // Lost before, and losing again recently: back among the priorities.
    const back = detector(
      'back',
      () => true,
      i => (i % 2 ? -1 : -3),
    );
    const r = run([few, back], 40);
    expect(r.fixed).toEqual([]);
    expect(r.others.map(x => x.detector.id)).toEqual(['few']);
    expect(r.priorities.map(x => x.detector.id)).toEqual(['back']);
  });

  it('calls a change of over 25% in cost per 100 hands improving or getting worse', () => {
    const trend = (before, recent, window = 40) =>
      run(
        [
          detector(
            't',
            () => true,
            i => (i < 60 ? before : recent),
          ),
        ],
        window,
      ).all[0].trend;
    expect(trend(-3, -1)).toBe('improving'); // 300 -> 100 per 100 hands
    expect(trend(-1, -3)).toBe('worse');
    expect(trend(-2, -2.2)).toBe('noChange'); // 10% worse
    expect(trend(-2, -2, 0)).toBe(null); // "All hands": nothing before to compare with
  });

  it('shows at most three priorities', () => {
    const ds = ['a', 'b', 'c', 'd'].map((id, k) =>
      detector(
        id,
        i => i < 40,
        i => (i % 2 ? -1 : -3) - k,
      ),
    );
    expect(run(ds, 0).priorities.map(x => x.detector.id)).toEqual(['d', 'c', 'b']);
  });
});

describe('remaining measured detectors', () => {
  const pre = ['Hero: raises 300 to 500', 'p4: calls 500', 'p1: folds', 'p2: folds'];

  it('bbCallLowOffsuit: low offsuit calls of one raise from the big blind only', () => {
    const bb = cards =>
      hand(cards, ['p3: folds', 'p4: raises 400 to 600', 'p1: folds', 'Hero: calls 400'], { heroBB: true });
    expect(bbCallLowOffsuit.find(bb('Jd 8c'))).toEqual({ street: 'preflop', index: 5 });
    expect(bbCallLowOffsuit.find(bb('Jd 8d'))).toBe(null); // suited
    expect(bbCallLowOffsuit.find(bb('Qd 8c'))).toBe(null); // queen high
    expect(bbCallLowOffsuit.find(bb('Jd Tc'))).toBe(null); // lower card ten
    expect(bbCallLowOffsuit.find(hand('Jd 8c', callOpen()))).toBe(null); // not the big blind
  });

  it('topPairCallRaise: calling a raise of Hero’s own bet with top pair', () => {
    const line = cards =>
      hand(cards, [
        ...pre,
        '*** FLOP *** [Kc 8d 3h]',
        'Hero: bets 600',
        'p4: raises 1,200 to 1,800',
        'Hero: calls 1,200',
      ]);
    expect(topPairCallRaise.find(line('Ks 9d'))).toEqual({ street: 'flop', index: 2 });
    expect(topPairCallRaise.find(line('8s 9d'))).toBe(null); // middle pair
    expect(topPairCallRaise.find(line('Ks 8s'))).toBe(null); // two pair
  });

  it('topPairCallBigBet: calling 60% of the pot or more with top pair when Hero hadn’t bet', () => {
    // The pot is 1,400 on the flop.
    const facing = bet =>
      hand('Ks 9d', [...pre, '*** FLOP *** [Kc 8d 3h]', 'Hero: checks', `p4: bets ${bet}`, `Hero: calls ${bet}`]);
    expect(topPairCallBigBet.find(facing(900))).toEqual({ street: 'flop', index: 2 }); // 64%
    expect(topPairCallBigBet.find(facing(700))).toBe(null); // 50% and only 3.5bb
    const allIn = hand('Ks 9d', [
      ...pre,
      '*** FLOP *** [Kc 8d 3h]',
      'Hero: checks',
      'p4: ALLIN 400',
      'Hero: calls 400',
    ]);
    expect(topPairCallBigBet.find(allIn)).toEqual({ street: 'flop', index: 2 });
    const afterBetting = hand('Ks 9d', [
      ...pre,
      '*** FLOP *** [Kc 8d 3h]',
      'Hero: bets 600',
      'p4: raises 1,800 to 2,400',
      'Hero: calls 1,800',
    ]);
    expect(topPairCallBigBet.find(afterBetting)).toBe(null); // that is topPairCallRaise
  });

  it('onePairReraise: raising again with one pair after being raised', () => {
    const line = cards =>
      hand(cards, [
        ...pre,
        '*** FLOP *** [Kc 8d 3h]',
        'Hero: bets 600',
        'p4: raises 1,200 to 1,800',
        'Hero: raises 2,400 to 4,200',
      ]);
    expect(onePairReraise.find(line('9s 9d'))).toEqual({ street: 'flop', index: 2 }); // pocket pair
    expect(onePairReraise.find(line('Ks Qd'))).toEqual({ street: 'flop', index: 2 }); // top pair
    expect(onePairReraise.find(line('Ks 8s'))).toBe(null); // two pair
    expect(onePairReraise.find(line('Qs Jd'))).toBe(null); // no pair
  });
});

describe('frequency detectors', () => {
  // Hero opens from the cutoff (seat 3). p2 in the big blind acts before Hero after the flop, p4 on
  // the button after.
  const cbet = (callers, heroCards, heroBets) =>
    hand(heroCards, [
      'Hero: raises 300 to 500',
      `p4: ${callers.includes('p4') ? 'calls 500' : 'folds'}`,
      'p1: folds',
      `p2: ${callers.includes('p2') ? 'calls 300' : 'folds'}`,
      '*** FLOP *** [7c 4d 2h]',
      ...(callers.includes('p2') ? ['p2: checks'] : []),
      heroBets ? 'Hero: bets 600' : 'Hero: checks',
    ]);

  it('cbetMissedFlop splits no-pair c-bets by heads-up in and out of position and multiway', () => {
    const rows = cbetMissedFlop.measure([
      cbet(['p2'], 'Kd Qc', true), // in position against the big blind
      cbet(['p2'], 'Kd Qc', false),
      cbet(['p4'], 'Kd Qc', true), // out of position against the button
      cbet(['p2', 'p4'], 'Kd Qc', false), // multiway
      cbet(['p2'], 'Kd 7s', true), // a pair: left out
    ]);
    const by = Object.fromEntries(rows.map(r => [r.label, [r.hits, r.chances]]));
    expect(by['All, no pair']).toEqual([2, 4]);
    expect(by['Heads-up, in position']).toEqual([1, 2]);
    expect(by['Heads-up, out of position']).toEqual([1, 1]);
    expect(by['Multiway']).toEqual([0, 1]);
  });

  it('cbetOverall shows the gap to the target range', () => {
    const hands = [cbet(['p2'], 'Kd Qc', true), cbet(['p2'], 'Kd Qc', false), cbet(['p2'], 'Kd 7s', false)];
    const [row] = cbetOverall.measure(hands, { targets: { cbet: { min: 55, max: 70 } } });
    expect(row.pct).toBeCloseTo(100 / 3);
    expect(row.gap).toBeCloseTo(100 / 3 - 55);
    expect(cbetOverall.measure(hands)[0].gap).toBe(null); // no target
  });

  it('are listed apart from the measured leaks and never ranked', () => {
    const r = findLeaks([cbet(['p2'], 'Kd Qc', true)]);
    expect(r.frequency.map(f => f.detector.id)).toEqual(['cbetMissedFlop', 'cbetOverall']);
    expect(r.all.some(x => x.detector.costType === 'frequency')).toBe(false);
  });
});
