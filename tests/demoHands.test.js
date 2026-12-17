import { describe, expect, it } from 'vitest';
import { demoHistoryText } from '../src/engine/demoHands.js';
import { parseAll } from '../src/engine/parser.js';
import { groupByTournament, handSortKey } from '../src/engine/grouping.js';
import { classifyFormat } from '../src/engine/format.js';
import { computeStats } from '../src/engine/stats.js';

const text = demoHistoryText({ seed: 7, endDate: '2026-12-17' });
const hands = parseAll(text);

describe('demo history', () => {
  it('is big: well over a thousand hands across many tournaments and days', () => {
    expect(hands.length).toBeGreaterThan(1200);
    expect(groupByTournament(hands).length).toBeGreaterThanOrEqual(15);
    expect(new Set(hands.map(h => h.dateStr)).size).toBeGreaterThanOrEqual(12);
  });

  it('is the same every time for the same seed, and different for another seed', () => {
    expect(demoHistoryText({ seed: 7, endDate: '2026-12-17' })).toBe(text);
    expect(demoHistoryText({ seed: 8, endDate: '2026-12-17' })).not.toBe(text);
  });

  it('ends on the given day', () => {
    const dates = hands.map(h => h.dateStr).sort();
    expect(dates[dates.length - 1]).toBe('2026/12/17');
  });

  it('parses every hand fully, with Hero dealt in', () => {
    hands.forEach(h => {
      expect(h.id).toBeTruthy();
      expect(h.heroCards).toHaveLength(2);
      expect(h.seats.length).toBeGreaterThanOrEqual(2);
      expect(h.tourneyId).toBeTruthy();
    });
  });

  it('adds up chip for chip: the pot matches what went in and what was collected', () => {
    hands.forEach(h => {
      const collected = h.collections.reduce((t, c) => t + c.amount, 0);
      expect(h.pot).toBe(h.summary.totalPot);
      expect(collected).toBe(h.summary.totalPot);
    });
  });

  it("carries Hero's stack from each hand to the next in a tournament", () => {
    groupByTournament(hands).forEach(g => {
      const ordered = [...g.hands].sort((a, b) => (handSortKey(a) < handSortKey(b) ? -1 : 1));
      for (let i = 1; i < ordered.length; i++) {
        expect(ordered[i].heroStartStack).toBe(ordered[i - 1].heroStartStack + ordered[i - 1].heroNetChips);
      }
    });
  });

  it('gives Hero some weak calls to review', () => {
    expect(computeStats(hands).raw.weakContinues.length).toBeGreaterThanOrEqual(5);
  });

  it('covers every format, all-ins, side pots and showdowns', () => {
    const formats = new Set(hands.map(h => classifyFormat(h.tourney)));
    ['regular', 'turbo', 'hyper', 'satellite'].forEach(f => expect(formats).toContain(f));
    expect(hands.filter(h => /ALLIN/.test(h.raw)).length).toBeGreaterThan(100);
    expect(hands.some(h => /side pot/.test(h.raw))).toBe(true);
    expect(hands.filter(h => h.reachedShowdown).length).toBeGreaterThan(50);
  });

  it('gives Hero believable stats', () => {
    const s = computeStats(hands);
    expect(Number(s.vpip)).toBeGreaterThan(15);
    expect(Number(s.vpip)).toBeLessThan(32);
    expect(Number(s.pfr)).toBeLessThan(Number(s.vpip));
    expect(Number(s.wsd)).toBeGreaterThan(30);
    expect(Number(s.wsd)).toBeLessThan(70);
  });
});

describe('demo history pots', () => {
  it('labels the first of several pots the main pot and the rest side pots', () => {
    hands.filter(h => /side pot/.test(h.raw)).forEach(h => expect(h.raw).toMatch(/collected [\d,]+ from main pot/));
  });
});
