import { afterEach, describe, it, expect } from 'vitest';
import { parseAll } from '../src/engine/parser.js';
import {
  computeStats,
  dominatedTopPair,
  isDominatedOffsuit,
  isoRaiseTarget,
  isThreeBetCandidate,
  riverCompletedDraws,
  roughOuts,
} from '../src/engine/stats.js';
import { bestHand } from '../src/engine/cards.js';
import { boardTexture, lastCardCompletedDraws, textureWords } from '../src/engine/handCategories.js';
import { setEquityEstimator } from '../src/engine/actionEstimate.js';
import { SAMPLE } from '../src/sample-hand.js';
import { MULTIWAY } from './fixtures/multiwayHand.js';
import { DOMINATED } from './fixtures/dominatedHand.js';
import { LIMP_RERAISE } from './fixtures/limpReraiseHand.js';
import { WET_BOARD } from './fixtures/wetBoardHand.js';
import { RIVER_SHOVE } from './fixtures/riverShoveHand.js';

describe('computeStats (SAMPLE fixture)', () => {
  const hands = parseAll(SAMPLE);
  const stats = computeStats(hands);

  it('computes VPIP/PFR over the full sample', () => {
    // Hero voluntarily puts money in on hands 2 (calls a raise) - hand 1/3/4 are all
    // blind/ante-only folds, not voluntary. VPIP should be 1 of 4 hands = 25.0%.
    expect(stats.vpip).toBe('25.0');
    // Hero never raises preflop in any of the 4 sample hands.
    expect(stats.pfr).toBe('0.0');
  });

  it('returns null (not 0%) for a rate with zero qualifying opportunities', () => {
    // No hand in the sample has hero facing a 3-bet.
    expect(stats.foldToThreeBet).toBe(null);
  });

  it('only counts a real showdown - not every "*** SHOWDOWN ***" marker - toward WTSD', () => {
    // Hero saw a flop only in hand 2 (the only hand hero didn't fold preflop), and that
    // hand did reach a genuine showdown.
    expect(stats.raw.sawFlop).toBe(1);
    expect(stats.raw.reachedShowdownOfFlopsSeen).toBe(1);
    expect(stats.wtsd).toBe('100.0');
  });
});

describe('computeStats weak-continuation heuristic', () => {
  it("does not flag a pair that beats the board's second-highest card as weak", () => {
    // Regression guard: the heuristic compares a pair against the board's SECOND-highest
    // distinct rank, not just the top card, so pairing the second-best board card (e.g.
    // Kings on a K-high-second board under an Ace) should not be flagged as "weak".
    const hand = {
      id: 'h1',
      heroCards: ['Ks', 'Qh'], // pairs the King on board - not the top card (Ace), but the second-highest
      streets: {
        preflop: [],
        flop: [{ player: 'Hero', action: 'call', amount: 100, potBefore: 100 }],
        turn: [],
        river: [],
      },
      board: { flop: ['Ac', 'Kc', '2d'], turn: null, river: null },
    };
    const stats = computeStats([hand]);
    expect(stats.raw.weakContinues).toHaveLength(0);
  });

  it("does flag a pair below the board's second-highest rank as weak", () => {
    const hand = {
      id: 'h2',
      heroCards: ['2s', '2h'], // bottom pair, well below the board's top two ranks
      streets: {
        preflop: [],
        flop: [{ player: 'Hero', action: 'call', amount: 100, potBefore: 100 }],
        turn: [],
        river: [],
      },
      board: { flop: ['Ac', 'Kc', '9d'], turn: null, river: null },
    };
    const stats = computeStats([hand]);
    expect(stats.raw.weakContinues).toHaveLength(1);
    expect(stats.raw.weakContinues[0].handClass).toBe('Pair');
  });
});

