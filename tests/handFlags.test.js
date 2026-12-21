import { afterEach, describe, expect, it } from 'vitest';
import { handFlags } from '../src/engine/handFlags.js';
import { demoHistoryText } from '../src/engine/demoHands.js';
import { parseAll } from '../src/engine/parser.js';
import { computeStats } from '../src/engine/stats.js';
import { SAMPLE } from '../src/sample-hand.js';
import { MULTIWAY } from './fixtures/multiwayHand.js';
import { WET_BOARD } from './fixtures/wetBoardHand.js';
import { RIVER_SHOVE } from './fixtures/riverShoveHand.js';
import { FLOP_CHECK } from './fixtures/flopCheckHand.js';
import { SMALL_THREE_BET } from './fixtures/smallThreeBetHand.js';
import { THIN_RIVER_BET } from './fixtures/thinRiverBetHand.js';
import { reasonsForHand, drillDecision } from '../src/engine/reviewQueue.js';
import { setEquityEstimator } from '../src/engine/actionEstimate.js';

// Sample hand 2 with Hero's river bet shrunk to 200 into a pot of about 2,700 (7%): a sizing flag.
const SMALL_BET = parseAll(
  SAMPLE.replace('Hero: bets 891\n6c92fa0e: calls 891', 'Hero: bets 200\n6c92fa0e: calls 200'),
)[1];

// The three-way hand with a 2,000 turn bet: third pair calling 21%, a weak-call flag.
const WEAK_CALL = parseAll(
  MULTIWAY.replace(/bets 1,200\nd0d00003: calls 1,200\nHero: calls 1,200/, m => m.replaceAll('1,200', '2,000')),
)[0];

// The demo history has plenty of every kind of flag.
const hands = parseAll(demoHistoryText({ seed: 7, endDate: '2026-12-17' }));
const flagged = hands.map(h => [h, handFlags(h)]).filter(([, f]) => f.length);
const all = flagged.flatMap(([h, fs]) => fs.map(f => [h, f]));

// The action each kind of flag must point at.
const EXPECTED_ACTION = {
  flagged: ['call'],
  weak: ['call'],
  weaktop: ['call'],
  belowprice: ['call'],
  dom3b: ['call'],
  sbflat: ['call'],
  isosize: ['raise'],
  cheapfold: ['fold'],
  missed3b: ['call'],
  race: ['raise', 'call', 'post'], // a post when the blind put Hero all-in
  missedvalue: ['check', 'bet'],
  raisefold: ['fold'],
  committed: ['fold'],
  small3b: ['raise'],
  spr1: ['call'],
  bigthin: ['bet'],
  raisethin: ['raise'],
  sizing: ['bet', 'raise'],
  protect: ['bet', 'raise'],
  checktp: ['check'],
  downgrade: ['bet', 'raise'],
  thinvalue: ['bet', 'raise'],
};

