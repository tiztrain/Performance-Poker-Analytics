// ---------- Range model: what villain probably holds ----------
// An estimate, not a solver. Built from three parts:
// 1. Default preflop charts: a percentage of the best hands for each spot (e.g. a UTG open is the
//    best 14%), editable by the player. "Best" is equity against a random hand from the
//    precomputed table, adjusted: suited and connected hands get a small bonus (they play better
//    after the flop than raw equity suggests) and pairs a small penalty (raw equity overrates
//    small and middle pairs against A-K and broadways).
// 2. Villain's preflop range in a hand comes from their last voluntary preflop action: open,
//    limp, call an open, 3-bet, call a 3-bet, 4-bet, or check the big blind.
// 3. After the flop, every villain action re-weights each possible holding by its hand category
//    (strong, top pair, weaker pair, draw, nothing): big bets keep strong hands, draws and some
//    bluffs; calls keep pairs and draws; checks make the strongest hands less likely. A bet or
//    raise into two or more players narrows further (MULTIWAY_BET_WEIGHTS).
// Equity against the range is then estimated by random sampling (Monte Carlo).
// Weights and percentages are recorded in docs/ROADMAP.md section 9.

import { ALL_CELLS, cellName, combosForCell } from './rangeGrid.js';
import { postflopCategory } from './handCategories.js';
import { computeHandPositions, positionLabelsForSize } from './positions.js';
import { eval7, seededRandom } from './equity.js';
import { parseCard } from './cards.js';

const WEIGHTS = ALL_CELLS.map(c => combosForCell(c).length);
const RANKS = 'AKQJT98765432';

// Default sizes, as % of all 1,326 starting hands.
// The open (first raise) charts depend on how many players are still to act behind the opener, not
// on the seat's name: UTG at a 6-player table has 5 players behind, like MP+1 at a 10-player table,
// so both use the same chart. The charts are named after the 10-player seat with that many behind;
// `behind` counts them (including both blinds). See openKeyFor.
export const RANGE_SPECS = [
  { key: 'open_UTG', label: 'Open: UTG', pct: 12, behind: 9 },
  { key: 'open_UTG+1', label: 'Open: UTG+1', pct: 13, behind: 8 },
  { key: 'open_UTG+2', label: 'Open: UTG+2', pct: 15, behind: 7 },
  { key: 'open_MP', label: 'Open: MP', pct: 17, behind: 6 },
  { key: 'open_MP+1', label: 'Open: MP+1', pct: 19, behind: 5 },
  { key: 'open_HJ', label: 'Open: HJ', pct: 23, behind: 4 },
  { key: 'open_CO', label: 'Open: CO', pct: 29, behind: 3 },
  { key: 'open_BTN', label: 'Open: BTN', pct: 45, behind: 2 },
  { key: 'open_SB', label: 'Open: SB', pct: 40, behind: 1 },
  { key: 'limp', label: 'Limp', pct: 50, excludeTop: 10 },
  { key: 'callOpen', label: 'Call an open', pct: 21, excludeTop: 7 },
  { key: 'bbDefend', label: 'Big blind call vs an open', pct: 45, excludeTop: 7 },
  { key: 'threeBet', label: '3-bet', pct: 7 },
  { key: 'callThreeBet', label: 'Call a 3-bet', pct: 12, excludeTop: 3 },
  { key: 'fourBet', label: '4-bet', pct: 3 },
  { key: 'bbCheck', label: 'Big blind check (no raise)', pct: 100, excludeTop: 10 },
];

// Strength order of the 169 cells, strongest first.
export function strengthOrder(eq) {
  const score = ALL_CELLS.map((cell, i) => {
    let s = 0;
    let w = 0;
    for (let j = 0; j < 169; j++) {
      s += WEIGHTS[j] * eq(i, j);
      w += WEIGHTS[j];
    }
    const vsRandom = s / w;
    const [a, b, kind] = cell;
    const gap = Math.abs(RANKS.indexOf(a) - RANKS.indexOf(b));
    const bonus = (a === b ? -0.02 : 0) + (kind === 's' ? 0.025 : 0) + (a !== b && gap <= 1 ? 0.015 : 0);
    return { i, s: vsRandom + bonus };
  });
  return score.sort((x, y) => y.s - x.s).map(x => x.i);
}

// Cells making up the top `pct`% of combos (by the strength order), minus the top `excludeTop`%.
export function topRange(order, pct, excludeTop = 0) {
  const range = new Float64Array(169);
  let combos = 0;
  for (const i of order) {
    const before = combos;
    combos += WEIGHTS[i];
    if ((100 * before) / 1326 >= pct) break;
    if ((100 * combos) / 1326 > excludeTop + 0.0001) range[i] = 1;
  }
  return range;
}