describe('weak calls that are priced in', () => {
  it('stays quiet on a cheap call that closes the action (third pair, 17%, three-way)', () => {
    const raw = computeStats(parseAll(MULTIWAY)).raw;
    expect(raw.weakContinues).toHaveLength(0);
  });

  it('flags the same turn call when it needs more than 20%', () => {
    const bigger = MULTIWAY.replace(/bets 1,200\nd0d00003: calls 1,200\nHero: calls 1,200/, m =>
      m.replaceAll('1,200', '2,000'),
    );
    const raw = computeStats(parseAll(bigger)).raw;
    expect(raw.weakContinues).toHaveLength(1);
    expect(raw.weakContinues[0]).toMatchObject({ street: 'turn', equityNeeded: '21.3', outs: 5 });
  });

  it('stays quiet when the outs cover the price (a flush draw)', () => {
    const hand = {
      id: 'h3',
      heroCards: ['6s', '5s'],
      streets: {
        preflop: [],
        flop: [{ player: 'Hero', action: 'call', amount: 100, potBefore: 200 }],
        turn: [],
        river: [],
      },
      board: { flop: ['Ks', 'Qs', '2d'], turn: null, river: null },
    };
    // 9 outs × 4% = 36% (+5%) against 33% needed.
    expect(computeStats([hand]).raw.weakContinues).toHaveLength(0);
  });

  it('counts outs roughly', () => {
    const outs = (hole, board) => roughOuts(hole, board, bestHand(hole, board));
    expect(outs(['Ts', '6s'], ['Kd', 'Qh', '6c', '2h'])).toBe(5); // trips or two pair
    expect(outs(['3s', '3h'], ['Kd', 'Qh', '9c'])).toBe(2); // a set
    expect(outs(['As', 'Jh'], ['Kd', '7h', '2c'])).toBe(3); // the ace makes top pair
    expect(outs(['6s', '5s'], ['Ks', 'Qs', '2d'])).toBe(9); // flush draw
    expect(outs(['9s', '8s'], ['7s', '6s', '2d'])).toBe(15); // both draws, capped
  });
});

describe('missed 3-bets', () => {
  it('only flags hands worth 3-betting', () => {
    expect(computeStats(parseAll(MULTIWAY)).raw.threeBetOppsMissed).toHaveLength(0); // T6s: call or fold
    const a5s = MULTIWAY.replace('Dealt to Hero [Ts 6s]', 'Dealt to Hero [As 5s]');
    const raw = computeStats(parseAll(a5s)).raw;
    expect(raw.threeBetOppsMissed).toHaveLength(1);
    expect(raw.threeBetOpps).toBe(1);
  });

  it('knows the candidate hands', () => {
    ['Ah Ad', '9c 9d', 'Ah Kd', 'Qs Ac', 'Js As', 'Kh Qh', 'Ad 5d', '9h Kh'].forEach(h =>
      expect(isThreeBetCandidate(h.split(' ')), h).toBe(true),
    );
    ['Ts 6s', '8c 8d', 'Ah Jd', 'Kh Qd', 'Jh Th', '7d 6d'].forEach(h =>
      expect(isThreeBetCandidate(h.split(' ')), h).toBe(false),
    );
  });
});

describe('a dominated top pair on a monotone board (modelled on a reviewed hand)', () => {
  const raw = computeStats(parseAll(DOMINATED)).raw;

  it('flags the flop and turn calls with top pair and a 6 kicker', () => {
    expect(raw.weakTopPairs.map(f => f.street)).toEqual(['flop', 'turn']);
    expect(raw.weakTopPairs[0]).toMatchObject({ kicker: 6, multiway: true, offSuit: true, opponents: 2 });
  });

  it('does not call the river fold cheap when a fourth spade arrives', () => {
    expect(raw.cheapFolds).toHaveLength(0);
    expect(raw.threeBetOppsMissed).toHaveLength(0); // K6s is a fold, not a 3-bet
  });

  it('knows when top pair is easy to dominate', () => {
    const top = (hole, board, opp) => dominatedTopPair(hole.split(' '), board.split(' '), opp);
    expect(top('Kh 6h', 'Ks 9s 7s', 1)).toMatchObject({ kicker: 6, offSuit: true, multiway: false });
    expect(top('Kh 6h', 'Ks 9d 7c', 2)).toMatchObject({ multiway: true, offSuit: false });
    expect(top('Kh 6h', 'Ks 9d 7c', 1)).toBe(null); // heads-up, no flush board
    expect(top('Kh Th', 'Ks 9s 7s', 2)).toBe(null); // a ten kicker is fine
    expect(top('Kh 6s', 'Ks 9s 7s', 2)).toMatchObject({ offSuit: false }); // holds a spade
    expect(top('9h 6h', 'Ks 9s 7s', 2)).toBe(null); // second pair, not top pair
  });

  it('knows when the river completed the draws', () => {
    const done = (hole, board) => riverCompletedDraws(hole.split(' '), board.split(' '));
    expect(done('Kh 6h', 'Ks 9s 7s 2c Js')).toBe(true); // fourth spade
    expect(done('Kh 6h', 'Kd 9s 7c 2c 8h')).toBe(true); // 9-8-7: straights possible
    expect(done('Kh 6h', 'Kd 9s 4c 2c 2h')).toBe(false); // a blank
    expect(done('As 6s', 'Ks 9s 7d 2c Js')).toBe(false); // Hero has the flush
  });

  it('knows when the turn completed the draws, and describes a three-flush board', () => {
    const done = (hole, board) => lastCardCompletedDraws(hole.split(' '), board.split(' '));
    expect(done('Jh Qc', 'Jc 9h 5h Kh')).toBe(true); // third heart
    expect(done('Jh Qc', 'Jc 9h 5h 2c')).toBe(false);
    expect(done('Jh Qc', 'Jc 9h 5h')).toBe(false); // the flop has no last card to judge
    expect(textureWords(boardTexture('Jc 9h 5h Kh'.split(' ')))).toBe('connected, three of a suit'); // QT makes a straight
    expect(textureWords(boardTexture('Jc 9h 5h'.split(' ')))).toBe('two-tone');
    expect(textureWords(boardTexture('Jc Th 9c'.split(' ')))).toBe('connected, two-tone');
  });

  it('still flags a cheap river fold on a blank', () => {
    const blank = parseAll(DOMINATED.replaceAll('Js', '3h'))[0];
    expect(computeStats([blank]).raw.cheapFolds).toHaveLength(1);
  });
});

