import { describe, it, expect } from 'vitest';
import { allTags, createJournalStore, daysFromGroups, journalReport, PRESET_TAGS } from '../src/engine/journal.js';
import { parseAll } from '../src/engine/parser.js';
import { computeStats } from '../src/engine/stats.js';
import { SAMPLE } from '../src/sample-hand.js';

function fakeStorage() {
  const data = {};
  return { getItem: k => (k in data ? data[k] : null), setItem: (k, v) => (data[k] = v) };
}

// Stand-in hands: only an ID. Each day is one tournament of the given format.
const day = (date, ids, format = 'regular') => ({
  key: date,
  name: date,
  startDate: date,
  format,
  hands: ids.map(id => ({ id, seats: [] })),
});

describe('journal store', () => {
  it('saves ratings and tags per day, and drops an emptied day', () => {
    const store = createJournalStore(fakeStorage());
    store.update('2026/12/01', { play: 'good' });
    store.update('2026/12/01', { tags: ['Tired'] });
    expect(store.load()).toEqual({ '2026/12/01': { play: 'good', tags: ['Tired'] } });
    store.update('2026/12/01', { play: null, tags: [] });
    expect(store.load()).toEqual({});
  });

  it('lists the preset tags, then the player’s own', () => {
    expect(allTags({ a: { tags: ['Tired', 'Coffee'] }, b: { tags: ['Coffee', 'Gym'] } })).toEqual([
      ...PRESET_TAGS,
      'Coffee',
      'Gym',
    ]);
  });
});

describe('journalReport', () => {
  const groups = [day('2026/12/01', ['1', '2']), day('2026/12/02', ['3']), day('2026/12/03', ['4', '5', '6'])];
  const days = daysFromGroups(groups);
  const entries = {
    '2026/12/01': { play: 'good', cards: 'poor', tags: ['Well rested'] },
    '2026/12/02': { play: 'poor', cards: 'poor', tags: ['Tired', 'Multiple games at once'] },
    // 2026/12/03 not rated: left out of every group
  };
  const mistakesById = new Map([
    ['1', [{ cost: 1 }]],
    ['3', [{ cost: 4 }]],
    ['4', [{ cost: 100 }]],
  ]);
  const luckByHand = new Map([
    ['2', -10],
    ['3', 4],
    ['5', 50],
  ]);

  it('pools play quality by play rating', () => {
    const r = journalReport(days, entries, { mistakesById, luckByHand });
    expect(r.ratedDays).toBe(2);
    expect(r.byPlay.good).toMatchObject({ days: 1, hands: 2, qualityBB100: 50, thin: true }); // 1bb over 2 hands
    expect(r.byPlay.poor).toMatchObject({ days: 1, hands: 1, qualityBB100: 400 });
    expect(r.byPlay.average).toMatchObject({ days: 0, hands: 0, qualityBB100: null });
  });

  it('adds up all-in luck by cards rating', () => {
    const r = journalReport(days, entries, { mistakesById, luckByHand });
    expect(r.byCards.poor).toMatchObject({ days: 2, allIns: 2, luckBB: -6 });
  });

  it('compares days with and without each tag used', () => {
    const r = journalReport(days, entries, { mistakesById, luckByHand });
    const tired = r.tags.find(t => t.tag === 'Tired');
    expect(tired.with).toMatchObject({ days: 1, qualityBB100: 400, poorPlayShare: 1 });
    expect(tired.without).toMatchObject({ days: 1, qualityBB100: 50, goodPlayShare: 1 });
    expect(r.tags.map(t => t.tag)).toEqual(['Well rested', 'Tired', 'Multiple games at once']); // unused tags left out
  });

  it('waits for play quality, and compares key stats in one format only', () => {
    const hands = parseAll(SAMPLE);
    const g = [
      { ...day('2026/12/01', []), hands: hands.slice(0, 2) },
      { ...day('2026/12/01', [], 'hyper'), key: 'h', hands: hands.slice(2) },
    ];
    const r = journalReport(daysFromGroups(g), { '2026/12/01': { play: 'good', tags: [] } }, { format: 'regular' });
    expect(r.byPlay.good.qualityBB100).toBeNull();
    expect(r.byPlay.good.formatHands).toBe(2);
    expect(r.byPlay.good.stats.vpip).toBe(Number(computeStats(hands.slice(0, 2)).vpip));
  });
});
