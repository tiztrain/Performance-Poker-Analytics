import { describe, it, expect } from 'vitest';
import { parseHand } from '../src/engine/parser.js';
import { createFocusStore, focusReport, handsSince, latestSession } from '../src/engine/leaks/focus.js';
import { SYNC_KEYS } from '../src/engine/sync.js';
import weakCallOutsideBb from '../src/engine/leaks/detectors/weakCallOutsideBb.js';
import smallPairContinue from '../src/engine/leaks/detectors/smallPairContinue.js';
import { DETECTORS } from '../src/engine/leaks/leaks.js';

// A 4-handed hand at 100/200, ante 25. Hero in seat 3, p4 on the button. Names are made up.
let nextId = 900000000900;
function hand(cards, body, { date = '2026/12/01', tourneyId = '1' } = {}) {
  const names = ['p1', 'p2', 'Hero', 'p4'];
  return parseHand(
    [
      `CoinPoker Hand #${nextId++}: NLH (100/200/25) ${date} 20:00:00 AEST`,
      `Tournament 'Test' '${tourneyId}' 4-max Seat #4 is the button`,
      ...names.map((n, i) => `Seat ${i + 1}: ${n} (10,000 in chips)`),
      ...names.map(n => `${n}: posts ante 25`),
      'p1: posts small blind 100',
      'p2: posts big blind 200',
      '*** HOLE CARDS ***',
      `Dealt to Hero [${cards}]`,
      ...body,
    ].join('\n'),
  );
}
const facingOpen = heroAction => ['p4: raises 400 to 600', 'p1: folds', 'p2: folds', `Hero: ${heroAction}`];

describe('chances', () => {
  it('every measured detector has a chance rule, and every spot it finds is a chance', () => {
    DETECTORS.filter(d => d.costType === 'measured').forEach(d => expect(typeof d.chance).toBe('function'));
    const called = hand('Jd 8c', facingOpen('calls 600'));
    expect(weakCallOutsideBb.chance(called)).toEqual(weakCallOutsideBb.find(called));
  });

  it('counts a fold or a raise as the spot coming up and the plan followed', () => {
    const folded = hand('Jd 8c', facingOpen('folds'));
    const raised = hand('Jd 8c', facingOpen('raises 1,200 to 1,800'));
    expect(weakCallOutsideBb.chance(folded)).toEqual({ street: 'preflop', index: 5 });
    expect(weakCallOutsideBb.find(folded)).toBe(null);
    expect(weakCallOutsideBb.chance(raised)).not.toBe(null);
    expect(weakCallOutsideBb.chance(hand('As Kd', facingOpen('folds')))).toBe(null); // not a weak hand
  });

  it('smallPairContinue: a fold to the bet is a chance taken the right way', () => {
    const pre = ['Hero: raises 300 to 500', 'p4: calls 500', 'p1: folds', 'p2: folds'];
    const folded = hand('5s 5d', [...pre, '*** FLOP *** [Kc 9d 2h]', 'p4: bets 600', 'Hero: folds']);
    expect(smallPairContinue.chance(folded)).toEqual({ street: 'flop', index: 1 });
    expect(smallPairContinue.find(folded)).toBe(null);
  });
});

describe('focusReport', () => {
  it('reports chances and how often the plan was followed', () => {
    const hands = [
      hand('Jd 8c', facingOpen('folds')),
      hand('Jd 8c', facingOpen('calls 600')),
      hand('Qd 7c', facingOpen('folds')),
      hand('As Kd', facingOpen('calls 600')), // not a chance
    ];
    const r = focusReport(weakCallOutsideBb, hands);
    expect(r).toMatchObject({ chances: 3, followed: 2 });
    expect(r.spots.map(s => s.followed)).toEqual([true, false, true]);
  });
});

describe('latestSession and handsSince', () => {
  const a = hand('Jd 8c', facingOpen('folds'), { date: '2026/12/20', tourneyId: '1' });
  const b = hand('Jd 8c', facingOpen('folds'), { date: '2026/12/22', tourneyId: '2' });
  const c = hand('Jd 8c', facingOpen('folds'), { date: '2026/12/22', tourneyId: '3' });

  it('picks every tournament that started on the latest day', () => {
    const s = latestSession([a, b, c]);
    expect(s.date).toBe('2026/12/22');
    expect(s.hands.map(h => h.id).sort()).toEqual([b.id, c.id].sort());
    expect(latestSession([])).toEqual({ date: null, hands: [] });
  });

  it('keeps hands from the pin’s date on', () => {
    expect(handsSince([a, b, c], '2026-12-21').map(h => h.id)).toEqual([b.id, c.id]);
  });
});

describe('createFocusStore', () => {
  function storage() {
    const m = new Map();
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
  }

  it('pins at most two leaks, saves them, and unpins', () => {
    const st = storage();
    const store = createFocusStore(st);
    const now = new Date(2026, 11, 28, 9, 30); // local time
    expect(store.pin('a', now)).toBe(true);
    expect(store.pin('b', now)).toBe(true);
    expect(store.canPin()).toBe(false);
    expect(store.pin('c', now)).toBe(false);
    expect(store.pins().map(p => p.id)).toEqual(['a', 'b']);
    expect(createFocusStore(st).isPinned('b')).toBe(true); // saved
    store.unpin('a');
    expect(store.pins()).toEqual([{ id: 'b', at: '2026-12-28' }]);
  });

  it('is synced across devices', () => {
    expect(SYNC_KEYS).toContain('leakFocus.v1');
  });
});
