// ---------- Estimated equity on Hero's calls ----------
// When a hand's detail is opened, each Hero call gets "you had ~41% against their estimated
// range" next to the equity it needed. Worked out on demand (not for every hand on load), using
// the range model (engine/rangeModel.js) with the player's saved range edits.

import {
  buildRanges,
  callEquities,
  cellWeights,
  equityAt,
  foldEquities,
  createRangeStore,
  mainVillain,
  villainCombos,
} from '../engine/rangeModel.js';
import { cellName } from '../engine/rangeGrid.js';
import { loadingHtml, sliced } from './loading.js';
import { computeHandPositions } from '../engine/positions.js';
import { anonymizePlayers } from '../engine/handSummary.js';
import { equityLookup } from '../engine/pushFold.js';
import { estimatedEquity, setEquityEstimator } from '../engine/actionEstimate.js';
import { CHEAP_FOLD_MARGIN, isCheapFold, isExpensiveCall, priceCheckedFacing } from '../engine/stats.js';
import { isBigPotFold } from '../engine/moreFlags.js';

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const rangeStore = createRangeStore(browserStorage());
let eqPromise = null;
let rangesCache = null;
let installed = false;

export async function equityTable() {
  if (!eqPromise) eqPromise = import('../engine/preflopEquity.json').then(m => equityLookup(m.default));
  return eqPromise;
}

export async function currentRanges() {
  if (!rangesCache) rangesCache = buildRanges(await equityTable(), rangeStore.load());
  return rangesCache;
}

// Lets the cheap-fold and call-below-price flags check Hero's estimated equity at each call and
// fold (engine/actionEstimate.js), with exactly the estimate the hand detail shows (same deals, same
// seed). 1,000 random deals per action keeps checking every call quick, within a couple of points.
// Resolves once the ranges have loaded.
const ESTIMATE_SAMPLES = 1000;

export async function installEquityEstimator() {
  const ranges = await currentRanges();
  setEquityEstimator(
    (hand, street, index) =>
      equityAt(hand, ranges, street, index, { samples: ESTIMATE_SAMPLES, seed: index + 7 * street.length }).equity,
  );
  installed = true;
}

// Works out the estimate for every call and fold the call-below-price, expensive-call and cheap-fold flags check, a slice at a time (see
// loading.js), so the stats drawn next find them already remembered instead of freezing the page for
// a second or more working them all out at once. Does nothing until the estimator is installed.
export async function warmEstimates(hands, onProgress) {
  if (!installed) return;
  await sliced(
    hands,
    h => {
      ['preflop', 'flop', 'turn', 'river'].forEach(street =>
        h.streets[street].forEach((a, index) => {
          if (
            priceCheckedFacing(h, street, index) ||
            isCheapFold(h, street, index) ||
            isBigPotFold(h, street, index) ||
            (h.heroCards && isExpensiveCall(h, street, index))
          )
            estimatedEquity(h, street, index);
        }),
      );
    },
    onProgress,
  );
}

// Call after the player edits a range, so the next estimate uses it.
export function invalidateRanges() {
  rangesCache = null;
  installEquityEstimator();
}

// Fills the .range-eq placeholders in an opened hand's detail.
export async function fillRangeEquity(detailEl, hand) {
  const slots = detailEl.querySelectorAll('.range-eq[data-street]');
  if (!slots.length || detailEl.dataset.rangeEqDone) return;
  detailEl.dataset.rangeEqDone = '1';
  slots.forEach(s => (s.textContent = '· estimating…'));
  const ranges = await currentRanges();
  const results = [
    ...callEquities(hand, ranges, { samples: ESTIMATE_SAMPLES }),
    ...foldEquities(hand, ranges, { samples: ESTIMATE_SAMPLES }),
  ];
  slots.forEach(slot => {
    const r = results.find(x => x.street === slot.dataset.street && x.index === Number(slot.dataset.index));
    if (!r || r.equity === null) {
      slot.textContent = '';
      return;
    }
    const pct = Math.round(r.equity * 100);
    const multi = r.opponents > 1;
    slot.textContent =
      '· you had ~' + pct + '% vs ' + (multi ? r.opponents + ' opponents’ estimated ranges' : 'their estimated range');
    // A call is good when it had the equity it needed; a fold is fine unless it gave up clearly more.
    const isFold = hand.streets[r.street][r.index].action === 'fold';
    const good = isFold ? r.equity < r.need + CHEAP_FOLD_MARGIN : r.equity >= r.need;
    slot.classList.add(good ? 'good' : 'leak');
    slot.title =
      'Estimate: ' +
      (multi
        ? 'your share of the pot against all ' + r.opponents + ' players still in. The bettor’s range'
        : 'villain’s range') +
      ' comes from their actions (' +
      (r.rangeKey || 'any two cards') +
      ', ' +
      r.combos +
      ' possible hands), narrowed by what they did after the flop. Edit the ranges in the Ranges tab.';
  });
}