describe('a limp-reraise called with A5 offsuit (modelled on a reviewed hand)', () => {
  const raw = computeStats(parseAll(LIMP_RERAISE)).raw;

  it('flags the 3-bet call: short, a squeeze still possible behind, in position', () => {
    expect(raw.calledThreeBets).toHaveLength(1);
    expect(raw.calledThreeBets[0]).toMatchObject({
      index: 9,
      stackBB: 46,
      short: true,
      squeezeBehind: 1,
      oop: false,
      equityNeeded: '31.8',
    });
  });

  it('flags the 2bb raise over the limper', () => {
    expect(raw.smallIsoRaises).toEqual([
      expect.objectContaining({ index: 5, sizeBB: 2, targetBB: 3, limpers: 1, oop: false }),
    ]);
  });

  it('does not flag a big enough isolation raise', () => {
    const bigger = LIMP_RERAISE.replace('Hero: raises 200 to 400', 'Hero: raises 600 to 800')
      .replace('a0a00002: calls 200', 'a0a00002: calls 600')
      .replace('raises 1,140 to 1,540', 'raises 740 to 1,540')
      .replace('Hero: calls 1,140', 'Hero: calls 740')
      .replace('a0a00002: calls 1,140', 'a0a00002: calls 740');
    expect(computeStats(parseAll(bigger)).raw.smallIsoRaises).toHaveLength(0);
  });

  it('does not flag the call with a hand that holds up against a 3-bet', () => {
    const aq = LIMP_RERAISE.replace('Dealt to Hero [Ah 5c]', 'Dealt to Hero [Ah Qh]');
    expect(computeStats(parseAll(aq)).raw.calledThreeBets).toHaveLength(0);
  });

  it('knows the often-dominated offsuit hands', () => {
    ['Ah 5c', 'As 9d', 'Kc Td', 'Qh 7s'].forEach(h => expect(isDominatedOffsuit(h.split(' ')), h).toBe(true));
    ['Ah 5h', 'As Td', 'Kc Jd', '9h 9s', 'Jh 7s'].forEach(h => expect(isDominatedOffsuit(h.split(' ')), h).toBe(false));
  });

  it('sizes isolation raises by limpers and position', () => {
    expect(isoRaiseTarget(1, false)).toBe(3);
    expect(isoRaiseTarget(2, false)).toBe(4);
    expect(isoRaiseTarget(1, true)).toBe(4);
  });
});

describe('position in the postflop flags', () => {
  it('flags weak top pair heads-up when out of position', () => {
    expect(dominatedTopPair(['Kh', '6h'], ['Ks', '9d', '7c'], 1, true)).toMatchObject({ oop: true });
    expect(dominatedTopPair(['Kh', '6h'], ['Ks', '9d', '7c'], 1, false)).toBe(null);
  });

  it('marks the reviewed calls as out of position (Hero checked to the bettor)', () => {
    const raw = computeStats(parseAll(DOMINATED)).raw;
    expect(raw.weakTopPairs.every(f => f.oop)).toBe(true);
  });
});