export function rangeShare(range) {
  let w = 0;
  for (let i = 0; i < 169; i++) w += WEIGHTS[i] * range[i];
  return w / 1326;
}

// Default ranges, with the player's overrides ({ key: [cell names] }) on top.
export function buildRanges(eq, overrides = {}) {
  const order = strengthOrder(eq);
  const ranges = {};
  RANGE_SPECS.forEach(spec => {
    if (Array.isArray(overrides[spec.key])) {
      const r = new Float64Array(169);
      overrides[spec.key].forEach(name => {
        const i = ALL_CELLS.indexOf(name);
        if (i !== -1) r[i] = 1;
      });
      ranges[spec.key] = r;
    } else {
      ranges[spec.key] = topRange(order, spec.pct, spec.excludeTop || 0);
    }
  });
  return ranges;
}

// Which preflop range a player's action puts them in. Returns a range key.
export function preflopRangeKey(hand, player, uptoIndex = Infinity) {
  const acts = hand.streets.preflop;
  const position = computeHandPositions(hand).get(player);
  let key = null;
  let raises = 0;
  acts.forEach((a, i) => {
    if (i >= uptoIndex || a.action === 'post' || a.action === 'fold') return;
    if (a.player === player) {
      if (a.action === 'raise') {
        if (raises === 0) key = openKeyFor(position, hand.seats.length) || 'open_CO';
        else if (raises === 1) key = 'threeBet';
        else key = 'fourBet';
      } else if (a.action === 'call') {
        if (raises === 0) key = 'limp';
        else if (raises === 1) key = position === 'BB' ? 'bbDefend' : 'callOpen';
        else key = 'callThreeBet';
      } else if (a.action === 'check' && raises === 0) {
        key = 'bbCheck';
      }
    }
    if (a.action === 'raise') raises++;
  });
  return key;
}

// Players who still act after `position` before the flop, at a table of `seated` players: the
// seats after it up to the button, plus both blinds. The small blind has only the big blind behind;
// the big blind never opens (null).
export function playersBehind(position, seated) {
  const labels = positionLabelsForSize(seated);
  const i = labels.indexOf(position);
  if (i === -1 || position === 'BB') return null;
  if (position === 'SB') return 1;
  return seated - i + 1;
}

// The open chart for a seat at a table of this size (null for the big blind). Heads-up, the
// button is also the small blind and uses the button chart.
export function openKeyFor(position, seated) {
  const behind = playersBehind(position, seated);
  if (behind === null) return null;
  const spec = RANGE_SPECS.find(s => s.behind === Math.min(9, behind)) || RANGE_SPECS.find(s => s.key === 'open_UTG');
  return spec.key;
}

// How much each action keeps of each hand category (1 = keeps all, 0.2 = keeps a fifth).
export const ACTION_WEIGHTS = {
  bigBet: { strong: 1, topPair: 0.7, weakPair: 0.2, draw: 0.6, nothing: 0.25 },
  smallBet: { strong: 1, topPair: 0.9, weakPair: 0.5, draw: 0.6, nothing: 0.4 },
  raise: { strong: 1, topPair: 0.5, weakPair: 0.1, draw: 0.5, nothing: 0.2 },
  call: { strong: 0.6, topPair: 1, weakPair: 0.8, draw: 1, nothing: 0.15 },
  check: { strong: 0.5, topPair: 0.8, weakPair: 1, draw: 0.9, nothing: 1 },
  // An all-in bet or raise after the flop: mostly strong hands, some draws and a few bluffs.
  shove: { strong: 1, topPair: 0.4, weakPair: 0.1, draw: 0.35, nothing: 0.15 },
};

// A bet or raise into two or more opponents is stronger than one into a single player (someone is
// likely to call), so it keeps fewer weak hands and bluffs, on top of ACTION_WEIGHTS.
export const MULTIWAY_BET_WEIGHTS = { strong: 1, topPair: 0.7, weakPair: 0.4, draw: 0.7, nothing: 0.4 };

// Players other than `player` who haven't folded before action `index` on `street`.
function othersInHand(hand, player, street, index) {
  const folded = new Set();
  for (const st of ['preflop', 'flop', 'turn', 'river']) {
    const acts = hand.streets[st];
    const upto = st === street ? index : acts.length;
    for (let i = 0; i < upto; i++) if (acts[i].action === 'fold') folded.add(acts[i].player);
    if (st === street) break;
  }
  return hand.seats.filter(s => s.name !== player && !folded.has(s.name)).length;
}