// ---------- Villain's estimated range as a heat map ----------
// Cell brightness = how much of that hand the model keeps (1 = all of it). Optional outlines mark
// a painted range (gold) and the hand villain actually held (green).
export function rangeHeatmapHtml(weights, { painted = null, actual = null } = {}) {
  let h = '<div class="range-grid heat-grid">';
  for (let r = 0; r < 13; r++) {
    for (let c = 0; c < 13; c++) {
      const name = cellName(r, c);
      const w = weights[r * 13 + c];
      const style = w > 0 ? ' style="background: rgba(216, 173, 85, ' + (0.12 + 0.88 * w).toFixed(2) + ')"' : '';
      let cls = 'range-cell' + (w > 0.5 ? ' heat-strong' : '');
      if (painted && painted.has(name)) cls += ' heat-painted';
      if (actual === name) cls += ' actual';
      h +=
        '<div class="' + cls + '"' + style + ' title="' + name + ': ' + Math.round(w * 100) + '%">' + name + '</div>';
    }
  }
  return h + '</div>';
}

const STREETS = ['preflop', 'flop', 'turn', 'river'];
const boardThrough = (hand, street) =>
  street === 'preflop'
    ? []
    : street === 'flop'
      ? hand.board.flop
      : street === 'turn'
        ? [...hand.board.flop, hand.board.turn]
        : [...hand.board.flop, hand.board.turn, hand.board.river];

// The model's estimate of the main opponent's range at the end of a street.
export async function villainRangeAt(hand, street, villain = mainVillain(hand, street)) {
  if (!villain) return null;
  const board = boardThrough(hand, street);
  const { key, combos } = villainCombos(hand, villain, await currentRanges(), street, hand.streets[street].length, [
    ...board,
    ...(hand.heroCards || []),
  ]);
  return { villain, key, combos, weights: cellWeights(combos) };
}

// Fills the "Villain's estimated range" block in an opened hand's detail, with a button per street.
export async function fillVillainRange(detailEl, hand) {
  const box = detailEl.querySelector('.villain-range');
  if (!box || box.dataset.done) return;
  box.dataset.done = '1';
  const streets = STREETS.filter(
    st => st === 'preflop' || (boardThrough(hand, st).every(Boolean) && boardThrough(hand, st).length),
  );
  const names = anonymizePlayers(hand);
  const positions = computeHandPositions(hand);
  async function show(street) {
    const r = await villainRangeAt(hand, street);
    const tabs = streets
      .map(
        st =>
          '<button class="filter-btn' + (st === street ? ' active' : '') + '" data-vr="' + st + '">' + st + '</button>',
      )
      .join('');
    if (!r) {
      box.innerHTML =
        '<div class="filter-row">' + tabs + '</div><div class="caveat">No opponent left in the hand.</div>';
    } else {
      const label = names.get(r.villain) + (positions.has(r.villain) ? ' (' + positions.get(r.villain) + ')' : '');
      const shown = hand.shows.find(x => x.player === r.villain && x.cards && x.cards.length === 2);
      const pct = Math.round((r.combos.reduce((t, c) => t + c.w, 0) / 1326) * 1000) / 10;
      box.innerHTML =
        '<div class="filter-row">' +
        tabs +
        '</div>' +
        rangeHeatmapHtml(r.weights, { actual: shown ? cellOfCards(shown.cards) : null }) +
        '<div class="caveat">' +
        label +
        '’s estimated range at the end of the ' +
        street +
        ': starting from the “' +
        (r.key || 'any two cards') +
        '” chart, about ' +
        pct +
        '% of hands after narrowing by their actions. Brighter = more likely.' +
        (shown ? ' Their actual hand is outlined in green.' : '') +
        ' An estimate from the Ranges tab, not a solver.</div>';
    }
    box
      .querySelectorAll('[data-vr]')
      .forEach(b => b.addEventListener('click', e => (e.stopPropagation(), show(b.dataset.vr))));
  }
  box.innerHTML = loadingHtml('Estimating their range…', { compact: true });
  await show(streets[streets.length - 1]);
}

function cellOfCards(cards) {
  const R = 'AKQJT98765432';
  const [x, y] = cards.map(c => c[0].toUpperCase());
  if (x === y) return x + y;
  const [hi, lo] = R.indexOf(x) < R.indexOf(y) ? [x, y] : [y, x];
  return hi + lo + (cards[0][1].toLowerCase() === cards[1][1].toLowerCase() ? 's' : 'o');
}