describe('expensive calls checked against estimated equity', () => {
  // The river all-in made bigger: 4,100 into 6,000 needs 40.6%.
  const big = parseAll(
    RIVER_SHOVE.replace('d1d00002 (4,000', 'd1d00002 (5,000')
      .replace('ALLIN 3,100', 'ALLIN 4,100')
      .replace('calls 3,100', 'calls 4,100'),
  );
  afterEach(() => setEquityEstimator(null));

  it('flags on price alone when no estimate is available', () => {
    expect(computeStats(big).raw.bigCalls).toEqual([
      expect.objectContaining({ street: 'river', equityNeeded: '40.6', equity: null }),
    ]);
  });

  it('drops a call whose estimated equity clearly beat the price', () => {
    setEquityEstimator(() => 0.54);
    expect(computeStats(big).raw.bigCalls).toEqual([]);
  });

  it('keeps a close call, with its estimate', () => {
    setEquityEstimator(() => 0.43);
    expect(computeStats(big).raw.bigCalls).toEqual([expect.objectContaining({ equity: '43' })]);
  });
});

describe('cheap folds checked against estimated equity', () => {
  // The reviewed three-way hand with a blank river: folding there needs about 19%.
  const blank = parseAll(DOMINATED.replaceAll('Js', '3h'));
  afterEach(() => setEquityEstimator(null));

  it('leaves out folding the small blind when nobody raised', () => {
    const walk = `CoinPoker Hand #900000000099: NLH (100/200/25) 2026/09/15 21:00:00 AEST
Tournament 'Test Regular' '50060' 3-max Seat #3 is the button
Seat 1: Hero (10,000 in chips)
Seat 2: b0b00009 (10,000 in chips)
Seat 3: b0b00008 (10,000 in chips)
Hero: posts ante 25
b0b00009: posts ante 25
b0b00008: posts ante 25
Hero: posts small blind 100
b0b00009: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [7c 2d]
b0b00008: folds
Hero: folds
b0b00009: RETURN 100
b0b00009 collected 275 from pot
*** SUMMARY ***
Total pot 275`;
    const hand = parseAll(walk)[0];
    expect(hand.streets.preflop.at(-1)).toMatchObject({ player: 'Hero', action: 'fold', toCall: 100 });
    expect(computeStats([hand]).raw.cheapFolds).toHaveLength(0);
  });

  it('falls back to the price alone when no estimate is available', () => {
    expect(computeStats(blank).raw.cheapFolds).toHaveLength(1);
  });

  it('drops a fold whose estimated equity was about what the call needed', () => {
    setEquityEstimator(() => 0.21); // needed 19.2%: within 5 points, a close decision
    expect(computeStats(blank).raw.cheapFolds).toHaveLength(0);
  });

  it('keeps a fold that gave up clearly more equity, and says how much', () => {
    setEquityEstimator(() => 0.31);
    const [f] = computeStats(blank).raw.cheapFolds;
    expect(f).toMatchObject({ street: 'river', equityNeeded: '19.2', equity: '31' });
  });
});

describe('calls below price', () => {
  // Hero calls a river all-in of 3,100 into 5,000 with two pair on a paired board: needs 38.3%.
  const shove = parseAll(RIVER_SHOVE);
  afterEach(() => setEquityEstimator(null));

  it('does nothing until the range estimator is installed', () => {
    expect(computeStats(shove).raw.belowPrice).toEqual([]);
  });

  it('flags a call whose estimated equity was below what it needed, whatever the hand', () => {
    setEquityEstimator(() => 0.26);
    expect(computeStats(shove).raw.belowPrice).toEqual([
      expect.objectContaining({ street: 'river', index: 1, equityNeeded: '38.3', equity: '26', vsAllIn: true }),
    ]);
  });

  it('leaves a call that had the equity it needed', () => {
    setEquityEstimator(() => 0.45);
    expect(computeStats(shove).raw.belowPrice).toEqual([]);
  });

  it('checks preflop calls only against an all-in', () => {
    const asked = [];
    setEquityEstimator((h, street, index) => {
      asked.push(street + ':' + index);
      return 0;
    });
    computeStats(parseAll(DOMINATED));
    expect(asked.filter(k => k.startsWith('preflop'))).toEqual([]);
  });
});