describe('handFlags', () => {
  // Call below price needs the range estimator, which these tests don't install: it is tested below.
  it('finds every kind of flag in the demo hands (sizing and thin value in hands made for them)', () => {
    const kinds = new Set(all.map(([, f]) => f.key));
    Object.keys(EXPECTED_ACTION)
      .filter(k => !['sizing', 'thinvalue', 'belowprice'].includes(k))
      .forEach(k => expect(kinds, k).toContain(k));
  });

  describe('call below price', () => {
    afterEach(() => setEquityEstimator(null));
    it('points at the river call, with the estimate and the need', () => {
      setEquityEstimator(() => 0.26);
      const hand = parseAll(RIVER_SHOVE)[0];
      const f = handFlags(hand).find(x => x.key === 'belowprice');
      expect(f).toMatchObject({ street: 'river', index: 1, label: 'call below price', tone: 'flag' });
      expect(f.why).toContain('against an all-in needing 38.3% equity, and had about 26%');
      expect(hand.streets.river[1]).toMatchObject({ player: 'Hero', action: 'call' });
    });
  });

  describe('flop check with top pair, then a small bet when the turn got worse', () => {
    const hand = parseAll(FLOP_CHECK)[0];
    const flags = handFlags(hand);

    it('flags the flop check, with the kicker, the board and the SPR', () => {
      const f = flags.find(x => x.key === 'checktp');
      expect(f).toMatchObject({ street: 'flop', index: 0, label: 'checked top pair' });
      expect(hand.streets.flop[0]).toMatchObject({ player: 'Hero', action: 'check' });
      expect(f.why).toContain('top pair with a queen kicker on a two-tone flop, with an SPR of 3.3');
    });

    it('leaves the small turn bet alone once the king and a third heart arrived', () => {
      expect(flags.find(x => x.key === 'protect')).toBeUndefined();
    });

    it('still flags a small turn bet when the turn card was a blank', () => {
      const blank = parseAll(
        FLOP_CHECK.replaceAll('Kh', '2c').replace('[ Jc 9h 5h 2c 2s ]', '[ Jc 9h 5h 2c 3s ]').replace('[2s]', '[3s]'),
      )[0];
      const f = handFlags(blank).find(x => x.key === 'protect');
      expect(f).toMatchObject({ street: 'turn', index: 0 });
      expect(f.why).toContain('on a two-tone board');
    });
  });

  describe('small 3-bet, a flop call leaving SPR under 1, then a turn fold', () => {
    const hand = parseAll(SMALL_THREE_BET)[0];
    afterEach(() => setEquityEstimator(null));

    it('flags the 3-bet, suggesting a shove at 25bb', () => {
      const f = handFlags(hand).find(x => x.key === 'small3b');
      expect(f).toMatchObject({ street: 'preflop', label: 'small 3-bet' });
      expect(hand.streets.preflop[f.index]).toMatchObject({ player: 'Hero', action: 'raise', to: 800 });
      expect(f.why).toContain('re-raised to 4bb, only 1.6× the 2.5bb open');
      expect(f.why).toContain('With 25bb, shoving all-in is often best');
    });

    it('flags the flop call that left less than a pot behind, noting the later fold', () => {
      const f = handFlags(hand).find(x => x.key === 'spr1');
      expect(f).toMatchObject({ street: 'flop', index: 2 });
      expect(f.why).toContain('an SPR of 0.62');
      expect(f.why).toContain('You called, then folded later');
    });

    it('flags the turn fold on price against equity, not on chips already in', () => {
      setEquityEstimator(() => 0.23); // the reviewer's 75% kings mix, close to the 27.7% needed
      const f = handFlags(hand).find(x => x.key === 'committed');
      expect(f).toMatchObject({ street: 'turn', label: 'close fold, big pot' });
      expect(f.why).toContain('calling needed 27.7% equity and you had about 23%');
      expect(f.why).toContain('enough draws and bluffs');
      expect(f.why).not.toContain('% of your starting stack');
    });

    it('leaves a big-pot fold alone when the estimate was well below the price', () => {
      setEquityEstimator(() => 0.1);
      expect(handFlags(hand).find(x => x.key === 'committed')).toBeUndefined();
    });

    it('leaves a 3-bet of about three times the open alone', () => {
      const normal = parseAll(SMALL_THREE_BET.replace('Hero: raises 300 to 800', 'Hero: raises 1,300 to 1,500'))[0];
      expect(handFlags(normal).find(x => x.key === 'small3b')).toBeUndefined();
    });
  });

  describe('second pair: a turn min-raise, then a big river bet', () => {
    const hand = parseAll(THIN_RIVER_BET)[0];
    const flags = handFlags(hand);

    it('flags the big river bet with a thin hand', () => {
      const f = flags.find(x => x.key === 'bigthin');
      expect(f).toMatchObject({ street: 'river', index: 0, label: 'big bet, thin hand' });
      expect(f.why).toContain('You bet 74% of the pot on the river with second pair or worse');
    });

    it('flags raising the small stab, with the player still to act', () => {
      const f = flags.find(x => x.key === 'raisethin');
      expect(f).toMatchObject({ street: 'turn', label: 'raised a medium pair' });
      expect(hand.streets.turn[f.index]).toMatchObject({ player: 'Hero', action: 'raise' });
      expect(f.why).toContain('a player still to act behind you');
    });

    it('describes the raise size as a multiple of the bet', () => {
      const f = flags.find(x => x.key === 'sizing');
      expect(f).toMatchObject({ street: 'turn', label: 'min-raise' });
      expect(f.why).toContain('You min-raised (2× the bet) on the turn');
      expect(f.why).not.toContain('% of the pot');
    });

    it('drills the raise, not the check before it', () => {
      const raw = computeStats([hand]).raw;
      const reasons = reasonsForHand(hand, raw).filter(r => r.type === 'thinRaise');
      expect(drillDecision(hand, reasons)).toMatchObject({
        street: 'turn',
        index: hand.streets.turn.indexOf(hand.streets.turn.find(a => a.player === 'Hero' && a.action === 'raise')),
      });
    });
  });

  it('points a weak-call flag at the turn call', () => {
    const f = handFlags(WEAK_CALL).find(x => x.key === 'weak');
    expect(f).toMatchObject({ street: 'turn', index: 2 });
    expect(WEAK_CALL.streets.turn[2]).toMatchObject({ player: 'Hero', action: 'call', amount: 2000 });
  });

  it('points a thin-value flag at the river bet', () => {
    const hand = parseAll(WET_BOARD.replaceAll('Ks', '3h'))[0];
    const f = handFlags(hand).find(x => x.key === 'thinvalue');
    expect(f).toMatchObject({ street: 'river', index: 1, label: 'thin value' });
    expect(hand.streets.river[1]).toMatchObject({ player: 'Hero', action: 'bet' });
  });

  it('points a sizing flag at the bet, with its size', () => {
    const f = handFlags(SMALL_BET).find(x => x.key === 'sizing');
    expect(f.tag).toBe('sizing 7% · river');
    expect(SMALL_BET.streets.river[f.index]).toMatchObject({ player: 'Hero', action: 'bet', amount: 200 });
    expect(f.why).toContain('bet 7% of the pot on the river');
    // The same small bet with a straight is also a missed-value prompt, on the same action.
    const mv = handFlags(SMALL_BET).find(x => x.key === 'missedvalue');
    expect(mv.index).toBe(f.index);
    expect(mv.why).toContain('straight');
  });

  it("points each flag at one of Hero's own actions, of the right kind", () => {
    all.forEach(([h, f]) => {
      const action = h.streets[f.street][f.index];
      expect(action, f.key + ' in ' + h.id).toBeTruthy();
      expect(action.player).toBe('Hero');
      expect(EXPECTED_ACTION[f.key]).toContain(action.action);
    });
  });

  it('has a short label for the table, the street in the detail tag, and a sentence', () => {
    all.forEach(([, f]) => {
      expect(f.label).not.toMatch(/preflop|flop|turn|river/);
      expect(f.tag).toBe(f.label + ' · ' + f.street);
      expect(f.why.length).toBeGreaterThan(40);
      expect(['flag', 'win', 'info']).toContain(f.tone);
    });
  });

  it('says what Hero held for missed value', () => {
    const [, f] = all.find(([, x]) => x.key === 'missedvalue');
    expect(f.why).toMatch(/two pair|three of a kind|trips|straight|flush|full house|quads/i);
  });

  it('matches the flags the stat panel counts', () => {
    const raw = computeStats(hands).raw;
    const count = key => all.filter(([, f]) => f.key === key).length;
    expect(count('missedvalue')).toBe(raw.missedValue.length);
    expect(count('flagged')).toBe(raw.bigCalls.length);
    expect(count('sizing')).toBe(raw.sizing.length);
  });

  it('lists a hand’s flags in the order they happened', () => {
    const order = { preflop: 0, flop: 1, turn: 2, river: 3 };
    flagged.forEach(([, fs]) => {
      for (let i = 1; i < fs.length; i++) {
        const a = fs[i - 1];
        const b = fs[i];
        expect(order[a.street] * 100 + a.index).toBeLessThanOrEqual(order[b.street] * 100 + b.index);
      }
    });
  });
});

describe('3-bet chances', () => {
  it('do not count calling an all-in open, which cannot be re-raised', () => {
    all
      .filter(([, f]) => f.key === 'missed3b')
      .forEach(([h]) => {
        const open = h.streets.preflop.find(a => a.action === 'raise');
        expect(open.allin, h.id).toBeFalsy();
      });
    const allInOpens = hands.filter(h => {
      const open = h.streets.preflop.find(a => a.action === 'raise');
      return (
        open &&
        open.player !== 'Hero' &&
        open.allin &&
        h.streets.preflop.some(a => a.player === 'Hero' && a.action === 'call')
      );
    });
    expect(allInOpens.length).toBeGreaterThan(0);
    allInOpens.forEach(h => expect(handFlags(h).some(f => f.key === 'missed3b')).toBe(false));
  });
});