function actionKind(a) {
  if (a.allin && (a.action === 'raise' || a.action === 'bet')) return 'shove';
  if (a.action === 'raise') return 'raise';
  if (a.action === 'bet') return a.potBefore > 0 && a.amount / a.potBefore >= 0.6 ? 'bigBet' : 'smallBet';
  if (a.action === 'call') return 'call';
  if (a.action === 'check') return 'check';
  return null;
}

function boardThrough(hand, street) {
  if (street === 'flop') return hand.board.flop;
  if (street === 'turn') return [...hand.board.flop, hand.board.turn];
  return [...hand.board.flop, hand.board.turn, hand.board.river];
}

// Villain's estimated holdings at a point in the hand, as weighted specific combos:
// [{ cards: ['Ah', 'Kd'], w }]. Stops just before action `index` on `street`.
// `dead` are cards villain can't hold (the board and Hero's cards).
export function villainCombos(hand, villain, ranges, street, index, dead) {
  const deadSet = new Set(dead);
  const preIndex = street === 'preflop' ? index : Infinity;
  const key = preflopRangeKey(hand, villain, preIndex);
  const range = key ? ranges[key] : new Float64Array(169).fill(1);
  let combos = [];
  for (let i = 0; i < 169; i++) {
    if (!range[i]) continue;
    combosForCell(ALL_CELLS[i]).forEach(c => {
      if (!deadSet.has(c[0]) && !deadSet.has(c[1])) combos.push({ cards: c, w: range[i] });
    });
  }
  const streets = ['flop', 'turn', 'river'];
  for (const st of streets) {
    if (street === 'preflop') break;
    const acts = hand.streets[st];
    const upto = st === street ? index : acts.length;
    const board = boardThrough(hand, st);
    if (!board.every(Boolean) || !board.length) break;
    for (let i = 0; i < upto; i++) {
      const a = acts[i];
      if (a.player !== villain) continue;
      const kind = actionKind(a);
      if (!kind) continue;
      const weights = ACTION_WEIGHTS[kind];
      const multi = kind !== 'call' && kind !== 'check' && othersInHand(hand, villain, st, i) >= 2;
      combos = combos.map(c => {
        const cat = postflopCategory(c.cards, board);
        return { ...c, w: c.w * weights[cat] * (multi ? MULTIWAY_BET_WEIGHTS[cat] : 1) };
      });
    }
    if (st === street) break;
  }
  return { key, combos: combos.filter(c => c.w > 0) };
}

// Hero's equity against weighted villain combos on a board, by sampling `samples` deals
// (exact over villain combos on the river). Seeded, so a hand always gives the same estimate.
export function equityVsCombos(heroCards, board, combos, { samples = 3000, seed = 1 } = {}) {
  if (!combos.length) return null;
  const hero = heroCards.map(parseCard);
  const boardP = board.map(parseCard);
  const total = combos.reduce((t, c) => t + c.w, 0);
  if (board.length === 5) {
    const hv = eval7([...hero, ...boardP]);
    let win = 0;
    combos.forEach(c => {
      const vv = eval7([...c.cards.map(parseCard), ...boardP]);
      win += c.w * (hv > vv ? 1 : hv === vv ? 0.5 : 0);
    });
    return win / total;
  }
  const rand = seededRandom(seed);
  const cum = [];
  let acc = 0;
  combos.forEach(c => cum.push((acc += c.w)));
  const deck = [];
  for (const r of '23456789TJQKA') for (const s of 'shdc') deck.push(r + s);
  const known = new Set([...heroCards, ...board]);
  let win = 0;
  for (let n = 0; n < samples; n++) {
    const x = rand() * acc;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    const v = combos[lo].cards;
    const used = new Set([...known, ...v]);
    const extra = [];
    while (extra.length < 5 - board.length) {
      const c = deck[Math.floor(rand() * 52)];
      if (!used.has(c)) {
        used.add(c);
        extra.push(c);
      }
    }
    const full = [...boardP, ...extra.map(parseCard)];
    const hv = eval7([...hero, ...full]);
    const vv = eval7([...v.map(parseCard), ...full]);
    win += hv > vv ? 1 : hv === vv ? 0.5 : 0;
  }
  return win / samples;
}