describe('3-bet calls with an often-dominated hand, at the price offered', () => {
  // Modelled on a reviewed hand: Hero opens A7 offsuit from the cutoff and the small blind re-raises
  // to only 1.5× the open, so calling needs about 14%.
  const minThreeBet = `CoinPoker Hand #900000000150: NLH (100/200/0) 2026/09/21 21:00:00 AEST
Tournament 'Test Regular' '50120' 6-max Seat #6 is the button
Seat 1: h1h00001 (10,000 in chips)
Seat 2: h1h00002 (10,000 in chips)
Seat 3: h1h00003 (10,000 in chips)
Seat 4: h1h00004 (10,000 in chips)
Seat 5: Hero (10,000 in chips)
Seat 6: h1h00006 (10,000 in chips)
h1h00001: posts small blind 100
h1h00002: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [Ac 7d]
h1h00003: folds
h1h00004: folds
Hero: raises 200 to 400
h1h00006: folds
h1h00001: raises 200 to 600
h1h00002: folds
Hero: calls 200
*** FLOP *** [Ah 8h Qd]
h1h00001: checks
Hero: checks
*** TURN *** [Ah 8h Qd] [2c]
h1h00001: checks
Hero: checks
*** RIVER *** [Ah 8h Qd 2c] [3s]
h1h00001: checks
Hero: checks
*** SHOWDOWN ***
h1h00001: shows [Kh Kd] (One Pair)
Hero: shows [Ac 7d] (One Pair)
Hero collected 1,400 from pot
*** SUMMARY ***
Total pot 1,400
Board [ Ah 8h Qd 2c 3s ]`;

  it('leaves a call of a min-3-bet alone', () => {
    expect(computeStats(parseAll(minThreeBet)).raw.calledThreeBets).toEqual([]);
  });

  it('still flags a call of a 3× re-raise', () => {
    const normal = parseAll(
      minThreeBet.replace('raises 200 to 600', 'raises 800 to 1,200').replace('Hero: calls 200', 'Hero: calls 800'),
    );
    expect(computeStats(normal).raw.calledThreeBets).toEqual([
      expect.objectContaining({ ratio: 3, equityNeeded: '30.8' }),
    ]);
  });
});

describe('small blind flat calls', () => {
  it('flags calling an open from the small blind, noting the big blind behind and the caller', () => {
    const raw = computeStats(parseAll(DOMINATED)).raw;
    expect(raw.sbFlats).toEqual([
      expect.objectContaining({ street: 'preflop', index: 6, squeezeBehind: 1, callers: 1, worth3bet: false }),
    ]);
  });

  it('leaves calls from other seats alone', () => {
    expect(computeStats(parseAll(MULTIWAY)).raw.sbFlats).toHaveLength(0); // button call
  });
});

describe('betting one pair on a wet board (modelled on a reviewed hand)', () => {
  const raw = computeStats(parseAll(WET_BOARD)).raw;

  it('flags the small flop and turn bets with top pair, with the SPR', () => {
    expect(raw.protection.map(f => [f.street, f.pct, f.spr])).toEqual([
      ['flop', 34, 4.3],
      ['turn', 43, 2.4],
    ]);
    expect(raw.protection[0]).toMatchObject({ connected: true, twoTone: false });
  });

  it('flags the river bet after the king made the queens second pair', () => {
    expect(raw.riverDowngrades).toEqual([expect.objectContaining({ index: 1, pct: 50, overcard: true })]);
    expect(raw.thinValue).toHaveLength(0); // the downgrade flag covers it
  });

  it('calls a river bet on a blank thin value instead', () => {
    const blank = computeStats(parseAll(WET_BOARD.replaceAll('Ks', '3h'))).raw;
    expect(blank.riverDowngrades).toHaveLength(0);
    expect(blank.thinValue).toEqual([expect.objectContaining({ street: 'river', caller: 'c0c00002' })]);
  });

  it('leaves bigger bets and dry boards alone', () => {
    const bigger = WET_BOARD.replace('Hero: bets 370\nc0c00002: calls 370', 'Hero: bets 620\nc0c00002: calls 620');
    expect(computeStats(parseAll(bigger)).raw.protection.map(f => f.street)).toEqual(['turn']);
    const dry = computeStats(parseAll(WET_BOARD.replaceAll('9s', '4s').replaceAll('Td', '7d'))).raw;
    expect(dry.protection.map(f => f.street)).toEqual(['turn']); // the 2d makes it two-tone
  });
});
