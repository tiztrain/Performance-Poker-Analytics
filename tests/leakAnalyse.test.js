import { describe, it, expect } from 'vitest';
import { parseHand } from '../src/engine/parser.js';
import { findLeaks } from '../src/engine/leaks/leaks.js';
import {
  analysisContext,
  createAiLeakStore,
  readSuggestions,
  ruleId,
  sampleHands,
} from '../src/engine/leaks/analyse.js';
import { SYNC_KEYS } from '../src/engine/sync.js';

let nextId = 900000000990;
function hand(cards, body, time = '20:00:00') {
  const names = ['alice', 'bob', 'Hero', 'carol'];
  return parseHand(
    [
      `CoinPoker Hand #${nextId++}: NLH (100/200/25) 2026/12/01 ${time} AEST`,
      `Tournament 'Test' '1' 4-max Seat #4 is the button`,
      ...names.map((n, i) => `Seat ${i + 1}: ${n} (10,000 in chips)`),
      ...names.map(n => `${n}: posts ante 25`),
      'alice: posts small blind 100',
      'bob: posts big blind 200',
      '*** HOLE CARDS ***',
      `Dealt to Hero [${cards}]`,
      ...body,
    ].join('\n'),
  );
}
const called = () =>
  hand('Kd 8c', [
    'carol: raises 400 to 600',
    'alice: folds',
    'bob: folds',
    'Hero: calls 600',
    '*** FLOP *** [Ac 9d 2h]',
    'carol: bets 800',
    'Hero: folds',
    'carol collected 1,700 from pot',
  ]);
const folded = () => hand('7d 2c', ['carol: raises 400 to 600', 'alice: folds', 'bob: folds', 'Hero: folds']);

function memoryStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

const goodRule = { street: 'preflop', action: 'call', raisesBefore: { min: 1, max: 1 }, cards: { maxLow: 9 } };

describe('readSuggestions', () => {
  it('keeps checked rules as measurable, and the rest as ideas to study', () => {
    const out = readSuggestions([
      { title: 'Calling opens with weak hands', why: 'w', advice: 'a', rule: goodRule },
      { title: 'Bad rule', why: 'w', advice: 'a', rule: { street: 'flop', action: 'call' } }, // no facingBet
      { title: 'Bet sizing tells', why: 'w', advice: 'a', rule: null },
      { why: 'no title' },
    ]);
    expect(out.map(s => s.kind)).toEqual(['rule', 'idea', 'idea']);
    expect(out[0].rule).toMatchObject({ ...goodRule, title: 'Calling opens with weak hands' });
    expect(out[1].errors.length).toBeGreaterThan(0);
    expect(readSuggestions('nonsense')).toEqual([]);
  });
});

describe('ruleId', () => {
  it('is the same for the same rule whatever the field order', () => {
    expect(ruleId({ a: 1, b: 2 })).toBe(ruleId({ b: 2, a: 1 }));
    expect(ruleId({ a: 1 })).not.toBe(ruleId({ a: 2 }));
  });
});

describe('createAiLeakStore', () => {
  it('tracks a rule once, gives a detector for it, and untracks it', () => {
    const store = createAiLeakStore(memoryStorage());
    const rule = readSuggestions([{ title: 'T', why: '', advice: 'A', rule: goodRule }])[0].rule;
    const id = store.track(rule);
    store.track(rule);
    expect(store.load().tracked).toHaveLength(1);
    expect(store.isTracked(id)).toBe(true);
    const [d] = store.detectors();
    expect(d.id).toBe(id);
    expect(d.find(called())).not.toBe(null);
    store.untrack(id);
    expect(store.detectors()).toEqual([]);
  });

  it('keeps the latest analysis, and syncs across devices', () => {
    const store = createAiLeakStore(memoryStorage());
    store.saveLast('regular', [{ title: 'x' }], new Date('2026-12-28T01:00:00Z'));
    expect(store.load().last).toEqual({
      at: '2026-12-28T01:00:00.000Z',
      format: 'regular',
      suggestions: [{ title: 'x' }],
    });
    expect(SYNC_KEYS).toContain('aiLeaks.v1');
  });
});

describe('analysisContext', () => {
  const hands = [called(), folded(), called()];
  it('sends stats, the tracked leaks and hands with opponents as Villain, never their names', () => {
    const text = analysisContext(findLeaks(hands), hands, { formatName: 'Regular' });
    expect(text).toMatch(/3 tournament hands, format: Regular/);
    expect(text).toMatch(/VPIP/);
    expect(text).toMatch(/Calling raises with weak hands: 2 spots/);
    expect(text).toMatch(/Villain/);
    expect(text).not.toMatch(/carol|alice|bob/);
  });

  it('samples only hands Hero played, and stops at the size limit', () => {
    expect(sampleHands(hands).length).toBe(2);
    const short = analysisContext(findLeaks(hands), hands, {
      config: { maxChars: 2000, lossHands: 25, otherHands: 15 },
    });
    expect(short.length).toBeLessThanOrEqual(2000);
  });
});