// The opponents still in the hand just before action `index` on `street`. After the flop that is
// everyone who hasn't folded. Before it, only those who have acted voluntarily (opened, limped,
// called, raised or checked the big blind): players still to act behind haven't picked a range yet.
export function opponentsAt(hand, street, index) {
  const folded = new Set();
  const acted = new Set();
  for (const st of ['preflop', 'flop', 'turn', 'river']) {
    const acts = hand.streets[st];
    const upto = st === street ? index : acts.length;
    for (let i = 0; i < upto; i++) {
      if (acts[i].action === 'fold') folded.add(acts[i].player);
      else if (acts[i].action !== 'post') acted.add(acts[i].player);
    }
    if (st === street) break;
  }
  return hand.seats
    .map(s => s.name)
    .filter(n => n !== 'Hero' && !folded.has(n) && (street !== 'preflop' || acted.has(n)));
}

// Hero's equity against several opponents at once, each with their own weighted combos: Hero's
// average share of the pot over random deals (Monte Carlo sampling). Hero wins only by beating
// every opponent; a tie for best splits the pot. With one opponent this is equityVsCombos.
// Seeded, so a hand always gives the same estimate.
export function equityVsOpponents(heroCards, board, combosList, { samples = 3000, seed = 1 } = {}) {
  const lists = combosList.filter(c => c.length);
  if (!lists.length) return null;
  if (lists.length === 1) return equityVsCombos(heroCards, board, lists[0], { samples, seed });
  const rand = seededRandom(seed);
  const cums = lists.map(list => {
    let acc = 0;
    return list.map(c => (acc += c.w));
  });
  const pick = k => {
    const cum = cums[k];
    const x = rand() * cum[cum.length - 1];
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lists[k][lo].cards;
  };
  const deck = [];
  for (const r of '23456789TJQKA') for (const s of 'shdc') deck.push(r + s);
  const hero = heroCards.map(parseCard);
  const boardP = board.map(parseCard);
  let share = 0;
  let dealt = 0;
  for (let n = 0; n < samples; n++) {
    const used = new Set([...heroCards, ...board]);
    const holdings = [];
    for (let k = 0; k < lists.length; k++) {
      // Two opponents can't hold the same card: redraw a clashing holding a few times.
      let cards = null;
      for (let tries = 0; tries < 20 && !cards; tries++) {
        const c = pick(k);
        if (!used.has(c[0]) && !used.has(c[1])) cards = c;
      }
      if (!cards) break;
      used.add(cards[0]);
      used.add(cards[1]);
      holdings.push(cards.map(parseCard));
    }
    if (holdings.length < lists.length) continue; // no clash-free deal this time: skip it
    const full = [...boardP];
    while (full.length < 5) {
      const c = deck[Math.floor(rand() * 52)];
      if (!used.has(c)) {
        used.add(c);
        full.push(parseCard(c));
      }
    }
    const hv = eval7([...hero, ...full]);
    let lost = false;
    let tied = 1;
    for (const v of holdings) {
      const vv = eval7([...v, ...full]);
      if (vv > hv) {
        lost = true;
        break;
      }
      if (vv === hv) tied++;
    }
    if (!lost) share += 1 / tied;
    dealt++;
  }
  return dealt ? share / dealt : null;
}

// Hero's estimated equity just before Hero's action `index` on `street`, against every opponent
// still in the hand (one range would overstate Hero's chances in a three-way pot). Also names the
// player whose bet Hero faces (null if none), with their range key and number of combos, for display.
export function equityAt(hand, ranges, street, index, { samples = 3000, seed = 1 } = {}) {
  const acts = hand.streets[street];
  const aggressor = [...acts.slice(0, index)]
    .reverse()
    .find(x => x.player !== 'Hero' && (x.action === 'raise' || x.action === 'bet'));
  const board = street === 'preflop' ? [] : boardThrough(hand, street);
  const dead = [...board, ...hand.heroCards];
  const names = opponentsAt(hand, street, index);
  if (aggressor && !names.includes(aggressor.player)) names.push(aggressor.player);
  const per = names.map(name => ({ name, ...villainCombos(hand, name, ranges, street, index, dead) }));
  const main = (aggressor && per.find(p => p.name === aggressor.player)) || per[0] || null;
  return {
    equity: equityVsOpponents(
      hand.heroCards,
      board,
      per.map(p => p.combos),
      { samples, seed },
    ),
    opponents: per.length,
    villain: aggressor ? aggressor.player : null,
    rangeKey: main ? main.key : null,
    combos: main ? main.combos.length : 0,
  };
}

