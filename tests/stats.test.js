import { describe, it, expect } from 'vitest';
import { parseAll } from '../src/engine/parser.js';
import {
  computeStats,
  dominatedTopPair,
  isThreeBetCandidate,
  riverCompletedDraws,
  roughOuts,
} from '../src/engine/stats.js';
import { bestHand } from '../src/engine/cards.js';
import { SAMPLE } from '../src/sample-hand.js';
import { MULTIWAY } from './fixtures/multiwayHand.js';
import { DOMINATED } from './fixtures/dominatedHand.js';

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

  it('still flags a cheap river fold on a blank', () => {
    const blank = parseAll(DOMINATED.replaceAll('Js', '3h'))[0];
    expect(computeStats([blank]).raw.cheapFolds).toHaveLength(1);
  });
});
