import { describe, it, expect } from 'vitest';
import { handDays, leakProgress } from '../src/engine/leaks/progress.js';

// Plain stand-ins: progress only needs each hand's id, time and tournament.
function fakeHands(perDay, days) {
  const hands = [];
  days.forEach((date, d) => {
    for (let i = 0; i < perDay; i++) {
      hands.push({
        id: date + '-' + i,
        dateStr: date.replace(/-/g, '/'),
        timeStr: '20:' + String(Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0'),
        tourney: 'Test',
        tourneyId: String(d),
      });
    }
  });
  return hands;
}

describe('leakProgress', () => {
  const hands = fakeHands(100, ['2026-12-01', '2026-12-02', '2026-12-03', '2026/12/04']);
  const spot = (h, bb) => ({ handId: h.id, adjustedBB: bb });

  it('gives one point per day once the window fills, with the window’s spots and cost per 100', () => {
    // Day 1: two spots losing 5bb each; day 3: one spot winning 2bb.
    const spots = [spot(hands[10], -5), spot(hands[20], -5), spot(hands[250], 2)];
    const pts = leakProgress(spots, hands, { windowHands: 200 });
    expect(pts.map(p => p.date)).toEqual(['2026/12/02', '2026/12/03', '2026/12/04']);
    expect(pts[0]).toMatchObject({ spots: 2, hands: 200 });
    expect(pts[0].costPer100).toBeCloseTo(-5); // -10bb over 200 hands
    expect(pts[1].spots).toBe(1); // day 1 has left the window
    expect(pts[1].costPer100).toBeCloseTo(1);
    expect(pts[2]).toMatchObject({ spots: 1 });
  });

  it('orders by time, not by the order hands were loaded', () => {
    const shuffled = hands.slice().reverse();
    const spots = [spot(hands[10], -5)];
    expect(leakProgress(spots, shuffled, { windowHands: 200 })).toEqual(
      leakProgress(spots, hands, { windowHands: 200 }),
    );
  });

  it('puts a tournament that runs past midnight on its start day', () => {
    const late = [
      { id: 'a', dateStr: '2026/12/01', timeStr: '23:59:00', tourney: 'T', tourneyId: '9' },
      { id: 'b', dateStr: '2026/12/02', timeStr: '00:10:00', tourney: 'T', tourneyId: '9' },
    ];
    expect(handDays(late).get('b')).toBe('2026/12/01');
  });

  it('returns nothing when there are fewer hands than the window', () => {
    expect(leakProgress([], hands, { windowHands: 1000 })).toEqual([]);
  });
});
