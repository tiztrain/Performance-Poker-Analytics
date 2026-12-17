// ---------- Day journal ----------
// The player rates each day (by tournament start date): how they played and how their cards ran,
// each Good / Average / Poor, and ticks habit tags (tired, took breaks, multiple games at once...).
// journalReport compares those ratings and tags with what the app measures:
// - play quality (bb lost to mistakes per 100 hands, engine/quality.js): does "I played well"
//   match fewer measured mistakes?
// - all-in luck (actual − expected all-in results, engine/allInEv.js): do "bad cards" days really
//   have bad luck?
// - key stats (engine/stats.js), one format at a time: e.g. looser when tired?
// Hands are pooled across the days in each group, so a 300-hand day counts more than a 30-hand one.
// Groups with few days are marked `thin`: with a handful of days, a difference is often chance.

import { computeStats } from './stats.js';
import { scoreHands } from './quality.js';
import { TARGET_STATS } from './targets.js';

export const RATINGS = ['good', 'average', 'poor'];
export const RATING_LABELS = { good: 'Good', average: 'Average', poor: 'Poor' };
export const PRESET_TAGS = [
  'Well rested',
  'Tired',
  'Tilted',
  'Took breaks',
  'Distracted',
  'Played late',
  'Alcohol',
  'Multiple games at once',
];
export const THIN_DAYS = 5;
const KEY = 'dayJournal.v1';

// Saved entries: { 'YYYY/MM/DD': { play, cards, tags: [] } }. Storage is passed in (localStorage,
// or a stand-in in tests).
export function createJournalStore(storage) {
  let memory = {};
  function load() {
    try {
      const v = storage ? JSON.parse(storage.getItem(KEY) || '{}') : memory;
      return v && typeof v === 'object' ? v : {};
    } catch {
      return memory;
    }
  }
  function save(v) {
    memory = v;
    try {
      if (storage) storage.setItem(KEY, JSON.stringify(v));
    } catch {
      // keep the in-memory copy
    }
  }
  return {
    load,
    // Merges `changes` into one day's entry; an entry left with nothing in it is removed.
    update(date, changes) {
      const all = { ...load() };
      const e = { tags: [], ...all[date], ...changes };
      if (!e.play) delete e.play;
      if (!e.cards) delete e.cards;
      if (!e.play && !e.cards && !e.tags.length) delete all[date];
      else all[date] = e;
      save(all);
    },
  };
}

// Every tag used so far: the presets first, then the player's own in the order first used.
export function allTags(entries) {
  const own = [];
  Object.values(entries).forEach(e =>
    (e.tags || []).forEach(t => !PRESET_TAGS.includes(t) && !own.includes(t) && own.push(t)),
  );
  return [...PRESET_TAGS, ...own];
}

// One entry per tournament start date: { date, groups, hands }. groups need .startDate set.
export function daysFromGroups(groups) {
  const map = new Map();
  groups.forEach(g => {
    if (!g.startDate) return;
    if (!map.has(g.startDate)) map.set(g.startDate, { date: g.startDate, groups: [], hands: [] });
    const d = map.get(g.startDate);
    d.groups.push(g);
    d.hands.push(...g.hands);
  });
  return [...map.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// days: from daysFromGroups. luckByHand: Map of hand ID -> luck in bb (all-ins only). mistakesById:
// from engine/quality.js, or null while it's still being worked out.
function measure(days, { mistakesById, luckByHand, format }) {
  const hands = days.flatMap(d => d.hands);
  const formatHands = format ? days.flatMap(d => d.groups.filter(g => g.format === format).flatMap(g => g.hands)) : [];
  let luckBB = 0;
  let allIns = 0;
  hands.forEach(h => {
    if (luckByHand && luckByHand.has(h.id)) {
      luckBB += luckByHand.get(h.id);
      allIns++;
    }
  });
  const stats = formatHands.length ? computeStats(formatHands) : null;
  return {
    days: days.length,
    hands: hands.length,
    thin: days.length < THIN_DAYS,
    qualityBB100: mistakesById && hands.length ? scoreHands(hands, mistakesById).bbPer100 : null,
    allIns,
    luckBB,
    luckPer100: hands.length ? (100 * luckBB) / hands.length : null,
    formatHands: formatHands.length,
    // computeStats gives '33.3'-style strings, or null with no qualifying hands.
    stats:
      stats &&
      Object.fromEntries(TARGET_STATS.map(({ key }) => [key, stats[key] === null ? null : Number(stats[key])])),
  };
}

// Pooled measures for each rating and each tag. Only days with an entry count.
// format: the format whose key stats to compare (stats are never blended across formats).
export function journalReport(days, entries, { mistakesById = null, luckByHand = null, format = null } = {}) {
  const opts = { mistakesById, luckByHand, format };
  const rated = days.filter(d => entries[d.date]);
  const by = field =>
    Object.fromEntries(
      RATINGS.map(r => [
        r,
        measure(
          rated.filter(d => entries[d.date][field] === r),
          opts,
        ),
      ]),
    );
  const tags = allTags(entries)
    .map(tag => {
      const withTag = rated.filter(d => (entries[d.date].tags || []).includes(tag));
      const without = rated.filter(d => !(entries[d.date].tags || []).includes(tag));
      const share = (ds, field, r) =>
        ds.length ? ds.filter(d => entries[d.date][field] === r).length / ds.length : null;
      return {
        tag,
        with: {
          ...measure(withTag, opts),
          goodPlayShare: share(withTag, 'play', 'good'),
          poorPlayShare: share(withTag, 'play', 'poor'),
        },
        without: {
          ...measure(without, opts),
          goodPlayShare: share(without, 'play', 'good'),
          poorPlayShare: share(without, 'play', 'poor'),
        },
      };
    })
    .filter(t => t.with.days > 0);
  return { ratedDays: rated.length, byPlay: by('play'), byCards: by('cards'), tags };
}
