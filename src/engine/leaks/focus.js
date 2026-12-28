// ---------- Leak tracker: focus on one or two leaks ----------
// The user pins up to two leaks to work on. After each session the Leaks page shows how those
// went: how many times the spot came up (a "chance": the detector's chance(hand)), and how many of
// those hands Hero followed the plan, meaning the detector found no mistake in the hand.
//
// "After each upload" is taken as the latest day of play (by tournament start, as elsewhere), so
// it works the same whether the day's hands were loaded in one file or several, and on any device.
// Pins are saved in localStorage (passed in, so tests use a stand-in) and synced like other
// settings (engine/sync.js).

import { groupByTournament, groupStartDate, handSortKey } from '../grouping.js';
import { LEAK_CONFIG } from './config.js';

const KEY = 'leakFocus.v1';

// Chances and plan-followed counts for one detector over some hands.
export function focusReport(detector, hands) {
  let chances = 0;
  let followed = 0;
  const spots = [];
  for (const hand of hands) {
    if (!detector.chance || !detector.chance(hand)) continue;
    chances++;
    const ok = !detector.find(hand);
    if (ok) followed++;
    spots.push({ hand, followed: ok });
  }
  return { chances, followed, spots };
}

// The hands of the most recent day of play: every tournament that started on the latest date.
// Returns { date: 'YYYY/MM/DD' | null, hands }.
export function latestSession(hands) {
  const groups = groupByTournament(hands);
  if (!groups.length) return { date: null, hands: [] };
  const dated = groups.map(g => ({ g, date: groupStartDate(g) }));
  const latest = dated.reduce((d, x) => (x.date && (!d || x.date > d) ? x.date : d), null);
  return { date: latest, hands: dated.filter(x => x.date === latest).flatMap(x => x.g.hands) };
}

// Hands played on or after a pin's date ('YYYY-MM-DD').
export function handsSince(hands, isoDate) {
  const from = (isoDate || '').slice(0, 10).replace(/-/g, '');
  return hands.filter(h => handSortKey(h).slice(0, 8) >= from);
}

// Saved pins: { pins: [{ id, at: 'YYYY-MM-DD' }] }, at most config.maxFocus, oldest first.
export function createFocusStore(storage, config = LEAK_CONFIG) {
  let memory = { pins: [] };
  function load() {
    if (!storage) return memory;
    try {
      const v = JSON.parse(storage.getItem(KEY) || 'null');
      return v && Array.isArray(v.pins) ? v : { pins: [] };
    } catch {
      return memory;
    }
  }
  function save(state) {
    memory = state;
    if (!storage) return;
    try {
      storage.setItem(KEY, JSON.stringify(state));
    } catch {
      // keep the in-memory copy
    }
  }
  return {
    pins: () => load().pins,
    isPinned: id => load().pins.some(p => p.id === id),
    canPin: () => load().pins.length < config.maxFocus,
    // Returns false when two are already pinned.
    pin(id, now = new Date()) {
      const s = load();
      if (s.pins.some(p => p.id === id)) return true;
      if (s.pins.length >= config.maxFocus) return false;
      // The local date, like the hand histories' own dates, so "since you picked it" starts on
      // the day the user sees on their calendar.
      const pad = n => String(n).padStart(2, '0');
      const at = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
      save({ pins: [...s.pins, { id, at }] });
      return true;
    },
    unpin(id) {
      const s = load();
      save({ pins: s.pins.filter(p => p.id !== id) });
    },
  };
}