// Hero's estimated equity at each Hero call of a bet or raise, against every opponent still in the
// hand. Returns [{ street, index, villain, opponents, need, equity, rangeKey, combos }].
export function callEquities(hand, ranges, { samples = 3000 } = {}) {
  if (!hand.heroCards) return [];
  const out = [];
  ['preflop', 'flop', 'turn', 'river'].forEach(street => {
    hand.streets[street].forEach((a, index) => {
      if (a.player !== 'Hero' || a.action !== 'call') return;
      const r = equityAt(hand, ranges, street, index, { samples, seed: index + 7 * street.length });
      if (!r.villain) return; // a limp: no bet to measure against
      out.push({ street, index, need: a.amount / (a.potBefore + a.amount), ...r });
    });
  });
  return out;
}

// Hero's estimated equity at each Hero fold that faced a bet, against every opponent still in the
// hand. Returns [{ street, index, villain, opponents, need, equity, rangeKey, combos }].
export function foldEquities(hand, ranges, { samples = 3000 } = {}) {
  if (!hand.heroCards) return [];
  const out = [];
  ['preflop', 'flop', 'turn', 'river'].forEach(street => {
    hand.streets[street].forEach((a, index) => {
      if (a.player !== 'Hero' || a.action !== 'fold' || !(a.toCall > 0)) return;
      const r = equityAt(hand, ranges, street, index, { samples, seed: index + 7 * street.length });
      if (!r.villain) return;
      out.push({ street, index, need: a.toCall / (a.potBefore + a.toCall), ...r });
    });
  });
  return out;
}

// Saved range edits: { rangeKey: [cell names] }. Storage passed in, memory fallback.
const KEY = 'rangeModel.v1';

export function createRangeStore(storage) {
  let memory = {};
  const load = () => {
    if (!storage) return memory;
    try {
      const v = JSON.parse(storage.getItem(KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return memory;
    }
  };
  const save = v => {
    memory = v;
    if (!storage) return;
    try {
      storage.setItem(KEY, JSON.stringify(v));
    } catch {
      // keep the in-memory copy
    }
  };
  return {
    load,
    set(key, cells) {
      save({ ...load(), [key]: cells });
    },
    reset(key) {
      const v = load();
      delete v[key];
      save(v);
    },
  };
}

export { cellName };

// Average weight per grid cell (0..1) of a combo list, for drawing a range on the 13×13 grid.
// A cell's value is the mean weight of its still-possible combos, so a cell half-removed by the
// narrowing shows half-strength.
export function cellWeights(combos) {
  const sum = new Float64Array(169);
  const count = new Float64Array(169);
  combos.forEach(c => {
    const i = ALL_CELLS.indexOf(cellOf(c.cards));
    sum[i] += c.w;
    count[i] += 1;
  });
  return sum.map((s, i) => (count[i] ? s / count[i] : 0));
}

// The cell name for two specific cards (same as rangeGrid's cellForHand, kept local to avoid a
// second import path).
function cellOf(cards) {
  const [x, y] = cards.map(c => c[0].toUpperCase());
  if (x === y) return x + y;
  const [hi, lo] = RANKS.indexOf(x) < RANKS.indexOf(y) ? [x, y] : [y, x];
  return hi + lo + (cards[0][1] === cards[1][1] ? 's' : 'o');
}

// How a painted range (a Set of cell names) compares with the model's weighted combos:
// - coverage: the share of the model's weight that falls inside the painted cells
// - modelShare: the model range's size, as a share of all possible hands (weighted)
export function compareWithModel(paintedCells, combos) {
  const total = combos.reduce((t, c) => t + c.w, 0);
  if (!total) return { coverage: null, modelShare: 0 };
  let inside = 0;
  combos.forEach(c => {
    if (paintedCells.has(cellOf(c.cards))) inside += c.w;
  });
  return { coverage: inside / total, modelShare: total / 1326 };
}

// The opponent to show a range for at the end of a street: the last one who bet or raised on it,
// else the first opponent still in the hand.
export function mainVillain(hand, street) {
  const streets = ['preflop', 'flop', 'turn', 'river'];
  const folded = new Set();
  for (const st of streets) {
    hand.streets[st].forEach(a => a.action === 'fold' && folded.add(a.player));
    if (st === street) break;
  }
  const acts = hand.streets[street];
  const aggressor = [...acts].reverse().find(a => a.player !== 'Hero' && (a.action === 'bet' || a.action === 'raise'));
  if (aggressor && !folded.has(aggressor.player)) return aggressor.player;
  const still = hand.seats.map(s => s.name).find(n => n !== 'Hero' && !folded.has(n));
  return still || null;
}
